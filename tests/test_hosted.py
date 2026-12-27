"""The hosted front door: what the public internet can and cannot reach."""

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from coworker.providers.base import AssistantTurn
from coworker.server import hosted
from coworker.server.app import create_app
from coworker.server.manager import SessionManager
from tests.test_server import ScriptedProvider

PASSWORD = "correct horse battery"
SITE = "https://site.example"


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("COWORKER_STATE_DIR", str(tmp_path / "state"))
    token = hosted.api_token(PASSWORD)
    monkeypatch.setenv("COWORKER_API_TOKEN", token)
    gui = tmp_path / "gui"
    gui.mkdir()
    (gui / "index.html").write_text("<title>SYNTRA</title>")
    turns = [AssistantTurn(text="hello from the engine", finish_reason="stop")]
    engine = create_app(SessionManager(workspace=tmp_path, provider=ScriptedProvider(turns)))
    app = hosted.create_hosted_app(
        engine, password=PASSWORD, token=token, origins=(SITE,), gui_dir=str(gui)
    )
    return TestClient(app, base_url="https://engine.example")


def _login(client, password=PASSWORD, **headers):
    return client.post("/v1/auth/login", json={"password": password}, headers=headers)


def _auth(client):
    return {"X-OpenWorker-Token": _login(client).json()["token"]}


def test_gui_and_capabilities_need_no_login(client):
    assert "SYNTRA" in client.get("/").text
    assert client.get("/v1/capabilities").json()["auth"] == {"kind": "password"}
    assert client.get("/v1/health").status_code == 200


def test_everything_else_needs_the_token(client):
    assert client.get("/v1/settings").status_code == 401
    assert client.get("/v1/settings", headers=_auth(client)).status_code == 200


@pytest.mark.parametrize("body", [b"", b"[]", b"nope", b'{"password": 5}', b'{"password": "x"}'])
def test_bad_logins_are_refused(client, body):
    assert client.post("/v1/auth/login", content=body).status_code == 401


def test_login_is_throttled_per_client_and_ignores_spoofed_hops(client):
    for n in range(8):
        assert _login(client, "wrong", **{"X-Forwarded-For": f"{n}.1.1.1, 9.9.9.9"}).status_code == 401
    assert _login(client, **{"X-Forwarded-For": "7.7.7.7, 9.9.9.9"}).status_code == 429
    assert _login(client, **{"X-Forwarded-For": "8.8.8.8"}).status_code == 200


def test_origins(client):
    auth = _auth(client)
    for origin, status in ((SITE, 200), ("https://engine.example", 200), ("https://evil.example", 403), ("null", 403)):
        assert client.get("/v1/settings", headers={**auth, "Origin": origin}).status_code == status
    preflight = {"Origin": SITE, "Access-Control-Request-Method": "GET",
                 "Access-Control-Request-Headers": "x-openworker-token"}
    assert client.options("/v1/settings", headers=preflight).headers["access-control-allow-origin"] == SITE


@pytest.mark.parametrize("path", ["/v1/remote/device/start", "/v1/board/x", "/j/abc"])
def test_machine_endpoints_are_closed(client, path):
    assert client.post(path, headers=_auth(client)).status_code == 404


def _refused(client, path, **kwargs):
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect(path, **kwargs) as ws:
            ws.receive_json()


def test_websocket_chat_needs_token_and_known_origin(client):
    token = _login(client).json()["token"]
    protocols = ["openworker", token]
    _refused(client, "/ws/session/s1", headers={"Origin": SITE})
    _refused(client, "/ws/session/s1", subprotocols=protocols, headers={"Origin": "https://evil.example"})
    _refused(client, "/ws/machine", subprotocols=protocols)
    with client.websocket_connect("/ws/session/s1", subprotocols=protocols, headers={"Origin": SITE}) as ws:
        ws.send_json({"type": "user_message", "text": "hi"})
        seen = ""
        while "hello from the engine" not in seen:
            seen += str(ws.receive_json())


def test_token_survives_restart_and_changes_with_password(tmp_path, monkeypatch):
    monkeypatch.setenv("COWORKER_STATE_DIR", str(tmp_path))
    first = hosted.api_token(PASSWORD)
    assert hosted.api_token(PASSWORD) == first
    assert hosted.api_token("a different password") != first


@pytest.mark.parametrize("password", ["", "short"])
def test_refuses_to_start_without_a_real_password(monkeypatch, password):
    monkeypatch.setenv("SYNTRA_PASSWORD", password)
    with pytest.raises(SystemExit):
        hosted.main()
