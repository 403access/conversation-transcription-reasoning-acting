from __future__ import annotations

import asyncio
import io
import wave
from pathlib import Path

from fastapi.testclient import TestClient

from ctra.config import Settings
from ctra.engines import detect_engines
from ctra.tts.base import Voice, split_speech, wav_duration_ms
from ctra.tts.espeak import parse_voices as parse_espeak_voices
from ctra.tts.mock import MockSpeechSynthesizer
from ctra.tts.piper import (
    PiperSpeechSynthesizer,
    parse_voice_language,
)
from ctra.tts.piper import list_voices as list_piper_voices
from ctra.tts.say import SaySpeechSynthesizer, parse_voices


def _synthesize(text: str, language: str | None = None, voice: str | None = None):
    return asyncio.run(
        MockSpeechSynthesizer().synthesize(text, language=language, voice=voice)
    )


def test_split_speech_prefers_sentence_boundaries() -> None:
    assert split_speech("One. Two! Three?", 8) == ["One.", "Two!", "Three?"]


def test_split_speech_hard_splits_a_long_sentence_at_words() -> None:
    text = " ".join(["alpha"] * 20)

    chunks = split_speech(text, 20)

    assert len(chunks) > 1
    assert all(len(chunk) <= 20 for chunk in chunks)
    assert " ".join(chunks) == text


def test_split_speech_keeps_short_replies_whole() -> None:
    assert split_speech("Hello from the local voice.", 240) == [
        "Hello from the local voice."
    ]


def test_split_speech_ignores_empty_text() -> None:
    assert split_speech("   \n ", 240) == []


def test_mock_speech_is_a_valid_wav() -> None:
    speech = _synthesize("Hello local voice")

    assert speech.audio.startswith(b"RIFF")
    with wave.open(io.BytesIO(speech.audio), "rb") as wav:
        assert wav.getnchannels() == 1
        assert wav.getsampwidth() == 2
        assert wav.getframerate() == 22_050
        assert wav.getnframes() > 0

    assert speech.engine == "mock"
    assert speech.model == "mock-tts-1"
    assert speech.mime == "audio/wav"
    assert speech.duration_ms == wav_duration_ms(speech.audio)
    assert speech.duration_ms > 0


def test_mock_speech_duration_scales_with_text() -> None:
    short = _synthesize("one")
    long = _synthesize("one two three four five six seven eight nine ten")

    assert long.duration_ms > short.duration_ms


def test_mock_speech_echoes_requested_voice_and_stays_bounded() -> None:
    speech = _synthesize("x " * 500, language="de", voice="mock-de")

    assert speech.voice == "mock-de"
    assert speech.duration_ms <= 6_000


def test_parse_say_voice_listing() -> None:
    output = (
        "Albert              en_US    # Hello! My name is Albert.\n"
        "Anna (German (Germany)) de_DE    # Hallo! Ich heisse Anna.\n"
        "Anna (German (Germany)) de_DE    # duplicate entries are removed\n"
        "\n"
    )

    voices = parse_voices(output)

    assert Voice(name="Albert", language="en_US") in voices
    assert Voice(name="Anna (German (Germany))", language="de_DE") in voices
    assert len(voices) == 2


def test_parse_espeak_voice_listing() -> None:
    output = (
        "Pty Language       Age/Gender VoiceName          File                 Other Languages\n"
        " 5  af              --/M      Afrikaans          gmw/af\n"
        " 5  de              --/M      German             gmw/de\n"
        " 6  de              --/F      german-mbrola-1    mb/mb-de1\n"
        "\n"
    )

    voices = parse_espeak_voices(output)

    assert Voice(name="Afrikaans", language="af") in voices
    assert Voice(name="German", language="de") in voices
    assert Voice(name="german-mbrola-1", language="de") in voices
    assert len(voices) == 3


def test_detect_engines_uses_mock_tts_when_forced(tmp_path: Path) -> None:
    settings = Settings(
        data_dir=tmp_path,
        asr_engine="mock",
        llm_engine="mock",
        tts_engine="mock",
    )

    status = asyncio.run(detect_engines(settings))

    assert status.tts_engine == "mock"
    assert status.tts_model == "mock-tts-1"
    assert [voice.name for voice in status.tts_voices] == ["mock"]


