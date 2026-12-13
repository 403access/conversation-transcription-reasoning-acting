"""ASR engine catalogue shared by detection, resources and the dashboard API."""

from __future__ import annotations

from pathlib import Path

ASR_ENGINES = ("auto", "faster-whisper", "sherpa-onnx", "apple-speech", "mock")

WHISPER_ENGINE = "faster-whisper"
SHERPA_ENGINE = "sherpa-onnx"
APPLE_SPEECH_ENGINE = "apple-speech"
MOCK_ENGINE = "mock"

WHISPER_MODELS = (
    "tiny",
    "base",
    "small",
    "medium",
    "large-v3",
    "large-v3-turbo",
    "tiny.en",
    "base.en",
)

SHERPA_MODEL = "parakeet-tdt-0.6b-v3"
SHERPA_MODEL_DIRNAME = "sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8"
SHERPA_MODEL_URL = (
    "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/"
    f"{SHERPA_MODEL_DIRNAME}.tar.bz2"
)
SHERPA_MODEL_FILES = (
    "encoder.int8.onnx",
    "decoder.int8.onnx",
    "joiner.int8.onnx",
    "tokens.txt",
)
SHERPA_MODEL_DISK_BYTES = 640 * 1024**2
SHERPA_MODEL_LICENSE = "CC-BY-4.0"

APPLE_SPEECH_MODEL = "apple-speech"

ASR_MODEL_CHOICES = (*WHISPER_MODELS, SHERPA_MODEL, APPLE_SPEECH_MODEL)


def model_options() -> dict[str, list[str]]:
    """Models offered for each engine setting."""
    return {
        "auto": list(WHISPER_MODELS),
        WHISPER_ENGINE: list(WHISPER_MODELS),
        SHERPA_ENGINE: [SHERPA_MODEL],
        APPLE_SPEECH_ENGINE: [APPLE_SPEECH_MODEL],
        MOCK_ENGINE: ["mock-asr-1"],
    }


def engine_for_model(model: str) -> str:
    if model == SHERPA_MODEL:
        return SHERPA_ENGINE
    if model == APPLE_SPEECH_MODEL:
        return APPLE_SPEECH_ENGINE
    return WHISPER_ENGINE


def default_model_dir(data_dir: Path) -> Path:
    return data_dir / "models" / SHERPA_MODEL_DIRNAME


def model_available(model_dir: Path) -> bool:
    return model_dir.is_dir() and all((model_dir / name).is_file() for name in SHERPA_MODEL_FILES)
