"""Stream a 16 kHz mono WAV into a running CTRA core and print what comes back.

A dependency-free smoke test for a containerised (or local) stack:

    uv run --project services/core python e2e/scripts/stream_wav.py \
        --url http://127.0.0.1:8080 --wav /tmp/ctra-test.wav

The audio is sent in 100 ms int16 chunks, exactly like the dashboard's
AudioWorklet, then the script waits for `utterance.final` and `reasoning.final`.
Exit code is non-zero if no transcript arrived.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
import urllib.error
import urllib.request
import wave
from pathlib import Path

import websockets

CHUNK_SAMPLES = 1600  # 100 ms at 16 kHz


def read_pcm(path: Path) -> bytes:
    with wave.open(str(path), "rb") as handle:
        if handle.getnchannels() != 1 or handle.getsampwidth() != 2:
            raise SystemExit("WAV must be mono 16-bit PCM")
        rate = handle.getframerate()
        if rate != 16_000:
            raise SystemExit(f"WAV must be 16 kHz, got {rate} Hz")
        return handle.readframes(handle.getnframes())


def create_session(url: str, title: str, language: str | None) -> str:
    payload: dict[str, object] = {"title": title}
    if language:
        payload["settings"] = {"asr_language": language}
    request = urllib.request.Request(
        f"{url.rstrip('/')}/api/sessions",
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=10) as response:
            return json.load(response)["id"]
    except urllib.error.URLError as exc:
        raise SystemExit(f"cannot reach {url}: {exc}") from exc


async def run(url: str, wav: Path, language: str | None, timeout: float) -> int:
    pcm = read_pcm(wav)
    session_id = create_session(url, "docker smoke", language)
    ws_base = url.rstrip("/").replace("http", "ws", 1)
    print(f"session {session_id} · {len(pcm) // 2 / 16_000:.1f}s audio")

    transcript: str | None = None
    reasoning: str | None = None
    levels = 0

    async with websockets.connect(f"{ws_base}/ws/{session_id}", max_size=None) as socket:
        for offset in range(0, len(pcm), CHUNK_SAMPLES * 2):
            await socket.send(pcm[offset : offset + CHUNK_SAMPLES * 2])
            await asyncio.sleep(0.1)
        # Trailing silence so the segmenter's hangover closes the utterance.
        await socket.send(b"\x00\x00" * CHUNK_SAMPLES * (900 // 100 + 1))

        deadline = asyncio.get_running_loop().time() + timeout
        while asyncio.get_running_loop().time() < deadline:
            remaining = deadline - asyncio.get_running_loop().time()
            try:
                raw = await asyncio.wait_for(socket.recv(), timeout=max(0.1, remaining))
            except TimeoutError:
                break
            if isinstance(raw, bytes):
                continue
            event = json.loads(raw)
            kind = event.get("type")
            if kind == "audio.level":
                levels += 1
            elif kind == "utterance.final":
                transcript = event["utterance"]["text"]
                print(f"utterance.final · {transcript}")
            elif kind == "reasoning.final":
                reasoning = event["reasoning"]["text"]
                print(f"reasoning.final · {reasoning[:120]}{'…' if len(reasoning) > 120 else ''}")
            elif kind in {"error", "warning"}:
                print(f"{kind} · {event.get('message')}")
            if transcript and reasoning:
                break

    print(f"audio.level events: {levels}")
    if not transcript:
        print("FAIL: no utterance.final received", file=sys.stderr)
        return 1
    return 0


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:8080")
    parser.add_argument("--wav", required=True, type=Path)
    parser.add_argument("--language", default=None, help="force asr_language, e.g. de")
    parser.add_argument("--timeout", type=float, default=60.0)
    args = parser.parse_args()
    sys.exit(asyncio.run(run(args.url, args.wav, args.language, args.timeout)))


if __name__ == "__main__":
    main()
