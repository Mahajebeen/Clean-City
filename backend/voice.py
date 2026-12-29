"""ElevenLabs: text to speech for replies, speech to text for complaints."""
import hashlib
import os

import requests

API = "https://api.elevenlabs.io"
_voice_id = None


class VoiceError(Exception):
    pass


def enabled():
    return bool(os.getenv("ELEVENLABS_API_KEY"))


def _headers():
    return {"xi-api-key": os.environ["ELEVENLABS_API_KEY"]}


def _check(reply):
    if reply.status_code in (401, 403):
        raise VoiceError("ElevenLabs refused the API key or voice. Check the backend .env file.")
    if reply.status_code == 429:
        raise VoiceError("ElevenLabs is busy or out of credits. Try again later.")
    if not reply.ok:
        print("ElevenLabs error", reply.status_code, reply.text[:300])
        raise VoiceError("ElevenLabs could not process this.")
    return reply


def _voice():
    global _voice_id
    chosen = os.getenv("ELEVENLABS_VOICE_ID") or _voice_id
    if not chosen:
        voices = _check(requests.get(f"{API}/v1/voices", headers=_headers(),
                                     timeout=20)).json().get("voices", [])
        if not voices:
            raise VoiceError("No voice found in the ElevenLabs account.")
        chosen = _voice_id = voices[0]["voice_id"]
    return chosen


def speak(text, load, save):
    """Returns MP3 bytes. The same sentence is only paid for once."""
    model = os.getenv("ELEVENLABS_TTS_MODEL") or "eleven_multilingual_v2"
    try:
        voice = _voice()
        name = hashlib.sha256(f"{voice}|{model}|{text}".encode()).hexdigest()
        audio = load(f"{name}.mp3")
        if audio is None:
            reply = _check(requests.post(
                f"{API}/v1/text-to-speech/{voice}", headers=_headers(),
                params={"output_format": "mp3_44100_128"},
                json={"text": text, "model_id": model}, timeout=60))
            audio = reply.content
            save(f"{name}.mp3", audio)
        return audio
    except requests.RequestException as error:
        raise VoiceError("Could not reach ElevenLabs.") from error


def transcribe(audio, filename, mimetype):
    model = os.getenv("ELEVENLABS_STT_MODEL") or "scribe_v2"
    try:
        reply = _check(requests.post(
            f"{API}/v1/speech-to-text", headers=_headers(),
            data={"model_id": model, "language_code": "en",
                  "tag_audio_events": "false"},
            files={"file": (filename, audio, mimetype)}, timeout=60))
        return reply.json().get("text", "").strip()
    except requests.RequestException as error:
        raise VoiceError("Could not reach ElevenLabs.") from error
