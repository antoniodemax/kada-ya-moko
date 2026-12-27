"""Run the engine on the public internet for ONE owner: `python -m coworker.server.hosted`.

The normal server (`run.py`) trusts that it is bound to loopback. This module never changes
it; it wraps the same app in a small ASGI front door that adds what a public address needs:

- a password login that hands the browser the engine's API token,
- an Origin allowlist for this site and any separately hosted copy of the GUI,
- the GUI's static files, so one address serves everything,
- no access to endpoints meant for other machines, which skip the API token.

Environment:
  SYNTRA_PASSWORD         required, at least 12 characters
  SYNTRA_ALLOWED_ORIGINS  optional, comma-separated (e.g. https://my-app.vercel.app)
  SYNTRA_GUI_DIR          optional, the built GUI (surfaces/gui/dist)
  PORT                    defaults to 8080
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import secrets
import sys
import time
from collections import deque
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from starlette.datastructures import Headers
from starlette.middleware.cors import CORSMiddleware
from starlette.responses import JSONResponse
from starlette.staticfiles import StaticFiles

from ..secrets import state_dir, write_private_text

MIN_PASSWORD = 12
_MAX_LOGIN_BYTES = 4096
_WINDOW_SECONDS = 300.0
_MAX_FAILURES_PER_CLIENT = 8
_MAX_FAILURES_TOTAL = 200

_ENGINE_PREFIXES = ("/v1/", "/ws/", "/auth/", "/mcp/", "/oauth/")
# These authenticate machines or teammates by other means. A one-person deployment has
# neither, so they stay off the public internet entirely.
_CLOSED_PREFIXES = ("/v1/remote/device/", "/v1/board/", "/ws/machine", "/j/")
# Set only by trusted proxies in other deployments; never accept them from a browser.
_STRIPPED_HEADERS = {b"origin", b"x-openworker-actor", b"x-ocw-org"}


def api_token(password: str) -> str:
    """The engine token: stable across restarts, and replaced when the password changes."""
    path = state_dir() / "hosted.key"
    if not path.exists():
        write_private_text(path, secrets.token_hex(32) + "\n")
    key = path.read_text(encoding="utf-8").strip()
    return hmac.new(key.encode(), password.encode(), hashlib.sha256).hexdigest()


class _Throttle:
    """Counts failed logins, per client and overall, in a sliding window."""

    def __init__(self) -> None:
        self._failures: deque[tuple[float, str]] = deque()

    def blocked(self, client: str) -> bool:
        cutoff = time.monotonic() - _WINDOW_SECONDS
        while self._failures and self._failures[0][0] < cutoff:
            self._failures.popleft()
        mine = sum(1 for _, who in self._failures if who == client)
        return mine >= _MAX_FAILURES_PER_CLIENT or len(self._failures) >= _MAX_FAILURES_TOTAL

    def failed(self, client: str) -> None:
        self._failures.append((time.monotonic(), client))


def _client(scope: dict[str, Any], headers: Headers) -> str:
    # The last X-Forwarded-For entry is the one the host's own proxy appended; earlier
    # entries are whatever the caller chose to send.
    forwarded = headers.get("x-forwarded-for", "").split(",")[-1].strip()
    return forwarded or (scope.get("client") or ("unknown",))[0]


async def _read_body(receive: Any) -> bytes | None:
    body = b""
    while True:
        message = await receive()
        if message["type"] != "http.request":
            return None
        body += message.get("body", b"")
        if len(body) > _MAX_LOGIN_BYTES:
            return None
        if not message.get("more_body"):
            return body


class FrontDoor:
    def __init__(
        self,
        engine: Any,
        *,
        password: str,
        token: str,
        origins: tuple[str, ...] = (),
        gui_dir: str | None = None,
    ) -> None:
        self._engine = engine
        self._password = password.encode()
        self._token = token
        self._origins = frozenset(origins)
        self._gui = StaticFiles(directory=gui_dir, html=True) if gui_dir else None
        self._throttle = _Throttle()

    def _origin_ok(self, headers: Headers) -> bool:
        origin = headers.get("origin")
        if origin is None or origin in self._origins:
            return True
        return bool(origin) and urlsplit(origin).netloc == headers.get("host")

    async def __call__(self, scope: dict[str, Any], receive: Any, send: Any) -> None:
        kind = scope["type"]
        if kind == "lifespan":
            await self._engine(scope, receive, send)
            return
        path, headers = scope["path"], Headers(scope=scope)
        closed = path.startswith(_CLOSED_PREFIXES)
        if kind == "websocket":
            if closed or not path.startswith("/ws/") or not self._origin_ok(headers):
                await receive()
                await send({"type": "websocket.close", "code": 1008})
                return
            await self._to_engine(scope, receive, send)
            return
        if closed:
            await JSONResponse({"error": "not found"}, 404)(scope, receive, send)
        elif not self._origin_ok(headers):
            await JSONResponse({"error": "origin not allowed"}, 403)(scope, receive, send)
        elif path == "/v1/capabilities":
            body = {"mode": "desktop", "auth": {"kind": "password"}}
            await JSONResponse(body)(scope, receive, send)
        elif path == "/v1/auth/login":
            response = await self._login(scope, headers, receive)
            await response(scope, receive, send)
        elif path.startswith(_ENGINE_PREFIXES):
            await self._to_engine(scope, receive, send)
        elif self._gui is not None:
            await self._gui(scope, receive, send)
        else:
            await JSONResponse({"error": "not found"}, 404)(scope, receive, send)

    async def _to_engine(self, scope: dict[str, Any], receive: Any, send: Any) -> None:
        # The engine only knows loopback origins. The Origin was checked above, so drop it.
        kept = [(k, v) for k, v in scope["headers"] if k.lower() not in _STRIPPED_HEADERS]
        await self._engine({**scope, "headers": kept}, receive, send)

    async def _login(self, scope: dict[str, Any], headers: Headers, receive: Any) -> JSONResponse:
        if scope["method"] != "POST":
            return JSONResponse({"error": "method not allowed"}, 405)
        client = _client(scope, headers)
        if self._throttle.blocked(client):
            return JSONResponse(
                {"error": "too many attempts"}, 429, {"Retry-After": str(int(_WINDOW_SECONDS))}
            )
        raw = await _read_body(receive)
        try:
            given = json.loads(raw or b"")["password"]
            given = given.encode() if isinstance(given, str) else b""
        except (ValueError, KeyError, TypeError):
            given = b""
        if not hmac.compare_digest(given, self._password):
            self._throttle.failed(client)
            return JSONResponse({"error": "wrong password"}, 401)
        return JSONResponse({"token": self._token}, headers={"Cache-Control": "no-store"})


def create_hosted_app(
    engine: Any, *, password: str, token: str, origins: tuple[str, ...] = (), gui_dir: str | None = None
) -> Any:
    door = FrontDoor(engine, password=password, token=token, origins=origins, gui_dir=gui_dir)
    return CORSMiddleware(
        door, allow_origins=list(origins), allow_methods=["*"], allow_headers=["*"]
    )


def main() -> None:
    # Popped so commands the agent runs do not inherit it.
    password = os.environ.pop("SYNTRA_PASSWORD", "")
    if len(password) < MIN_PASSWORD:
        print(f"error: set SYNTRA_PASSWORD to at least {MIN_PASSWORD} characters", file=sys.stderr)
        raise SystemExit(2)
    origins = tuple(
        o.strip().rstrip("/")
        for o in os.environ.get("SYNTRA_ALLOWED_ORIGINS", "").split(",")
        if o.strip()
    )
    gui_dir = os.environ.get("SYNTRA_GUI_DIR") or None
    port = int(os.environ.get("PORT") or 8080)
    token = api_token(password)
    os.environ["COWORKER_API_TOKEN"] = token  # create_app reads it
    os.environ["COWORKER_PORT"] = str(port)

    import uvicorn

    from ..config import load_config
    from .app import _WS_MAX_FRAME_BYTES
    from .run import _ensure_ca_bundle, _warn_if_state_shared, build_app

    _ensure_ca_bundle()
    _warn_if_state_shared()
    cfg = load_config()
    workspace = os.environ.get("SYNTRA_WORKSPACE") or None
    if workspace:
        Path(workspace).mkdir(parents=True, exist_ok=True)
    app = create_hosted_app(
        build_app(workspace, cfg.model, cfg.mode),
        password=password, token=token, origins=origins, gui_dir=gui_dir,
    )
    os.environ.pop("COWORKER_API_TOKEN", None)  # the engine holds it now
    uvicorn.run(app, host="0.0.0.0", port=port, ws_max_size=_WS_MAX_FRAME_BYTES)


if __name__ == "__main__":
    main()
