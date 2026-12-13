"""Measure how CTRA's core process scales when several sessions load a real ASR model.

This is the script behind the multi-session numbers in
``TECH_STACK_ARCHITECTURE_REPORT.md`` and ``RESOURCE_USAGE_AND_CAPACITY.md``.

It starts an isolated core (mock LLM/TTS, real ASR), creates N sessions, streams
a short WAV into each one through the real ``/ws/{session}`` endpoint, and
records the core's resident set size after every transcript.

    # macOS default: synthesise a probe sentence with `say`
    uv run --project services/core python services/core/scripts/assess_runtime_memory.py

    # Use an existing 16 kHz mono WAV and five sessions
    uv run --project services/core python services/core/scripts/assess_runtime_memory.py \
        --wav /tmp/probe.wav --sessions 5

    # Compare engines
    uv run --project services/core python services/core/scripts/assess_runtime_memory.py \
        --engine sherpa-onnx --model parakeet-tdt-0.6b-v3 --sessions 3

The numbers are process RSS from ``ps``; on macOS shared model pages can make
the per-session delta smaller than the model's on-disk size. Use the deltas to
compare architectures, not as an exact model-size table.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
import wave
from pathlib import Path
from typing import Any

from ctra.asr.catalog import SHERPA_MODEL_DIRNAME

try:
    import websockets
except ImportError:  # pragma: no cover - exercised only on a broken install
    websockets = None  # type: ignore[assignment]

PROBE_TEXT = (
    "This is a short architecture probe. The pipeline should transcribe this sentence locally."
)
CHUNK_SAMPLES = 1600  # 100 ms at 16 kHz


def _rss_bytes(pid: int) -> int:
    """Resident set size in bytes, via ps (works on macOS and Linux)."""
    output = subprocess.check_output(["ps", "-o", "rss=", "-p", str(pid)], text=True)
    return int(output.strip()) * 1024


def _port_is_free(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            sock.bind(("127.0.0.1", port))
        except OSError:
            return False
    return True


def _http_json(url: str, payload: dict[str, Any] | None = None) -> Any:
    data = json.dumps(payload).encode() if payload is not None else None
    request = urllib.request.Request(
        url,
        data=data,
        headers={"Content-Type": "application/json"} if data else {},
        method="POST" if data else "GET",
    )
    with urllib.request.urlopen(request, timeout=30) as response:
        body = response.read()
        return json.loads(body) if body else None


def _wait_for_health(url: str, process: subprocess.Popen[str], log_path: Path) -> dict[str, Any]:
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        if process.poll() is not None:
            break
        try:
            with urllib.request.urlopen(f"{url}/api/health", timeout=1) as response:
                if response.status == 200:
                    return json.load(response)
        except (urllib.error.URLError, TimeoutError):
            pass
        time.sleep(0.25)
    tail = ""
    if log_path.exists():
        tail = "\n".join(log_path.read_text(errors="replace").splitlines()[-20:])
    raise SystemExit(f"core did not become healthy at {url}\n{tail}")


def _read_pcm(path: Path) -> bytes:
    with wave.open(str(path), "rb") as handle:
        if handle.getnchannels() != 1 or handle.getsampwidth() != 2:
            raise SystemExit("WAV must be mono 16-bit PCM")
        if handle.getframerate() != 16_000:
            raise SystemExit(f"WAV must be 16 kHz, got {handle.getframerate()} Hz")
        return handle.readframes(handle.getnframes())


def _make_probe_wav(directory: Path) -> Path:
    say = shutil.which("say")
    if say is None:
        raise SystemExit(
            "no --wav given and macOS `say` is not available; pass a 16 kHz mono "
            "16-bit WAV with --wav"
        )
    path = directory / "probe.wav"
    subprocess.run(
        [
            say,
            "-o",
            str(path),
            "--file-format=WAVE",
            "--data-format=LEI16@16000",
            "--",
            PROBE_TEXT,
        ],
        check=True,
    )
    return path


async def _run_session(ws_base: str, session_id: str, pcm: bytes, timeout: float) -> dict[str, Any]:
    got: dict[str, Any] | None = None
    async with websockets.connect(f"{ws_base}/ws/{session_id}", max_size=None) as socket:
        while True:
            first = json.loads(await socket.recv())
            if first.get("type") == "session.state":
                break
        for offset in range(0, len(pcm), CHUNK_SAMPLES * 2):
            await socket.send(pcm[offset : offset + CHUNK_SAMPLES * 2])
            await asyncio.sleep(0.002)
        # Trailing silence closes the segmenter's hangover window.
        for _ in range(12):
            await socket.send(b"\x00\x00" * CHUNK_SAMPLES)
            await asyncio.sleep(0.01)
        deadline = asyncio.get_running_loop().time() + timeout
        while asyncio.get_running_loop().time() < deadline:
            try:
                raw = await asyncio.wait_for(
                    socket.recv(), timeout=max(0.1, deadline - asyncio.get_running_loop().time())
                )
            except TimeoutError:
                break
            if isinstance(raw, bytes):
                continue
            event = json.loads(raw)
            if event.get("type") == "utterance.final":
                got = event["utterance"]
                break
    return got or {}


def _default_sherpa_dir() -> Path | None:
    explicit = os.getenv("CTRA_SHERPA_MODEL_DIR")
    if explicit:
        candidate = Path(explicit).expanduser()
        return candidate if candidate.is_dir() else None
    candidate = Path(__file__).resolve().parents[3] / "data" / "models" / SHERPA_MODEL_DIRNAME
    return candidate if candidate.is_dir() else None


def _start_core(args: argparse.Namespace, data_dir: Path, log_path: Path) -> subprocess.Popen[str]:
    env = os.environ.copy()
    env.update(
        {
            "CTRA_DATA_DIR": str(data_dir),
            "CTRA_ASR_ENGINE": args.engine,
            "CTRA_ASR_MODEL": args.model,
            "CTRA_LLM_ENGINE": "mock",
            "CTRA_TTS_ENGINE": "mock",
            "CTRA_AUTO_REASON": "false",
            "CTRA_RECORD_AUDIO": "true",
        }
    )
    if args.engine == "sherpa-onnx":
        model_dir = args.sherpa_model_dir or _default_sherpa_dir()
        if model_dir is None:
            raise SystemExit(
                "sherpa-onnx needs the Parakeet model; run `make models-sherpa` or pass "
                "--sherpa-model-dir"
            )
        env["CTRA_SHERPA_MODEL_DIR"] = str(model_dir)
    log = log_path.open("w")
    process = subprocess.Popen(
        [
            sys.executable,
            "-m",
            "uvicorn",
            "ctra.main:app",
            "--host",
            "127.0.0.1",
            "--port",
            str(args.port),
            "--log-level",
            "warning",
        ],
        env=env,
        stdout=log,
        stderr=subprocess.STDOUT,
        text=True,
    )
    process._ctra_log = log  # type: ignore[attr-defined]
    return process


def _asr_model_for_engine(engine: str, model: str) -> str:
    if engine == "sherpa-onnx" and model == "base":
        return "parakeet-tdt-0.6b-v3"
    if engine == "apple-speech" and model == "base":
        return "en-US"
    return model


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--engine",
        default="faster-whisper",
        choices=("auto", "faster-whisper", "sherpa-onnx", "apple-speech", "mock"),
    )
    parser.add_argument("--model", default="base", help="ASR model; ignored for mock")
    parser.add_argument("--sessions", type=int, default=3, help="number of sessions to create")
    parser.add_argument("--port", type=int, default=8799)
    parser.add_argument("--wav", type=Path, default=None, help="16 kHz mono 16-bit probe WAV")
    parser.add_argument("--sherpa-model-dir", type=Path, default=None)
    parser.add_argument(
        "--timeout", type=float, default=30.0, help="seconds to wait per transcript"
    )
    parser.add_argument(
        "--data-dir", type=Path, default=None, help="keep data here instead of a temp dir"
    )
    parser.add_argument(
        "--json", action="store_true", help="print a JSON document instead of a table"
    )
    args = parser.parse_args(argv)

    if websockets is None:
        raise SystemExit("websockets is required; run through `uv run --project services/core`")
    if not _port_is_free(args.port):
        raise SystemExit(f"port {args.port} is already in use; pass --port")

    model = _asr_model_for_engine(args.engine, args.model)
    temporary = (
        tempfile.TemporaryDirectory(prefix="ctra-assess-") if args.data_dir is None else None
    )
    root = Path(temporary.name) if temporary else args.data_dir
    assert root is not None
    data_dir = root / "data"
    data_dir.mkdir(parents=True, exist_ok=True)
    wav = args.wav or _make_probe_wav(root)
    pcm = _read_pcm(wav)
    log_path = root / "core.log"
    url = f"http://127.0.0.1:{args.port}"
    ws_base = f"ws://127.0.0.1:{args.port}"
    process = _start_core(args, data_dir, log_path)

    rows: list[dict[str, Any]] = []
    try:
        health = _wait_for_health(url, process, log_path)
        effective = ((health.get("engines") or {}).get("asr") or {}).get("engine")
        if args.engine not in {"auto", "mock"} and effective != args.engine:
            notes = (health.get("engines") or {}).get("notes") or []
            detail = f"; {'; '.join(notes)}" if notes else ""
            raise SystemExit(
                f"requested ASR engine {args.engine}, core reports {effective}{detail}"
            )
        baseline = _rss_bytes(process.pid)
        for index in range(1, args.sessions + 1):
            created = _http_json(
                f"{url}/api/sessions",
                {
                    "title": f"assess-{index}",
                    "settings": {
                        "asr_engine": args.engine,
                        "asr_model": model,
                        "llm_engine": "mock",
                        "reasoning_enabled": False,
                        "auto_reason": False,
                    },
                },
            )
            started = time.perf_counter()
            utterance = asyncio.run(_run_session(ws_base, created["id"], pcm, args.timeout))
            rows.append(
                {
                    "session": index,
                    "text": utterance.get("text"),
                    "asr_latency_ms": utterance.get("latency_ms"),
                    "wall_ms": round((time.perf_counter() - started) * 1000),
                    "rss_mb": round(_rss_bytes(process.pid) / 1024**2, 1),
                }
            )
        time.sleep(0.5)
        retained = _rss_bytes(process.pid)
    finally:
        process.terminate()
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()
        log = getattr(process, "_ctra_log", None)
        if log is not None:
            log.close()

    deltas = [
        row["rss_mb"] - (rows[i - 1]["rss_mb"] if i else baseline / 1024**2)
        for i, row in enumerate(rows)
    ]
    result = {
        "engine": args.engine,
        "model": model,
        "sessions": args.sessions,
        "wav_seconds": round(len(pcm) / 2 / 16_000, 2),
        "baseline_rss_mb": round(baseline / 1024**2, 1),
        "retained_rss_mb": round(retained / 1024**2, 1),
        "rows": rows,
        "per_session_delta_mb": [round(value, 1) for value in deltas],
    }
    if args.json:
        print(json.dumps(result, indent=2))
    else:
        print(f"engine={args.engine} model={model} sessions={args.sessions}")
        print(
            f"baseline {result['baseline_rss_mb']:.1f} MB -> "
            f"retained {result['retained_rss_mb']:.1f} MB"
        )
        print(f"{'session':>7}  {'rss MB':>7}  {'delta MB':>8}  {'asr ms':>7}  transcript")
        for row, delta in zip(rows, deltas, strict=True):
            text = (row["text"] or "(no transcript)")[:56]
            print(
                f"{row['session']:>7}  {row['rss_mb']:>7.1f}  {delta:>8.1f}  "
                f"{str(row['asr_latency_ms']):>7}  {text}"
            )
        print(
            "per-session delta is RSS growth after each session; "
            "retained is RSS after all sockets closed"
        )
    if temporary is not None:
        temporary.cleanup()
    return 0 if all(row["text"] for row in rows) else 1


if __name__ == "__main__":
    raise SystemExit(main())
