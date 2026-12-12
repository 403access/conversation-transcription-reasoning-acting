from __future__ import annotations

import importlib.util
from dataclasses import dataclass, field

from ctra.asr.base import Transcriber
from ctra.asr.faster_whisper import FasterWhisperTranscriber
from ctra.asr.mock import MockTranscriber
from ctra.config import Settings
from ctra.llm.base import Reasoner
from ctra.llm.mock import MockReasoner
from ctra.llm.ollama import OllamaReasoner, list_models


@dataclass
class EngineStatus:
    asr_engine: str
    asr_model: str
    llm_engine: str
    llm_model: str
    notes: list[str] = field(default_factory=list)
    ollama_models: list[str] = field(default_factory=list)

    def to_dict(self) -> dict:
        return {
            "asr": {
                "engine": self.asr_engine,
                "model": self.asr_model,
                "local": True,
                "mock": self.asr_engine == "mock",
            },
            "llm": {
                "engine": self.llm_engine,
                "model": self.llm_model,
                "local": True,
                "mock": self.llm_engine == "mock",
            },
            "notes": self.notes,
            "ollama_models": self.ollama_models,
        }


def _module_available(name: str) -> bool:
    try:
        return importlib.util.find_spec(name) is not None
    except (ImportError, ValueError):
        return False


async def detect_engines(settings: Settings) -> EngineStatus:
    notes: list[str] = []

    asr_engine = settings.asr_engine
    if asr_engine in {"auto", "faster-whisper"}:
        if _module_available("faster_whisper"):
            asr_engine = "faster-whisper"
        else:
            if asr_engine == "faster-whisper":
                notes.append("faster-whisper requested but not installed; using mock ASR")
            else:
                notes.append(
                    "faster-whisper not installed; using mock ASR (run `make models` to enable it)"
                )
            asr_engine = "mock"
    elif asr_engine != "mock":
        notes.append(f"Unknown ASR engine '{asr_engine}', using mock ASR")
        asr_engine = "mock"

    ollama_models: list[str] = []
    llm_engine = settings.llm_engine
    if llm_engine in {"auto", "ollama"}:
        ollama_models = await list_models(settings.ollama_url)
        if ollama_models:
            llm_engine = "ollama"
        else:
            if llm_engine == "ollama":
                notes.append("Ollama is unreachable; using mock reasoning")
            else:
                notes.append(
                    "Ollama is not running; using mock reasoning "
                    "(start it and pull a model to enable)"
                )
            llm_engine = "mock"
    elif llm_engine != "mock":
        notes.append(f"Unknown LLM engine '{llm_engine}', using mock reasoning")
        llm_engine = "mock"

    if asr_engine == "faster-whisper" and settings.asr_model.endswith(".en"):
        notes.append(
            "The selected Whisper model is English-only; choose tiny/base/small "
            "for German or other languages."
        )

    asr_model = settings.asr_model if asr_engine == "faster-whisper" else "mock-asr-1"
    llm_model = settings.llm_model if llm_engine == "ollama" else "mock-reasoner-1"

    return EngineStatus(
        asr_engine=asr_engine,
        asr_model=asr_model,
        llm_engine=llm_engine,
        llm_model=llm_model,
        notes=notes,
        ollama_models=ollama_models,
    )


def make_transcriber(model: str) -> Transcriber:
    return FasterWhisperTranscriber(model=model)


def make_reasoner(model: str, ollama_url: str, num_ctx: int = 4096) -> Reasoner:
    return OllamaReasoner(model=model, base_url=ollama_url, num_ctx=num_ctx)


def fallback_transcriber() -> Transcriber:
    return MockTranscriber()


def fallback_reasoner() -> Reasoner:
    return MockReasoner()
