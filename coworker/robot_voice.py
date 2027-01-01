"""Speech for the robot.

With a Grok key, `grok_speak` uses xAI's voice for both languages. Without one, `speak` makes
Kiswahili with the eSpeak NG library many Linux systems ship with, since browsers rarely have a
Kiswahili voice; without that library it returns None and the page shows the words only.
"""

from __future__ import annotations

import ctypes
import ctypes.util
import functools
import io
import threading
import wave
from typing import Any, Optional

_SYNCHRONOUS = 2  # hand the samples to the callback instead of playing them
_UTF8 = 1
_RATE, _PITCH = 1, 3
_CALLBACK = ctypes.CFUNCTYPE(ctypes.c_int, ctypes.POINTER(ctypes.c_short), ctypes.c_int, ctypes.c_void_p)

GROK_URL = "https://api.x.ai/v1"
GROK_VOICE = "leo"
# xAI has no code for Kiswahili; it recognises the language from the words.
_GROK_LANGUAGE = {"en": "en", "sw": "auto"}


class VoiceError(Exception):
    """Why Grok did not speak, in words for the owner."""


@functools.lru_cache(maxsize=64)  # the robot repeats its fixed lines; pay for each once
def grok_speak(text: str, lang: str, key: str, base_url: str = "") -> bytes:
    """`text` as an MP3 in Grok's voice."""
    import httpx

    try:
        res = httpx.post(
            f"{(base_url or GROK_URL).rstrip('/')}/tts",
            headers={"Authorization": f"Bearer {key}"},
            json={"text": text, "language": _GROK_LANGUAGE.get(lang, "auto"), "voice_id": GROK_VOICE},
            timeout=20,
        )
    except httpx.HTTPError as exc:
        raise VoiceError("Grok's voice could not be reached. Using the basic voice.") from exc
    if res.status_code in (401, 403):
        raise VoiceError("Grok did not accept your key for voice. Check the key and credit in your xAI account.")
    if res.status_code == 429:
        raise VoiceError("Grok's voice is at its limit. Check the credit in your xAI account, or wait a little.")
    if res.status_code != 200 or not res.content:
        raise VoiceError(f"Grok's voice did not work (HTTP {res.status_code}). Using the basic voice.")
    return res.content


_lock = threading.Lock()  # the library keeps one global state
_engine: Any = None
_hertz = 0
_samples = bytearray()


@_CALLBACK
def _collect(samples: Any, count: int, _events: Any) -> int:
    if samples and count > 0:
        _samples.extend(ctypes.string_at(samples, count * 2))
    return 0


def _load() -> Any:
    global _engine, _hertz
    if _engine is None:
        name = ctypes.util.find_library("espeak-ng")
        if not name:
            return None
        engine = ctypes.CDLL(name)
        hertz = engine.espeak_Initialize(_SYNCHRONOUS, 0, None, 0)
        if hertz <= 0:
            return None
        engine.espeak_SetSynthCallback(_collect)
        _engine, _hertz = engine, hertz
    return _engine


def speak(text: str) -> Optional[bytes]:
    """`text` in Kiswahili as a WAV file, or None when this computer has no such voice."""
    with _lock:
        engine = _load()
        if engine is None or engine.espeak_SetVoiceByName(b"sw") != 0:
            return None
        engine.espeak_SetParameter(_RATE, 145, 0)
        engine.espeak_SetParameter(_PITCH, 58, 0)
        _samples.clear()
        data = text.encode("utf-8") + b"\0"
        engine.espeak_Synth(data, ctypes.c_size_t(len(data)), 0, 0, 0, _UTF8, None, None)
        engine.espeak_Synchronize()
        if not _samples:
            return None
        out = io.BytesIO()
        with wave.open(out, "wb") as wav:
            wav.setnchannels(1)
            wav.setsampwidth(2)
            wav.setframerate(_hertz)
            wav.writeframes(bytes(_samples))
        return out.getvalue()
