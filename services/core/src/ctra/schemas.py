from __future__ import annotations

import re
from typing import Literal

from pydantic import BaseModel, Field, field_validator

PIPELINE_MODES = ("realtime", "digest", "assist", "capture")
_MODEL_PATTERN = r"^[A-Za-z0-9][A-Za-z0-9._:/+-]{0,63}$"
_PROFILE_ID_PATTERN = r"^[a-z0-9][a-z0-9-]{1,31}$"

DEFAULT_SYSTEM_PROMPT = (
    "You are CTRA, a local assistant listening to a live conversation through a microphone. "
    "You see only the recent transcript. Respond in at most 80 words: name what matters now "
    "and what should happen next. Be concrete, never invent facts that are not in the "
    "transcript, and prefer silence over filler.\n\n"
    "Always reply in the language of the most recent transcript line. A German "
    "transcript gets a German reply; an English transcript gets an English reply. "
    "Keep action payloads in the same language as the conversation.\n\n"
    "You may propose actions. When you do, end your reply with a fenced block exactly like:\n"
    "```actions\n"
    '[{"type": "note.add", "payload": {"text": "..."}}]\n'
    "```\n"
    "Allowed actions:\n"
    '- note.add  {"text": string}          save a note\n'
    '- task.create {"title": string}       create a follow-up task\n'
    "Never wrap ordinary prose in the actions block. If no action is needed, omit the block."
)


class SessionSettings(BaseModel):
    profile: str = "custom"
    asr_engine: Literal[
        "auto", "faster-whisper", "sherpa-onnx", "apple-speech", "vosk", "cohere-transcribe", "mock"
    ] = "auto"
    asr_model: str = Field(default="base", min_length=1)
    asr_ensemble: list[str] = Field(default_factory=list, max_length=4)
    asr_language: str | None = None
    llm_engine: Literal["auto", "ollama", "mock"] = "auto"
    llm_model: str = Field(default="llama3.2:3b", min_length=1)
    llm_think: Literal["off", "low", "medium", "high"] = "off"
    reasoning_enabled: bool = True
    auto_reason: bool = True
    reason_every: int = Field(default=1, ge=1, le=10)
    reason_debounce_ms: int = Field(default=1500, ge=250, le=15000)
    context_utterances: int = Field(default=8, ge=1, le=50)
    audio_chunk_ms: int = Field(default=100, ge=10, le=1000)
    speak_replies: bool = False
    tts_voice: str | None = None
    system_prompt: str = DEFAULT_SYSTEM_PROMPT

    @field_validator("asr_ensemble")
    @classmethod
    def _ensemble(cls, value: list[str]) -> list[str]:
        cleaned: list[str] = []
        for item in value:
            model = str(item).strip()
            if not model:
                continue
            if model not in cleaned:
                cleaned.append(model)
        return cleaned


class SessionCreate(BaseModel):
    title: str | None = None
    profile: str | None = None
    settings: SessionSettings | None = None


class SessionPatch(BaseModel):
    title: str | None = None
    settings: SessionSettings | None = None


class ReasonRequest(BaseModel):
    prompt: str | None = None


class BenchmarkRequest(BaseModel):
    """ASR models to replay the session recording through."""

    models: list[str] = Field(default_factory=lambda: ["base", "small"], min_length=1, max_length=8)
    language: str | None = None
    reference: str | None = Field(default=None, max_length=200_000)

    @field_validator("models")
    @classmethod
    def _models(cls, value: list[str]) -> list[str]:
        cleaned: list[str] = []
        for item in value:
            model = item.strip()
            if not re.fullmatch(_MODEL_PATTERN, model):
                raise ValueError(f"invalid model id: {item}")
            if model not in cleaned:
                cleaned.append(model)
        if not cleaned:
            raise ValueError("at least one model is required")
        return cleaned

    @field_validator("language")
    @classmethod
    def _language(cls, value: str | None) -> str | None:
        if value is None or value in ("", "auto"):
            return None
        language = value.strip().lower()
        if not (2 <= len(language) <= 8 and language.replace("-", "").isalnum()):
            raise ValueError("language must be a short code such as de or en")
        return language