def test_detect_engines_prefers_an_available_local_voice(
    tmp_path: Path, monkeypatch
) -> None:
    import ctra.engines as engines

    monkeypatch.setattr(engines.say_tts, "available", lambda: True)
    monkeypatch.setattr(
        engines.say_tts, "list_voices", lambda: [Voice(name="Anna", language="de_DE")]
    )

    settings = Settings(
        data_dir=tmp_path,
        asr_engine="mock",
        llm_engine="mock",
        tts_engine="auto",
    )

    status = asyncio.run(detect_engines(settings))

    assert status.tts_engine == "say"
    assert status.tts_voices == [Voice(name="Anna", language="de_DE")]


def test_missing_requested_engine_degrades_to_mock(tmp_path: Path, monkeypatch) -> None:
    import ctra.engines as engines

    monkeypatch.setattr(engines.say_tts, "available", lambda: False)
    monkeypatch.setattr(engines.espeak_tts, "available", lambda: False)

    settings = Settings(
        data_dir=tmp_path,
        asr_engine="mock",
        llm_engine="mock",
        tts_engine="say",
    )

    status = asyncio.run(detect_engines(settings))

    assert status.tts_engine == "mock"
    assert any("say requested" in note for note in status.notes)


def test_say_resolves_a_language_matched_voice() -> None:
    synthesizer = SaySpeechSynthesizer(
        voices=[Voice(name="Anna", language="de_DE"), Voice(name="Albert", language="en_US")]
    )

    assert synthesizer._resolve_voice("de", None) == "Anna"
    assert synthesizer._resolve_voice("en-GB", None) == "Albert"
    assert synthesizer._resolve_voice("fr", None) is None
    assert synthesizer._resolve_voice("de", "Explicit") == "Explicit"


def test_models_exposes_tts_engine(client: TestClient) -> None:
    body = client.get("/api/models").json()

    assert body["tts"]["engine"] == "mock"
    assert body["tts"]["mock"] is True
    assert body["tts"]["voices"][0]["name"] == "mock"
    assert "say" in body["tts_engines"]
    assert "piper" in body["tts_engines"]


def test_speak_endpoint_with_explicit_text(client: TestClient) -> None:
    session = client.post("/api/sessions", json={"title": "voice"}).json()

    response = client.post(
        f"/api/sessions/{session['id']}/speak", json={"text": "Hello local voice"}
    )

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_speak_endpoint_requires_something_to_say(client: TestClient) -> None:
    session = client.post("/api/sessions", json={}).json()

    response = client.post(f"/api/sessions/{session['id']}/speak", json={})

    assert response.status_code == 400


def _piper_voice_files(model_dir: Path, names: tuple[str, ...] = ("de_DE-thorsten-high",)) -> None:
    model_dir.mkdir(parents=True, exist_ok=True)
    for name in names:
        (model_dir / f"{name}.onnx").write_bytes(b"fake onnx")
        (model_dir / f"{name}.onnx.json").write_text("{}", encoding="utf-8")


def test_parse_piper_voice_language_and_list(tmp_path: Path) -> None:
    assert parse_voice_language("de_DE-thorsten-high") == "de_DE"
    assert parse_voice_language("en_US-lessac-medium") == "en_US"
    assert parse_voice_language("custom-voice") is None

    model_dir = tmp_path / "piper"
    _piper_voice_files(model_dir, ("de_DE-thorsten-high", "en_US-lessac-medium"))
    (model_dir / "incomplete.onnx").write_bytes(b"no config")

    voices = list_piper_voices(model_dir)
    assert [voice.name for voice in voices] == ["de_DE-thorsten-high", "en_US-lessac-medium"]
    assert voices[0].language == "de_DE"


def test_piper_resolves_language_and_explicit_voice(tmp_path: Path) -> None:
    model_dir = tmp_path / "piper"
    _piper_voice_files(model_dir, ("de_DE-thorsten-high", "en_US-lessac-medium"))
    synthesizer = PiperSpeechSynthesizer(model_dir=model_dir)

    name, path = synthesizer._resolve_voice("de", None)
    assert name == "de_DE-thorsten-high"
    assert path.name == "de_DE-thorsten-high.onnx"
    name, _ = synthesizer._resolve_voice("en-GB", None)
    assert name == "en_US-lessac-medium"
    name, _ = synthesizer._resolve_voice(None, "de_DE-thorsten-high")
    assert name == "de_DE-thorsten-high"


