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
    tags: tuple[str, ...] = ()
    requirements: tuple[str, ...] = ()

    def session_fields(self) -> dict[str, Any]:
        """Fields applied to a new SessionSettings instance."""
        return {
            "profile": self.id,
            "asr_engine": self.asr_engine,
            "asr_model": self.asr_model,
            "asr_language": self.asr_language,
            "llm_engine": self.llm_engine,
            "llm_model": self.llm_model,
            "reasoning_enabled": self.reasoning_enabled,
            "auto_reason": self.auto_reason,
            "reason_every": self.reason_every,
            "reason_debounce_ms": self.reason_debounce_ms,
            "context_utterances": self.context_utterances,
        }