class ProfileCreate(BaseModel):
    """Fields a dashboard user may set for a custom profile."""

    id: str = Field(pattern=_PROFILE_ID_PATTERN)
    name: str = Field(min_length=1, max_length=60)
    tagline: str | None = Field(default=None, max_length=160)
    description: str | None = Field(default=None, max_length=600)
    pipeline: Literal["realtime", "digest", "assist", "capture"] = "realtime"
    asr_engine: Literal[
        "auto", "faster-whisper", "sherpa-onnx", "apple-speech", "vosk", "cohere-transcribe", "mock"
    ] = "auto"
    asr_model: str = Field(default="base", pattern=_MODEL_PATTERN)
    asr_language: str | None = None
    llm_engine: Literal["auto", "ollama", "mock"] = "auto"
    llm_model: str = Field(default="llama3.2:3b", pattern=_MODEL_PATTERN)
    llm_think: Literal["off", "low", "medium", "high"] = "off"
    reasoning_enabled: bool = True
    auto_reason: bool = True
    reason_every: int = Field(default=1, ge=1, le=10)
    reason_debounce_ms: int = Field(default=1500, ge=250, le=15000)
    context_utterances: int = Field(default=8, ge=1, le=50)

    @field_validator("asr_language")
    @classmethod
    def _language(cls, value: str | None) -> str | None:
        if value is None or value == "" or value == "auto":
            return None
        language = value.strip().lower()
        if not (2 <= len(language) <= 8 and language.replace("-", "").isalnum()):
            raise ValueError("language must be a short code such as de or en")
        return language


class EnsembleEvalRequest(BaseModel):
    """Candidate pool to replay through the offline ROVER simulation."""

    models: list[str] = Field(min_length=1, max_length=32)
    primary: str | None = None

    @field_validator("models")
    @classmethod
    def _models(cls, value: list[str]) -> list[str]:
        cleaned: list[str] = []
        for item in value:
            model = item.strip()
            if not re.fullmatch(_MODEL_PATTERN, model):
                raise ValueError(f"invalid model id: {item}")
            if model not in cleaned:
                cleaned.append(model)
        return cleaned

    @field_validator("primary")
    @classmethod
    def _primary(cls, value: str | None) -> str | None:
        if value is None or not value.strip():
            return None
        primary = value.strip()
        if not re.fullmatch(_MODEL_PATTERN, primary):
            raise ValueError(f"invalid model id: {value}")
        return primary


class EvalRequest(BaseModel):
    """Models to score on the committed accuracy fixtures."""

    models: list[str] = Field(
        default_factory=lambda: ["base", "small"], min_length=1, max_length=32
    )
    vad_threshold: float | None = Field(default=None, gt=0, le=1)
    silence_ms: int | None = Field(default=None, ge=50, le=5000)
    max_utterance_ms: int | None = Field(default=None, ge=1000, le=60_000)

    @field_validator("models")
    @classmethod
    def _models(cls, value: list[str]) -> list[str]:
        cleaned: list[str] = []
        for item in value:
            model = item.strip()
            if not re.fullmatch(_MODEL_PATTERN, model):
                raise ValueError(f"invalid model id: {item}")
            if model not in cleaned:
                cleaned.append(model)
        return cleaned


class ModelPullRequest(BaseModel):
    """Ollama model tag to download."""

    model: str = Field(min_length=1, max_length=64, pattern=_MODEL_PATTERN)


class ChatMessage(BaseModel):
    role: Literal["system", "user", "assistant"] = "user"
    content: str = Field(default="", max_length=8000)
    images: list[str] = Field(default_factory=list, max_length=4)


class ModelChatRequest(BaseModel):
    """One preview conversation against a local Ollama model."""

    model: str = Field(min_length=1, max_length=64, pattern=_MODEL_PATTERN)
    messages: list[ChatMessage] = Field(min_length=1, max_length=40)
    num_ctx: int = Field(default=4096, ge=512, le=131072)
    think: Literal["off", "low", "medium", "high"] = "off"


class SpeakPreviewRequest(BaseModel):
    """Text to synthesize with one local voice for a preview."""

    text: str = Field(min_length=1, max_length=600)
    voice: str | None = None
    language: str | None = None


class ResourceRequest(BaseModel):
    """Stack passed to the resource calculator."""

    asr_engine: Literal[
        "auto", "faster-whisper", "sherpa-onnx", "apple-speech", "vosk", "cohere-transcribe", "mock"
    ] = "auto"
    asr_model: str = Field(default="base", pattern=_MODEL_PATTERN)
    llm_engine: Literal["auto", "ollama", "mock"] = "auto"
    llm_model: str = Field(default="llama3.2:3b", pattern=_MODEL_PATTERN)
    reasoning_enabled: bool = True
    num_ctx: int = Field(default=4096, ge=512, le=131072)
    tts_engine: Literal["auto", "say", "piper", "espeak", "mock"] = "auto"
    sessions: int = Field(default=1, ge=1, le=64)
    recording_hours: float = Field(default=0.0, ge=0, le=720)


class SpeakRequest(BaseModel):
    text: str | None = None
    reasoning_id: str | None = None
    voice: str | None = None
    language: str | None = None


class HealthResponse(BaseModel):
    status: str
    version: str
    engines: dict
