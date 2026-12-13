"""Measure Ollama's model load time, memory and generation speed for CTRA.

This is the script behind the LLM numbers in
``TECH_STACK_ARCHITECTURE_REPORT.md`` and ``RESOURCE_USAGE_AND_CAPACITY.md``.

It asks Ollama to load each model with the same context window CTRA uses
(``num_ctx=4096`` by default), generates a short answer, and reports:

* wall time, model load time, prompt evaluation and generation time
* generated tokens per second
* the memory Ollama reports in ``/api/ps``
* the on-disk model size from ``/api/tags``

    uv run --project services/core python services/core/scripts/assess_ollama.py
    uv run --project services/core python services/core/scripts/assess_ollama.py \
        --models llama3.2:3b gemma4:e4b-it-qat --num-ctx 4096
    # Release the model from memory after measuring it:
    uv run --project services/core python services/core/scripts/assess_ollama.py --keep-alive 0

Ollama's reported memory is useful for comparison but not a substitute for
measuring the whole machine: the daemon, Metal driver and the CTRA process add
their own overhead.
"""

from __future__ import annotations

import argparse
import json
import time
import urllib.error
import urllib.request
from typing import Any

PROMPT = "In two sentences, explain what a local voice assistant is."


def _post(url: str, path: str, payload: dict[str, Any], timeout: float = 300) -> dict[str, Any]:
    request = urllib.request.Request(
        f"{url.rstrip('/')}{path}",
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.load(response)


def _get(url: str, path: str, timeout: float = 10) -> dict[str, Any]:
    try:
        with urllib.request.urlopen(f"{url.rstrip('/')}{path}", timeout=timeout) as response:
            return json.load(response)
    except (urllib.error.URLError, TimeoutError, ValueError):
        return {}


def _seconds(value: Any) -> float | None:
    try:
        return round(int(value) / 1e9, 3)
    except (TypeError, ValueError):
        return None


def _tags(url: str) -> dict[str, int]:
    payload = _get(url, "/api/tags")
    return {
        str(item.get("name")): int(item.get("size") or 0)
        for item in payload.get("models", [])
        if item.get("name")
    }


def _loaded(url: str) -> dict[str, dict[str, Any]]:
    payload = _get(url, "/api/ps")
    return {str(item.get("name")): item for item in payload.get("models", []) if item.get("name")}


def measure(
    url: str,
    model: str,
    *,
    num_ctx: int,
    num_predict: int,
    temperature: float,
    keep_alive: str,
) -> dict[str, Any]:
    started = time.perf_counter()
    try:
        answer = _post(
            url,
            "/api/chat",
            {
                "model": model,
                "messages": [{"role": "user", "content": PROMPT}],
                "stream": False,
                "keep_alive": keep_alive,
                "options": {
                    "num_ctx": num_ctx,
                    "num_predict": num_predict,
                    "temperature": temperature,
                },
            },
        )
    except (urllib.error.URLError, TimeoutError, ValueError) as exc:
        return {"model": model, "error": str(exc)}
    wall = round(time.perf_counter() - started, 3)
    load = _seconds(answer.get("load_duration"))
    prompt_eval = _seconds(answer.get("prompt_eval_duration"))
    eval_time = _seconds(answer.get("eval_duration"))
    completion = answer.get("eval_count")
    tokens_per_second = (
        round(float(completion) / eval_time, 1) if completion and eval_time else None
    )
    return {
        "model": model,
        "wall_s": wall,
        "load_s": load,
        "prompt_eval_s": prompt_eval,
        "generation_s": eval_time,
        "prompt_tokens": answer.get("prompt_eval_count"),
        "completion_tokens": completion,
        "tokens_per_second": tokens_per_second,
        "num_ctx": num_ctx,
        "keep_alive": keep_alive,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:11434")
    parser.add_argument("--models", nargs="+", default=["llama3.2:3b"])
    parser.add_argument("--num-ctx", type=int, default=4096)
    parser.add_argument("--num-predict", type=int, default=64)
    parser.add_argument("--temperature", type=float, default=0.3)
    parser.add_argument(
        "--keep-alive", default="5m", help='Ollama keep_alive, e.g. "5m" or "0" to unload'
    )
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)

    if not _get(args.url, "/api/version"):
        raise SystemExit(f"cannot reach Ollama at {args.url}; start `ollama serve` first")

    disk = _tags(args.url)
    rows: list[dict[str, Any]] = []
    for model in args.models:
        result = measure(
            args.url,
            model,
            num_ctx=args.num_ctx,
            num_predict=args.num_predict,
            temperature=args.temperature,
            keep_alive=args.keep_alive,
        )
        result["disk_bytes"] = disk.get(model) or disk.get(f"{model}:latest")
        loaded = _loaded(args.url).get(model) or _loaded(args.url).get(f"{model}:latest") or {}
        result["ollama_ps"] = {
            "size_bytes": loaded.get("size"),
            "size_vram_bytes": loaded.get("size_vram"),
            "context_length": loaded.get("context_length"),
            "processor": "GPU" if loaded.get("size_vram") else None,
        }
        rows.append(result)

    if args.json:
        print(json.dumps(rows, indent=2))
    else:
        print(
            f"{'model':<22} {'diskGB':>7} {'load':>6} {'prompt':>7} "
            f"{'tok/s':>7} {'wall':>6} {'VRAM':>7}"
        )
        for row in rows:
            if row.get("error"):
                print(f"{row['model']:<22} error: {row['error']}")
                continue
            disk_gb = (row.get("disk_bytes") or 0) / 1024**3
            vram = (row.get("ollama_ps", {}).get("size_bytes") or 0) / 1024**3
            print(
                f"{row['model']:<22} {disk_gb:>7.2f} {str(row['load_s']):>6} "
                f"{str(row['prompt_eval_s']):>7} {str(row['tokens_per_second']):>7} "
                f"{row['wall_s']:>6.2f} {vram:>7.2f}"
            )
        print(
            "VRAM is Ollama's /api/ps size, not total system use; "
            "`size` can be implementation-specific."
        )
    return 0 if all("error" not in row for row in rows) else 1


if __name__ == "__main__":
    raise SystemExit(main())
