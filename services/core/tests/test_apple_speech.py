from __future__ import annotations

import asyncio
import stat
from pathlib import Path

import numpy as np

from ctra.asr.apple_speech import AppleSpeechTranscriber


def _fake_helper(path: Path) -> Path:
    script = """#!/usr/bin/env python3
import base64, json, sys
if "--stream" in sys.argv:
    print(json.dumps({"type": "ready", "language": "en-US"}), flush=True)
    started = False
    for line in sys.stdin:
        request = json.loads(line)
        if request.get("type") == "start":
            print(json.dumps({"type": "ready", "language": "en-US"}), flush=True)
        elif request.get("type") == "pcm":
            print(json.dumps({
                "type": "partial", "text": "hel", "language": "en-US",
                "start_ms": 0, "end_ms": 100,
            }), flush=True)
            print(json.dumps({
                "type": "final", "text": "hello", "language": "en-US",
                "start_ms": 0, "end_ms": 100,
            }), flush=True)
            started = True
        elif request.get("type") == "end":
            print(json.dumps({"type": "stream_end"}), flush=True)
            break
    raise SystemExit(0)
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


def test_apple_speech_stream_emits_partial_and_final(tmp_path: Path) -> None:
    helper = _fake_helper(tmp_path / "ctra-asr")
    transcriber = AppleSpeechTranscriber(binary=helper, locale="en-US")
    events = []

    async def run() -> None:
        try:
            await transcriber.start_stream("en-US")

            async def collect() -> None:
                async for event in transcriber.stream_events():
                    events.append((event.kind, event.text, event.start_ms, event.end_ms))

            task = asyncio.create_task(collect())
            await transcriber.feed_stream(np.zeros(1_600, dtype=np.int16), 16_000)
            await asyncio.sleep(0.05)
            await transcriber.stop_stream()
            await task
        finally:
            await transcriber.close()

    asyncio.run(run())

    assert events == [("partial", "hel", 0, 100), ("final", "hello", 0, 100)]