def test_piper_synthesizes_and_falls_back_between_flag_styles(tmp_path: Path) -> None:
    model_dir = tmp_path / "piper"
    _piper_voice_files(model_dir)
    script = tmp_path / "fake-piper"
    script.write_text(
        "#!/usr/bin/env python3\n"
        "import sys, wave\n"
        "args = sys.argv[1:]\n"
        "if '--output_file' in args:\n"
        "    sys.stderr.write('unrecognized argument --output_file\\n')\n"
        "    raise SystemExit(2)\n"
        "out = None\n"
        "for flag in ('--output-file', '-f'):\n"
        "    if flag in args:\n"
        "        out = args[args.index(flag) + 1]\n"
        "text = sys.stdin.read().strip()\n"
        "with wave.open(out, 'wb') as wav:\n"
        "    wav.setnchannels(1)\n"
        "    wav.setsampwidth(2)\n"
        "    wav.setframerate(22050)\n"
        "    wav.writeframes(b'\\x00\\x00' * max(100, len(text) * 100))\n",
        encoding="utf-8",
    )
    script.chmod(0o755)
    synthesizer = PiperSpeechSynthesizer(model_dir=model_dir, binary_path=script)

    speech = asyncio.run(synthesizer.synthesize("Hallo Welt", language="de"))

    assert speech.engine == "piper"
    assert speech.model == "piper"
    assert speech.voice == "de_DE-thorsten-high"
    assert speech.audio.startswith(b"RIFF")
    assert speech.duration_ms > 0


def test_detect_engines_uses_piper_when_requested(tmp_path: Path) -> None:
    model_dir = tmp_path / "piper"
    _piper_voice_files(model_dir)
    fake_bin = tmp_path / "piper-bin"
    fake_bin.write_text("#!/bin/sh\n", encoding="utf-8")
    fake_bin.chmod(0o755)
    settings = Settings(
        data_dir=tmp_path,
        asr_engine="mock",
        llm_engine="mock",
        tts_engine="piper",
        tts_piper_bin=fake_bin,
        tts_piper_dir=model_dir,
    )

    status = asyncio.run(detect_engines(settings))

    assert status.tts_engine == "piper"
    assert status.tts_model == "piper"
    assert [voice.name for voice in status.tts_voices] == ["de_DE-thorsten-high"]


def test_detect_engines_prefers_piper_over_espeak_on_auto(
    tmp_path: Path, monkeypatch
) -> None:
    import ctra.engines as engines

    model_dir = tmp_path / "piper"
    _piper_voice_files(model_dir)
    fake_bin = tmp_path / "piper-bin"
    fake_bin.write_text("#!/bin/sh\n", encoding="utf-8")
    fake_bin.chmod(0o755)
    monkeypatch.setattr(engines.say_tts, "available", lambda: False)
    monkeypatch.setattr(engines.espeak_tts, "available", lambda: True)
    monkeypatch.setattr(
        engines.espeak_tts,
        "list_voices",
        lambda: [Voice(name="German", language="de")],
    )
    settings = Settings(
        data_dir=tmp_path,
        asr_engine="mock",
        llm_engine="mock",
        tts_engine="auto",
        tts_piper_bin=fake_bin,
        tts_piper_dir=model_dir,
    )

    status = asyncio.run(detect_engines(settings))

    assert status.tts_engine == "piper"


def test_missing_piper_degrades_with_hint(tmp_path: Path) -> None:
    settings = Settings(
        data_dir=tmp_path,
        asr_engine="mock",
        llm_engine="mock",
        tts_engine="piper",
        tts_piper_bin=tmp_path / "missing-piper",
        tts_piper_dir=tmp_path / "empty-piper",
    )

    status = asyncio.run(detect_engines(settings))

    assert status.tts_engine == "mock"
    assert any("make models-piper" in note for note in status.notes)
