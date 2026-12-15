from __future__ import annotations

import asyncio
import importlib.util
import sys
from dataclasses import dataclass, field
from pathlib import Path

from ctra.asr.apple_speech import AppleSpeechTranscriber
from ctra.asr.apple_speech import default_binary as apple_binary
from ctra.asr.base import Transcriber
from ctra.asr.catalog import (
    APPLE_SPEECH_ENGINE,
    APPLE_SPEECH_MODEL,
    ASR_ENGINES,
    COHERE_ENGINE,
    COHERE_MODEL,
    MOCK_ENGINE,
    SHERPA_ENGINE,
    SHERPA_MODEL,
    VOSK_ENGINE,
    VOSK_MODEL,
    WHISPER_ENGINE,
    cohere_model_available,
    model_available,
)
from ctra.asr.faster_whisper import (
    FasterWhisperTranscriber,
    resolve_compute_type,
    resolve_device,
)
from ctra.asr.mock import MockTranscriber
from ctra.asr.sherpa import SherpaTranscriber
from ctra.config import Settings
from ctra.llm.base import Reasoner
from ctra.llm.mock import MockReasoner
from ctra.llm.ollama import OllamaReasoner, list_models
from ctra.tts import espeak as espeak_tts
from ctra.tts import piper as piper_tts
from ctra.tts import say as say_tts
from ctra.tts.base import SpeechSynthesizer, Voice
from ctra.tts.espeak import EspeakSpeechSynthesizer
from ctra.tts.mock import MockSpeechSynthesizer
from ctra.tts.piper import PiperSpeechSynthesizer
from ctra.tts.say import SaySpeechSynthesizer

MOCK_TTS_MODEL = "mock-tts-1"


