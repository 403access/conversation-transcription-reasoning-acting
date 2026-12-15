from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from ctra.asr.catalog import default_cohere_model_dir
from ctra.asr.catalog import default_model_dir as default_sherpa_model_dir

DEFAULT_CORS_ORIGINS = (
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
)


def _env(name: str, default: str | None = None) -> str | None:
    value = os.getenv(name)
    return value if value not in (None, "") else default


def _env_bool(name: str, default: bool) -> bool:
    raw = _env(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def _env_int(name: str, default: int) -> int:
    raw = _env(name)
    if raw is None:
        return default
    try:
        return int(raw)
    except ValueError:
        return default


def _env_float(name: str, default: float) -> float:
    raw = _env(name)
    if raw is None:
        return default
    try:
        return float(raw)
    except ValueError:
        return default


@dataclass(frozen=True)
class Settings:
    """Process-wide configuration. Session-level overrides live in SessionSettings."""

    data_dir: Path
    default_profile: str = "balanced"
    asr_engine: str = "auto"
    asr_prefer: str = "auto"
    asr_model: str = "base"
    asr_language: str | None = None
    asr_device: str = "auto"
    asr_compute_type: str = "auto"
    asr_num_threads: int = 4
    asr_concurrency: int = 1
    asr_ensemble: tuple[str, ...] = ()
    asr_ensemble_timeout_s: float = 30.0
    max_sessions: int = 8
    model_idle_s: int = 300
    sherpa_model_dir: Path | None = None
    vosk_model_dir: Path | None = None
    cohere_model_dir: Path | None = None
    apple_asr_bin: Path | None = None
    llm_engine: str = "auto"
    llm_model: str = "llama3.2:3b"
    llm_num_ctx: int = 4096
    llm_num_predict: int = 160
    llm_keep_alive: str = "30m"
    llm_think: str = "off"
    ollama_url: str = "http://127.0.0.1:11434"
    tts_engine: str = "auto"
    tts_voice: str | None = None
    tts_auto_speak: bool = False
    tts_max_chars: int = 600
    tts_chunk_chars: int = 240
    tts_piper_bin: Path | None = None
    tts_piper_dir: Path | None = None
    cors_origins: tuple[str, ...] = DEFAULT_CORS_ORIGINS
    auto_reason: bool = True
    reason_debounce_ms: int = 1500
    context_utterances: int = 8
    max_utterance_ms: int = 8000
    silence_ms: int = 450
    vad_threshold: float = 0.012
    record_audio: bool = True
    recording_max_gb: float = 2.0
    recording_max_total_gb: float = 0.0
    recording_max_age_days: int = 0

    @property
    def db_path(self) -> Path:
        return self.data_dir / "ctra.db"

    @property
    def recordings_dir(self) -> Path:
        return self.data_dir / "recordings"

    @property
    def recording_max_bytes(self) -> int | None:
        if self.recording_max_gb <= 0:
            return None
        return int(self.recording_max_gb * 1024**3)

    @property
    def recording_max_total_bytes(self) -> int:
        if self.recording_max_total_gb <= 0:
            return 0
        return int(self.recording_max_total_gb * 1024**3)

    @property
    def sherpa_dir(self) -> Path:
        return self.sherpa_model_dir or default_sherpa_model_dir(self.data_dir)

    @property
    def vosk_dir(self) -> Path:
        return self.vosk_model_dir or self.data_dir / "models" / "vosk-model-small-en-us-0.15"

    @property
    def cohere_dir(self) -> Path:
        return self.cohere_model_dir or default_cohere_model_dir(self.data_dir)

    @property
    def piper_dir(self) -> Path:
        return self.tts_piper_dir or self.data_dir / "models" / "piper"


def load_settings() -> Settings:
    language = _env("CTRA_ASR_LANGUAGE", "auto")
    if language is not None and language.strip().lower() == "auto":
        language = None

    extra_origins = tuple(
        origin.strip()
        for origin in (_env("CTRA_CORS_ORIGINS", "") or "").split(",")
        if origin.strip()
    )

    return Settings(
        data_dir=Path(_env("CTRA_DATA_DIR", "./data") or "./data").expanduser(),
        default_profile=(_env("CTRA_PROFILE", "balanced") or "balanced").strip().lower(),
        asr_engine=(_env("CTRA_ASR_ENGINE", "auto") or "auto").strip().lower(),
        asr_prefer=(_env("CTRA_ASR_PREFER", "auto") or "auto").strip().lower(),
        asr_model=_env("CTRA_ASR_MODEL", "base") or "base",
        asr_language=language,
        asr_device=(_env("CTRA_ASR_DEVICE", "auto") or "auto").strip().lower(),
        asr_compute_type=(_env("CTRA_ASR_COMPUTE_TYPE", "auto") or "auto").strip().lower(),
        asr_num_threads=max(1, _env_int("CTRA_ASR_NUM_THREADS", 4)),
        asr_concurrency=max(1, _env_int("CTRA_ASR_CONCURRENCY", 1)),
        asr_ensemble=tuple(
            item.strip()
            for item in (_env("CTRA_ASR_ENSEMBLE", "") or "").split(",")
            if item.strip()
        ),
        asr_ensemble_timeout_s=max(1.0, _env_float("CTRA_ASR_ENSEMBLE_TIMEOUT_S", 30.0)),
        max_sessions=max(0, _env_int("CTRA_MAX_SESSIONS", 8)),
        model_idle_s=max(0, _env_int("CTRA_MODEL_IDLE_S", 300)),
        sherpa_model_dir=(
            Path(raw).expanduser() if (raw := _env("CTRA_SHERPA_MODEL_DIR")) is not None else None
        ),
        apple_asr_bin=(
            Path(raw).expanduser() if (raw := _env("CTRA_APPLE_ASR_BIN")) is not None else None
        ),
        vosk_model_dir=(
            Path(raw).expanduser() if (raw := _env("CTRA_VOSK_MODEL_DIR")) is not None else None
        ),
        cohere_model_dir=(
            Path(raw).expanduser() if (raw := _env("CTRA_COHERE_MODEL_DIR")) is not None else None
        ),
        llm_engine=(_env("CTRA_LLM_ENGINE", "auto") or "auto").strip().lower(),
        llm_model=_env("CTRA_LLM_MODEL", "llama3.2:3b") or "llama3.2:3b",
        llm_num_ctx=_env_int("CTRA_LLM_NUM_CTX", 4096),
        llm_num_predict=max(32, _env_int("CTRA_LLM_NUM_PREDICT", 160)),
        llm_keep_alive=(_env("CTRA_LLM_KEEP_ALIVE", "30m") or "30m").strip(),
        llm_think=(
            raw_think
            if (raw_think := (_env("CTRA_LLM_THINK", "off") or "off").strip().lower())
            in {"off", "low", "medium", "high"}
            else "off"
        ),
        ollama_url=_env("CTRA_OLLAMA_URL", "http://127.0.0.1:11434") or "http://127.0.0.1:11434",
        tts_engine=(_env("CTRA_TTS_ENGINE", "auto") or "auto").strip().lower(),
        tts_voice=_env("CTRA_TTS_VOICE"),
        tts_auto_speak=_env_bool("CTRA_TTS_AUTO_SPEAK", False),
        tts_max_chars=max(80, _env_int("CTRA_TTS_MAX_CHARS", 600)),
        tts_chunk_chars=max(80, _env_int("CTRA_TTS_CHUNK_CHARS", 240)),
        tts_piper_bin=(
            Path(raw).expanduser() if (raw := _env("CTRA_TTS_PIPER_BIN")) is not None else None
        ),
        tts_piper_dir=(
            Path(raw).expanduser()
            if (raw := _env("CTRA_TTS_PIPER_MODEL_DIR")) is not None
            else None
        ),
        cors_origins=DEFAULT_CORS_ORIGINS + extra_origins,
        auto_reason=_env_bool("CTRA_AUTO_REASON", True),
        reason_debounce_ms=_env_int("CTRA_REASON_DEBOUNCE_MS", 1500),
        context_utterances=_env_int("CTRA_CONTEXT_UTTERANCES", 8),
        max_utterance_ms=_env_int("CTRA_MAX_UTTERANCE_MS", 8000),
        silence_ms=_env_int("CTRA_SILENCE_MS", 450),
        vad_threshold=_env_float("CTRA_VAD_THRESHOLD", 0.012),
        record_audio=_env_bool("CTRA_RECORD_AUDIO", True),
        recording_max_gb=max(0.0, _env_float("CTRA_RECORDING_MAX_GB", 2.0)),
        recording_max_total_gb=max(0.0, _env_float("CTRA_RECORDING_MAX_TOTAL_GB", 0.0)),
        recording_max_age_days=max(0, _env_int("CTRA_RECORDING_MAX_AGE_DAYS", 0)),
    )
