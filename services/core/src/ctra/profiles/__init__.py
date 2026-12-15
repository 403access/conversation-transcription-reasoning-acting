"""Pipeline profiles: named AI stacks and reasoning cadences.

Add a profile by creating a module in this package that exports ``PROFILE`` and
registering it in ``PROFILES`` below. Keep ids stable: they are persisted on
sessions and used by the dashboard and API.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from ctra.profiles.apple_speech import PROFILE as APPLE_SPEECH
from ctra.profiles.balanced import PROFILE as BALANCED
from ctra.profiles.base import PipelineMode, Profile
from ctra.profiles.capture_only import PROFILE as CAPTURE_ONLY
from ctra.profiles.digest import PROFILE as DIGEST
from ctra.profiles.gemma_local import PROFILE as GEMMA_LOCAL
from ctra.profiles.gemma_quality import PROFILE as GEMMA_QUALITY
from ctra.profiles.german_office import PROFILE as GERMAN_OFFICE
from ctra.profiles.german_realtime import PROFILE as GERMAN_REALTIME
from ctra.profiles.granite_german import PROFILE as GRANITE_GERMAN
from ctra.profiles.low_latency import PROFILE as LOW_LATENCY
from ctra.profiles.offline_demo import PROFILE as OFFLINE_DEMO
from ctra.profiles.parakeet import PROFILE as PARAKEET
from ctra.profiles.quality_review import PROFILE as QUALITY_REVIEW
from ctra.profiles.qwen_local import PROFILE as QWEN_LOCAL
from ctra.profiles.registry import ProfileRegistry

if TYPE_CHECKING:
    from ctra.engines import EngineStatus

__all__ = [
    "DEFAULT_PROFILE_ID",
    "PROFILES",
    "PipelineMode",
    "Profile",
    "ProfileRegistry",
    "get_profile",
    "profile_availability",
    "profile_payload",
]

PROFILES: tuple[Profile, ...] = (
    BALANCED,
    APPLE_SPEECH,
    LOW_LATENCY,
    GERMAN_OFFICE,
    GERMAN_REALTIME,
    PARAKEET,
    GEMMA_LOCAL,
    QUALITY_REVIEW,
    GEMMA_QUALITY,
    QWEN_LOCAL,
    GRANITE_GERMAN,
    DIGEST,
    CAPTURE_ONLY,
    OFFLINE_DEMO,
)

DEFAULT_PROFILE_ID = "balanced"

_BY_ID = {profile.id: profile for profile in PROFILES}


def get_profile(profile_id: str | None) -> Profile | None:
    if not profile_id:
        return None
    return _BY_ID.get(profile_id)


def profile_availability(profile: Profile, engines: EngineStatus) -> tuple[bool, list[str]]:
    """Return whether the profile's engines/models are usable right now."""
    missing: list[str] = []

    if profile.asr_engine == "mock":
        pass
    elif profile.asr_engine == "auto":
        if engines.asr_engine == "mock":
            missing.append("faster-whisper is not available in this process")
    elif profile.asr_engine not in engines.asr_available:
        missing.append(f"{profile.asr_engine} is not available in this process")

    if profile.reasoning_enabled and profile.llm_engine != "mock":
        if engines.llm_engine != "ollama":
            missing.append("Ollama is not reachable")
        elif profile.llm_model not in engines.ollama_models:
            missing.append(f"run `ollama pull {profile.llm_model}`")

    return (not missing, missing)


def profile_payload(
    profile: Profile,
    engines: EngineStatus,
    resources: dict[str, Any] | None = None,
) -> dict[str, Any]:
    available, missing = profile_availability(profile, engines)
    payload = {
        "id": profile.id,
        "name": profile.name,
        "name_de": profile.name_de,
        "tagline": profile.tagline,
        "tagline_de": profile.tagline_de,
        "description": profile.description,
        "description_de": profile.description_de,
        "pipeline": profile.pipeline,
        "tags": list(profile.tags),
        "requirements": list(profile.requirements),
        "stack": {
            "asr_engine": profile.asr_engine,
            "asr_model": profile.asr_model,
            "asr_ensemble": list(profile.asr_ensemble),
            "asr_language": profile.asr_language,
            "llm_engine": profile.llm_engine,
            "llm_model": profile.llm_model,
            "llm_think": profile.llm_think,
        },
        "pipeline_config": {
            "reasoning_enabled": profile.reasoning_enabled,
            "auto_reason": profile.auto_reason,
            "reason_every": profile.reason_every,
            "reason_debounce_ms": profile.reason_debounce_ms,
            "context_utterances": profile.context_utterances,
            "llm_think": profile.llm_think,
        },
        "available": available,
        "missing": missing,
        "custom": profile.custom,
    }
    if resources is not None:
        payload["resources"] = resources
    return payload