@dataclass
class EngineStatus:
    asr_engine: str
    asr_model: str
    llm_engine: str
    llm_model: str
    tts_engine: str = "mock"
    tts_model: str = MOCK_TTS_MODEL
    tts_voices: list[Voice] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)
    ollama_models: list[str] = field(default_factory=list)
    asr_available: tuple[str, ...] = (MOCK_ENGINE,)
    asr_model_dir: Path | None = None
    asr_num_threads: int = 4
    asr_device: str = "auto"
    asr_compute_type: str = "int8"
    asr_apple_bin: Path | None = None
    asr_vosk_dir: Path | None = None
    asr_cohere_dir: Path | None = None

    def to_dict(self) -> dict:
        return {
            "asr": {
                "engine": self.asr_engine,
                "model": self.asr_model,
                "local": True,
                "mock": self.asr_engine == "mock",
                "available": list(self.asr_available),
                "device": self.asr_device,
                "compute_type": self.asr_compute_type,
            },
            "llm": {
                "engine": self.llm_engine,
                "model": self.llm_model,
                "local": True,
                "mock": self.llm_engine == "mock",
            },
            "tts": {
                "engine": self.tts_engine,
                "model": self.tts_model,
                "local": True,
                "mock": self.tts_engine == "mock",
                "voices": [voice.to_dict() for voice in self.tts_voices],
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

    requested = settings.asr_engine.strip().lower()
    if requested not in ASR_ENGINES:
        notes.append(f"Unknown ASR engine '{requested or settings.asr_engine}', using auto")
        requested = "auto"

    whisper_available = _module_available("faster_whisper")
    sherpa_available = _module_available("sherpa_onnx") and model_available(settings.sherpa_dir)
    apple_path = settings.apple_asr_bin or apple_binary()
    apple_available = sys.platform == "darwin" and apple_path is not None
    vosk_dir = settings.vosk_dir
    vosk_available = _module_available("vosk") and vosk_dir.is_dir()
    cohere_dir = settings.cohere_dir
    cohere_available = _module_available("sherpa_onnx") and cohere_model_available(cohere_dir)
    asr_available = (MOCK_ENGINE,) + tuple(
        engine
        for engine, available in (
            (WHISPER_ENGINE, whisper_available),
            (SHERPA_ENGINE, sherpa_available),
            (APPLE_SPEECH_ENGINE, apple_available),
            (VOSK_ENGINE, vosk_available),
            (COHERE_ENGINE, cohere_available),
        )
        if available
    )

    if requested == MOCK_ENGINE:
        asr_engine = MOCK_ENGINE
    elif requested == WHISPER_ENGINE:
        if whisper_available:
            asr_engine = WHISPER_ENGINE
        else:
            notes.append("faster-whisper requested but not installed; using mock ASR")
            asr_engine = MOCK_ENGINE
    elif requested == SHERPA_ENGINE:
        if sherpa_available:
            asr_engine = SHERPA_ENGINE
        else:
            if not _module_available("sherpa_onnx"):
                reason = "sherpa-onnx is not installed (run `make models-sherpa`)"
            elif not settings.sherpa_dir.is_dir():
                reason = f"the Parakeet model is missing at {settings.sherpa_dir}"
            else:
                reason = f"the Parakeet model is incomplete at {settings.sherpa_dir}"
            notes.append(f"sherpa-onnx requested but {reason}; using mock ASR")
            asr_engine = MOCK_ENGINE
    elif requested == APPLE_SPEECH_ENGINE:
        if apple_available:
            asr_engine = APPLE_SPEECH_ENGINE
        else:
            reason = "the helper is not built (run `make native-build`)"
            if sys.platform != "darwin":
                reason = "Apple Speech is macOS-only"
            notes.append(f"apple-speech requested but {reason}; using mock ASR")
            asr_engine = MOCK_ENGINE
    elif requested == VOSK_ENGINE:
        if vosk_available:
            asr_engine = VOSK_ENGINE
        else:
            reason = "vosk is not installed or its model directory is missing"
            notes.append(f"vosk requested but {reason}; using mock ASR")
            asr_engine = MOCK_ENGINE
    elif requested == COHERE_ENGINE:
        if cohere_available:
            asr_engine = COHERE_ENGINE
        else:
            reason = "sherpa-onnx is not installed or the Cohere model directory is missing"
            notes.append(f"cohere-transcribe requested but {reason}; using mock ASR")
            asr_engine = MOCK_ENGINE
    elif settings.asr_prefer == APPLE_SPEECH_ENGINE and apple_available:
        asr_engine = APPLE_SPEECH_ENGINE
        notes.append("CTRA_ASR_PREFER=apple-speech selects the native Apple Speech engine.")
    elif settings.asr_prefer == "auto" and apple_available and settings.asr_language:
        asr_engine = APPLE_SPEECH_ENGINE
        notes.append(
            "A pinned language and the native helper select Apple Speech; "
            "set CTRA_ASR_PREFER=faster-whisper to keep Whisper."
        )
    elif settings.asr_prefer == VOSK_ENGINE and vosk_available:
        asr_engine = VOSK_ENGINE
    elif settings.asr_prefer == COHERE_ENGINE and cohere_available:
        asr_engine = COHERE_ENGINE
    elif settings.asr_prefer == SHERPA_ENGINE and sherpa_available:
        asr_engine = SHERPA_ENGINE
        if whisper_available:
            notes.append("CTRA_ASR_PREFER=sherpa-onnx selects Parakeet over faster-whisper.")
    elif whisper_available:
        asr_engine = WHISPER_ENGINE
    elif sherpa_available:
        asr_engine = SHERPA_ENGINE
        notes.append("faster-whisper is not installed; using the local Parakeet engine")
    else:
        notes.append(
            "No local STT engine is available; using mock ASR "
            "(run `make models` or `make models-sherpa` to enable one)"
        )
        asr_engine = MOCK_ENGINE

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

    tts_engine, tts_model, tts_voices, tts_note = await _detect_tts(settings)
    if tts_note:
        notes.append(tts_note)

    if asr_engine == WHISPER_ENGINE and settings.asr_model.endswith(".en"):
        notes.append(
            "The selected Whisper model is English-only; choose tiny/base/small "
            "for German or other languages."
        )

    asr_model = {
        WHISPER_ENGINE: settings.asr_model,
        SHERPA_ENGINE: SHERPA_MODEL,
        APPLE_SPEECH_ENGINE: APPLE_SPEECH_MODEL,
        VOSK_ENGINE: VOSK_MODEL,
        COHERE_ENGINE: COHERE_MODEL,
        MOCK_ENGINE: "mock-asr-1",
    }[asr_engine]
    asr_device = resolve_device(settings.asr_device) if asr_engine == WHISPER_ENGINE else "cpu"
    asr_compute_type = (
        resolve_compute_type(settings.asr_compute_type, asr_device)
        if asr_engine == WHISPER_ENGINE
        else "int8"
    )
    if asr_engine == WHISPER_ENGINE and asr_device == "mps":
        notes.append(
            "faster-whisper uses the experimental MPS backend on this Mac; "
            "set CTRA_ASR_DEVICE=cpu to compare."
        )
    elif asr_engine == WHISPER_ENGINE and asr_device not in {"auto", "cpu"}:
        notes.append(f"faster-whisper will try the {asr_device} backend first.")
    llm_model = settings.llm_model if llm_engine == "ollama" else "mock-reasoner-1"

    return EngineStatus(
        asr_engine=asr_engine,
        asr_model=asr_model,
        llm_engine=llm_engine,
        llm_model=llm_model,
        tts_engine=tts_engine,
        tts_model=tts_model,
        tts_voices=tts_voices,
        notes=notes,
        ollama_models=ollama_models,
        asr_available=asr_available,
        asr_model_dir=settings.sherpa_dir,
        asr_num_threads=settings.asr_num_threads,
        asr_device=asr_device,
        asr_compute_type=asr_compute_type,
        asr_apple_bin=apple_path,
        asr_vosk_dir=vosk_dir,
        asr_cohere_dir=cohere_dir,
    )


async def _detect_tts(settings: Settings) -> tuple[str, str, list[Voice], str | None]:
    requested = settings.tts_engine
    mock_voices = [Voice(name="mock", language=None)]

    if requested == "mock":
        return "mock", MOCK_TTS_MODEL, mock_voices, None

    if requested not in {"auto", "say", "piper", "espeak"}:
        return (
            "mock",
            MOCK_TTS_MODEL,
            mock_voices,
            f"Unknown TTS engine '{requested}', using mock voice output",
        )

    candidates = ["say", "piper", "espeak"] if requested == "auto" else [requested]
    for candidate in candidates:
        if candidate == "say" and say_tts.available():
            voices = await asyncio.to_thread(say_tts.list_voices)
            return "say", "say", voices, None
        if candidate == "piper":
            executable = piper_tts.binary(settings.tts_piper_bin)
            if executable is None:
                continue
            voices = await asyncio.to_thread(piper_tts.list_voices, settings.piper_dir)
            if voices:
                return "piper", "piper", voices, None
        if candidate == "espeak" and espeak_tts.available():
            voices = await asyncio.to_thread(espeak_tts.list_voices)
            return "espeak", "espeak", voices, None

    if requested == "auto":
        note = "No local TTS voice found; using mock voice output"
    elif requested == "piper":
        note = (
            "piper requested but the binary or a voice model is missing "
            "(install Piper and run `make models-piper`); using mock voice output"
        )
    else:
        note = f"{requested} requested but not available; using mock voice output"
    return "mock", MOCK_TTS_MODEL, mock_voices, note


def make_transcriber(
    engine: str,
    model: str,
    *,
    model_dir: Path | None = None,
    num_threads: int = 4,
    device: str = "auto",
    compute_type: str = "auto",
    apple_bin: Path | None = None,
    vosk_dir: Path | None = None,
) -> Transcriber:
    if engine == VOSK_ENGINE:
        if vosk_dir is None:
            raise ValueError("vosk requires a model directory")
        from ctra.asr.vosk import VoskTranscriber

        return VoskTranscriber(model, model_dir=vosk_dir)
    if engine == COHERE_ENGINE:
        if model_dir is None:
            raise ValueError("cohere-transcribe requires a model directory")
        from ctra.asr.cohere import CohereTranscriber

        return CohereTranscriber(model_dir, num_threads=num_threads)
    if engine == SHERPA_ENGINE:
        if model_dir is None:
            raise ValueError("sherpa-onnx requires a model directory")
        return SherpaTranscriber(
            model_dir=model_dir,
            num_threads=num_threads,
        )
    if engine == APPLE_SPEECH_ENGINE:
        return AppleSpeechTranscriber(
            binary=apple_bin,
            locale=model or "en-US",
        )
    if engine == WHISPER_ENGINE:
        return FasterWhisperTranscriber(
            model=model,
            device=device,
            compute_type=compute_type,
        )
    return fallback_transcriber()


def make_reasoner(
    model: str,
    ollama_url: str,
    num_ctx: int = 4096,
    *,
    keep_alive: str = "30m",
    num_predict: int = 160,
    think: str = "off",
) -> Reasoner:
    return OllamaReasoner(
        model=model,
        base_url=ollama_url,
        num_ctx=num_ctx,
        keep_alive=keep_alive,
        num_predict=num_predict,
        think=think,
    )


def fallback_transcriber() -> Transcriber:
    return MockTranscriber()


def fallback_reasoner() -> Reasoner:
    return MockReasoner()


def make_speech_synthesizer(
    engine: str,
    voices: list[Voice] | None = None,
    *,
    model_dir: Path | None = None,
    piper_bin: Path | None = None,
) -> SpeechSynthesizer:
    if engine == "say":
        return SaySpeechSynthesizer(voices=voices)
    if engine == "piper":
        return PiperSpeechSynthesizer(
            voices=voices,
            model_dir=model_dir,
            binary_path=piper_bin,
        )
    if engine == "espeak":
        return EspeakSpeechSynthesizer(voices=voices)
    return MockSpeechSynthesizer()


def fallback_speech_synthesizer() -> SpeechSynthesizer:
    return MockSpeechSynthesizer()
