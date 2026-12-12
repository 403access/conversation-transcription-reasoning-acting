# syntax=docker/dockerfile:1

# CTRA core: FastAPI + audio segmentation + faster-whisper + SQLite.
# The speech model is baked in as a dependency; weights download on first use
# into the mounted /models/hf volume, so restarts do not re-download them.
FROM python:3.12-slim

COPY --from=ghcr.io/astral-sh/uv:0.11.26 /uv /uvx /bin/

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never \
    HF_HOME=/models/hf \
    PATH="/app/.venv/bin:$PATH"

WORKDIR /app

# libgomp1 is required by ctranslate2 at import time.
# espeak-ng provides the local voice output engine inside the container.
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgomp1 espeak-ng \
    && rm -rf /var/lib/apt/lists/*

# Dependency layer: only invalidated when the lockfile changes.
COPY pyproject.toml uv.lock README.md ./
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-dev --extra stt --no-install-project

COPY src ./src
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-dev --extra stt

RUN useradd --uid 10001 --create-home --shell /usr/sbin/nologin ctra \
    && mkdir -p /data /models/hf \
    && chown -R ctra:ctra /data /models /app

USER ctra

EXPOSE 8787

HEALTHCHECK --interval=15s --timeout=5s --start-period=15s --retries=5 \
    CMD ["python", "-c", "import sys,urllib.request; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8787/api/health', timeout=3).status == 200 else 1)"]

CMD ["uvicorn", "ctra.main:app", "--host", "0.0.0.0", "--port", "8787"]
