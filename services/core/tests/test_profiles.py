from __future__ import annotations

from ctra.engines import EngineStatus
from ctra.profiles import get_profile, profile_availability, profile_payload


def real_engines(models: list[str] | None = None) -> EngineStatus:
    return EngineStatus(
        asr_engine="faster-whisper",
        asr_model="base",
        llm_engine="ollama",
        llm_model="llama3.2:3b",
        ollama_models=models if models is not None else ["llama3.2:3b"],
    )


def mock_engines() -> EngineStatus:
    return EngineStatus(
        asr_engine="mock",
        asr_model="mock-asr-1",
        llm_engine="mock",
        llm_model="mock-reasoner-1",
    )


def test_balanced_profile_describes_a_realtime_stack() -> None:
    profile = get_profile("balanced")
    assert profile is not None
    assert profile.pipeline == "realtime"
    assert profile.asr_model == "base"
    assert profile.llm_model == "llama3.2:3b"
    assert profile.reason_every == 1
    assert profile.reasoning_enabled is True


def test_profile_payload_is_available_with_real_engines() -> None:
    profile = get_profile("balanced")
    assert profile is not None
    payload = profile_payload(profile, real_engines())
    assert payload["available"] is True
    assert payload["missing"] == []
    assert payload["stack"]["asr_model"] == "base"


def test_profile_reports_missing_model_and_engines() -> None:
    profile = get_profile("balanced")
    assert profile is not None

    available, missing = profile_availability(profile, real_engines(models=[]))
    assert available is False
    assert any("ollama pull" in item for item in missing)

    available, missing = profile_availability(profile, mock_engines())
    assert available is False
    assert any("faster-whisper" in item for item in missing)
