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


def test_all_profiles_are_registered_and_localized() -> None:
    from ctra.profiles import PROFILES

    ids = [profile.id for profile in PROFILES]
    assert ids == [
        "balanced",
        "apple-speech",
        "low-latency",
        "german-office",
        "german-realtime",
        "parakeet",
        "gemma-local",
        "quality-review",
        "gemma-quality",
        "qwen-local",
        "granite-german",
        "digest",
        "capture-only",
        "offline-demo",
    ]
    assert len(set(ids)) == len(ids)
    for profile in PROFILES:
        assert profile.name and profile.name_de
        assert profile.tagline and profile.tagline_de
        assert profile.description and profile.description_de


def test_german_office_pins_language_and_small_model() -> None:
    profile = get_profile("german-office")
    assert profile is not None
    assert profile.asr_language == "de"
    assert profile.asr_model == "small"


def test_gemma_profiles_use_gemma4_models() -> None:
    local = get_profile("gemma-local")
    quality = get_profile("gemma-quality")
    assert local is not None
    assert quality is not None
    assert local.llm_model == "gemma4:e4b"
    assert local.pipeline == "realtime"
    assert local.auto_reason is True
    assert quality.llm_model == "gemma4:12b"
    assert quality.pipeline == "assist"
    assert quality.auto_reason is False
    assert "ollama:gemma4:e4b" in local.requirements
    assert "ollama:gemma4:12b" in quality.requirements


def test_new_modern_profiles_use_verified_models() -> None:
    qwen = get_profile("qwen-local")
    granite = get_profile("granite-german")
    low_latency = get_profile("low-latency")
    quality = get_profile("quality-review")
    assert qwen is not None and qwen.llm_model == "qwen3.5:4b"
    assert granite is not None
    assert granite.llm_model == "granite4.2:3b"
    assert granite.asr_language == "de"
    assert low_latency is not None and low_latency.llm_model == "qwen3.5:2b"
    assert quality is not None and quality.llm_model == "qwen3.5:9b"
    for profile in (qwen, granite, low_latency, quality):
        assert profile.llm_think == "off"


def test_profile_session_fields_include_thinking_level() -> None:
    profile = get_profile("qwen-local")
    assert profile is not None
    fields = profile.session_fields()
    assert fields["llm_think"] == "off"


def test_offline_demo_needs_no_engines() -> None:
    profile = get_profile("offline-demo")
    assert profile is not None
    available, missing = profile_availability(profile, mock_engines())
    assert available is True
    assert missing == []
    assert profile.asr_engine == "mock"
    assert profile.llm_engine == "mock"


def test_capture_only_does_not_require_an_llm() -> None:
    profile = get_profile("capture-only")
    assert profile is not None
    engines = EngineStatus(
        asr_engine="faster-whisper",
        asr_model="base",
        llm_engine="mock",
        llm_model="mock-reasoner-1",
        ollama_models=[],
    )
    available, missing = profile_availability(profile, engines)
    assert available is True
    assert missing == []
    assert profile.reasoning_enabled is False


def test_digest_reasons_every_fourth_utterance() -> None:
    profile = get_profile("digest")
    assert profile is not None
    assert profile.pipeline == "digest"
    assert profile.auto_reason is True
    assert profile.reason_every == 4


def test_german_realtime_profile_uses_apple_primary_ensemble() -> None:
    profile = get_profile("german-realtime")
    assert profile is not None
    assert profile.asr_engine == "apple-speech"
    assert profile.asr_language == "de"
    assert profile.asr_ensemble == (
        "cohere-transcribe-14-lang",
        "large-v3-turbo",
        "parakeet-tdt-0.6b-v3",
        "medium",
    )
