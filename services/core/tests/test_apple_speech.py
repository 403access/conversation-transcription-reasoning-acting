from __future__ import annotations

import asyncio
import stat
from pathlib import Path

import numpy as np

from ctra.asr.apple_speech import AppleSpeechTranscriber


def _fake_helper(path: Path) -> Path:
    script = """#!/usr/bin/env python3
import base64, json, sys
for line in sys.stdin:
    request = json.loads(line)
    pcm = base64.b64decode(request["pcm"])
    print(json.dumps({"type": "partial", "text": "hel", "language": request["locale"]}), flush=True)
    print(json.dumps({
        "type": "final",
        "text": "hello " + str(len(pcm)) + " bytes",
        "language": request["locale"],
    }), flush=True)
"""
    path.write_text(script)
    path.chmod(path.stat().st_mode | stat.S_IXUSR)
    return path


def test_apple_speech_transcriber_uses_the_stdio_helper(tmp_path: Path) -> None:
    helper = _fake_helper(tmp_path / "ctra-asr")
    transcriber = AppleSpeechTranscriber(binary=helper, locale="en-US")

    pcm = np.zeros(1_600, dtype=np.int16)

    async def run() -> str:
        try:
            result = await transcriber.transcribe(pcm, 16_000, "de-DE")
            return result.text
        finally:
            await transcriber.close()

    assert asyncio.run(run()) == "hello 3200 bytes"


def test_apple_speech_transcriber_reports_a_missing_helper(monkeypatch) -> None:
    from ctra.asr import apple_speech

    monkeypatch.setattr(apple_speech, "default_binary", lambda: None)
    try:
        AppleSpeechTranscriber(binary=None)
    except RuntimeError as exc:
        assert "native-build" in str(exc)
    else:
        raise AssertionError("expected a missing-helper error")
