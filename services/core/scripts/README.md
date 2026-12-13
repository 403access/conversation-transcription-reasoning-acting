# Assessment scripts

Small measurement harnesses for the architecture and hardware reports
([`TECH_STACK_ARCHITECTURE_REPORT.md`](../../../TECH_STACK_ARCHITECTURE_REPORT.md),
[`RESOURCE_USAGE_AND_CAPACITY.md`](../../../RESOURCE_USAGE_AND_CAPACITY.md),
[`NATIVE_PERFORMANCE_PLAN.md`](../../../NATIVE_PERFORMANCE_PLAN.md)).
They are not part of the test suite and never run in CI; run them on a machine
where the models are already installed.

```bash
make assess          # runtime memory + Ollama + ASR backend + capacity arithmetic
```

| Script | What it measures | Prerequisites |
| --- | --- | --- |
| `assess_runtime_memory.py` | Core RSS while 1..N sessions load a real ASR engine, plus per-session ASR latency | `faster-whisper` (`make models`) or Parakeet (`make models-sherpa`); macOS `say` for the default probe WAV |
| `assess_asr_backend.py` | faster-whisper CPU vs MPS, with and without precise word timestamps, on one fixture clip | `faster-whisper` and a committed fixture |
| `assess_ollama.py` | Model load time, prompt/generation time, tokens/s, Ollama-reported memory | Ollama running and the model pulled |
| `assess_capacity.py` | Audio recording rate, queue memory, TTS message size, model RAM and disk budget | none (pure arithmetic) |

## Runtime memory

```bash
# Default: faster-whisper/base, 3 sessions, generated probe sentence
make assess-runtime

# Four sessions, an existing 16 kHz mono WAV, JSON output
uv run --project services/core python services/core/scripts/assess_runtime_memory.py \
  --engine faster-whisper --model base --sessions 4 --wav /tmp/probe.wav --json

# Parakeet, using the model downloaded by `make models-sherpa`
uv run --project services/core python services/core/scripts/assess_runtime_memory.py \
  --engine sherpa-onnx --model parakeet-tdt-0.6b-v3 --sessions 2
```

The script starts its own core on `--port` (default `8799`) with a temporary
data directory, mock LLM/TTS and `auto_reason=false`, so it does not touch your
normal `data/` directory or a running dev server. Pass `--data-dir` to keep the
recordings and SQLite file.

Reading the output:

* `baseline` is the core after startup, before any model is loaded.
* The first session includes the model load; later sessions show the marginal
  cost of one more session runtime.
* `retained` is measured after every WebSocket is closed. It does **not** drop
  today because `RuntimeHub` keeps each session runtime, and its model, alive.

The numbers are process RSS from `ps`. Shared model pages can make the marginal
delta smaller than the model file size, and ONNX models can copy their weights;
treat the deltas as architecture evidence, not as a model-size table.

> On `origin/main` (PR #9) sessions share a ref-counted ASR pool, so this script
> should show roughly one model plus small per-session growth, not one model per
> session. The pre-PR tables in `RESOURCE_USAGE_AND_CAPACITY.md` are the
> “before” measurement.

## ASR backend

```bash
# Default: base on CPU int8 and Apple MPS float16, with/without word timestamps
make assess-asr

# Five runs over a longer clip
uv run --project services/core python services/core/scripts/assess_asr_backend.py \
  --model base --start 6 --duration 15 --runs 5
```

`device="auto"` in faster-whisper chooses CUDA when present and otherwise CPU;
it does not choose MPS. The script makes the backend explicit and reports best
and median wall time, RTF and text similarity to the CPU baseline. MPS is
experimental in CTranslate2: validate WER before making it the default.

## Ollama

```bash
# Default: llama3.2:3b at CTRA's 4096-token context
make assess-ollama

# Compare models and release them afterwards
uv run --project services/core python services/core/scripts/assess_ollama.py \
  --models llama3.2:3b gemma4:e4b-it-qat --num-ctx 4096 --keep-alive 0
```

The script uses the same `num_ctx`, `num_predict` and streaming=false shape as
the CTRA reasoner. `/api/ps` memory is Ollama's own accounting; use `ps` or
Activity Monitor for whole-machine numbers.

## Capacity arithmetic

```bash
make assess-capacity

uv run --project services/core python services/core/scripts/assess_capacity.py \
  --sessions 3 --hours 8 --asr-model base --llm-model llama3.2:3b --num-ctx 4096
```

The capacity script reports binary MiB/GiB. The recording rate is
`16,000 samples/s × 2 bytes = 32,000 B/s` before any filesystem overhead, and
the backlog is `queue depth (32) × max utterance (15 s) × 32 kB/s` per session.
