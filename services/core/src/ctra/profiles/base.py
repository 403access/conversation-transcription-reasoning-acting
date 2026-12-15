from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Literal

PipelineMode = Literal["realtime", "digest", "assist", "capture"]


@dataclass(frozen=True)
class Profile:
    """A named stack + pipeline configuration for new sessions.

    Profiles describe *what* runs, not where the code runs: engine overrides are
    resolved inside the session runtime, so an offline profile can coexist with
    a process that has real engines installed.
    """

    id: str
    name: str
    name_de: str
    tagline: str
    tagline_de: str
    description: str
    description_de: str
    pipeline: PipelineMode
    asr_engine: str
    asr_model: str
    asr_language: str | None
    llm_engine: str
    llm_model: str
    reasoning_enabled: bool
    auto_reason: bool
    reason_every: int
    reason_debounce_ms: int
    context_utterances: int
    llm_think: str = "off"
    asr_ensemble: tuple[str, ...] = ()
    tags: tuple[str, ...] = ()
    requirements: tuple[str, ...] = ()
    custom: bool = False

    def to_dict(self) -> dict[str, Any]:
        """Serialise a profile to the JSON file used for custom profiles."""
        return {
            "id": self.id,
            "name": self.name,
            "name_de": self.name_de,
            "tagline": self.tagline,
            "tagline_de": self.tagline_de,
            "description": self.description,
            "description_de": self.description_de,
            "pipeline": self.pipeline,
            "asr_engine": self.asr_engine,
            "asr_model": self.asr_model,
            "asr_ensemble": list(self.asr_ensemble),
            "asr_language": self.asr_language,
            "llm_engine": self.llm_engine,
            "llm_model": self.llm_model,
            "reasoning_enabled": self.reasoning_enabled,
            "auto_reason": self.auto_reason,
            "reason_every": self.reason_every,
            "reason_debounce_ms": self.reason_debounce_ms,
            "context_utterances": self.context_utterances,
            "llm_think": self.llm_think,
            "tags": list(self.tags),
            "requirements": list(self.requirements),
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> Profile:
        """Build a custom profile from a stored mapping."""
        pipeline = data.get("pipeline", "realtime")
        if pipeline not in {"realtime", "digest", "assist", "capture"}:
            raise ValueError(f"unknown pipeline mode: {pipeline}")
        reason_every = max(1, min(10, int(data.get("reason_every", 1))))
        debounce = max(250, min(15000, int(data.get("reason_debounce_ms", 1500))))
        context = max(1, min(50, int(data.get("context_utterances", 8))))
        return cls(
            id=str(data["id"]),
            name=str(data["name"]),
            name_de=str(data.get("name_de") or data["name"]),
            tagline=str(data.get("tagline") or ""),
            tagline_de=str(data.get("tagline_de") or data.get("tagline") or ""),
            description=str(data.get("description") or ""),
            description_de=str(data.get("description_de") or data.get("description") or ""),
            pipeline=pipeline,
            asr_engine=str(data.get("asr_engine", "auto")),
            asr_model=str(data.get("asr_model", "base")),
            asr_ensemble=tuple(str(item) for item in data.get("asr_ensemble", ())),
            asr_language=data.get("asr_language"),
            llm_engine=str(data.get("llm_engine", "auto")),
            llm_model=str(data.get("llm_model", "llama3.2:3b")),
            reasoning_enabled=bool(data.get("reasoning_enabled", True)),
            auto_reason=bool(data.get("auto_reason", True)),
            reason_every=reason_every,
            reason_debounce_ms=debounce,
            context_utterances=context,
            llm_think=(
                str(data.get("llm_think", "off"))
                if str(data.get("llm_think", "off")) in {"off", "low", "medium", "high"}
                else "off"
            ),
            tags=tuple(str(tag) for tag in data.get("tags", ())),
            requirements=tuple(str(item) for item in data.get("requirements", ())),
            custom=True,
        )

    def session_fields(self) -> dict[str, Any]:
        """Fields applied to a new SessionSettings instance."""
        return {
            "profile": self.id,
            "asr_engine": self.asr_engine,
            "asr_model": self.asr_model,
            "asr_ensemble": list(self.asr_ensemble),
            "asr_language": self.asr_language,
            "llm_engine": self.llm_engine,
            "llm_model": self.llm_model,
            "reasoning_enabled": self.reasoning_enabled,
            "auto_reason": self.auto_reason,
            "reason_every": self.reason_every,
            "reason_debounce_ms": self.reason_debounce_ms,
            "context_utterances": self.context_utterances,
            "llm_think": self.llm_think,
        }
