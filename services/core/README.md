# ctra-core

FastAPI service behind CTRA. It owns the audio pipeline (voice activity
segmentation → speech-to-text), raw session recordings, local reasoning through
Ollama, local voice output (`say`/`espeak`/mock), action execution, ASR
benchmarks and the SQLite session store. The dashboard talks to it over REST and
a single WebSocket per session.

```bash
uv sync --group dev --extra stt   # --extra stt installs faster-whisper
uv run uvicorn ctra.main:app --reload --port 8787
```

Configuration is environment driven — see `.env.example` in the repository root
and `docs/docs/configuration.md`. Running the API with `uv run pytest` uses the
deterministic mock engines unless a test opts in to the real ones.
