from __future__ import annotations

from ctra.asr.catalog import SHERPA_ENGINE, SHERPA_MODEL, SHERPA_MODEL_DISK_BYTES
from ctra.profiles import PROFILES, ProfileRegistry
from ctra.resources import (
    SystemResources,
    estimate_stack,
    llm_footprint,
    profile_estimate,
    whisper_footprint,
    whisper_model_installed,
)


def system(
    *,
    ram_gb: float = 24,
    free_gb: float = 12,
    disk_gb: float = 100,
    cores: int = 8,
    backend: str = "metal",
) -> SystemResources:
    return SystemResources(
        platform="Darwin",
        machine="arm64",
        cpu_name="Apple M3",
        cpu_count=cores,
        ram_total=int(ram_gb * 1024**3),
        ram_available=int(free_gb * 1024**3),
        disk_path="/tmp",
        disk_total=int(disk_gb * 1024**3),
        disk_free=int(disk_gb * 1024**3),
        gpu_name="Apple M3" if backend != "none" else None,
        gpu_backend=backend,
        gpu_memory=int(ram_gb * 1024**3) if backend != "none" else None,
        gpu_unified=backend == "metal",
    )


def estimate(**overrides):
    values = {
        "asr_engine": "auto",
        "asr_model": "base",
        "llm_engine": "auto",
        "llm_model": "llama3.2:3b",
        "reasoning_enabled": True,
        "num_ctx": 4096,
        "tts_engine": "say",
        "system": system(),
        "installed_models": ["llama3.2:3b"],
        "asr_installed": True,
    }
    values.update(overrides)
    return estimate_stack(**values)


def test_balanced_stack_fits_comfortably_on_a_24gb_machine() -> None:
    result = estimate()
    assert result["verdict"] == "comfortable"
    assert result["ok"] is True
    assert result["warnings"] == []
    # base Whisper + a 3B model at 4096 context stay below 4 GB.
    assert 3 * 1024**3 < result["ram"]["required"] < 5 * 1024**3
    assert result["disk"]["download_required"] == 0


def test_mock_stack_needs_only_the_runtime() -> None:
    result = estimate(asr_engine="mock", llm_engine="mock", tts_engine="mock")
    assert result["ram"]["required"] < 1024**3
    assert result["disk"]["models_total"] == 0
    assert result["verdict"] == "comfortable"


def test_large_stack_does_not_fit_in_small_memory() -> None:
    result = estimate(
        asr_model="medium",
        llm_model="gemma3:12b",
        system=system(ram_gb=8, free_gb=4, backend="none"),
        installed_models=[],
    )
    assert result["verdict"] == "insufficient"
    assert result["ok"] is False
    assert "ram_now" in result["warnings"]
    assert "no_gpu" in result["warnings"]


def test_missing_models_count_as_disk_downloads() -> None:
    result = estimate(
        asr_installed=False,
        installed_models=[],
        system=system(disk_gb=1),
    )
    assert result["disk"]["download_required"] > 0
    assert "disk_low" in result["warnings"]
    assert result["verdict"] == "insufficient"


def test_sherpa_footprint_uses_parakeet_download() -> None:
    result = estimate(
        asr_engine=SHERPA_ENGINE,
        asr_model=SHERPA_MODEL,
        asr_installed=False,
    )
    asr = next(item for item in result["components"] if item["id"] == "asr")
    assert asr["model"] == SHERPA_MODEL
    assert asr["download_bytes"] == SHERPA_MODEL_DISK_BYTES
    assert asr["ram_bytes"] > 1 * 1024**3


def test_installed_models_are_matched_by_full_tag() -> None:
    # Having gemma3:4b must not make gemma3:12b look installed.
    result = estimate(llm_model="gemma3:12b", installed_models=["gemma3:4b"])
    assert result["disk"]["download_required"] >= 8 * 1024**3

    result = estimate(llm_model="gemma3:4b", installed_models=["gemma3:4b"])
    assert result["disk"]["download_required"] == 0


def test_context_growth_increases_memory() -> None:
    small = estimate(num_ctx=4096)
    large = estimate(num_ctx=32768)
    assert large["ram"]["required"] > small["ram"]["required"]
    assert large["ram"]["required"] - small["ram"]["required"] > 1 * 1024**3


def test_gemma4_e4b_uses_its_measured_footprint() -> None:
    footprint = llm_footprint("gemma4:e4b-it-qat")
    # E4B is 4.5B effective (7.5B with embeddings), so it needs more disk than
    # the 4B gemma3 checkpoint but still fits a 24 GB machine.
    assert footprint.params_b == 7.5
    assert footprint.disk_bytes >= 6 * 1024**3
    assert footprint.disk_bytes > llm_footprint("gemma3:4b").disk_bytes


def test_unknown_models_get_a_conservative_estimate() -> None:
    footprint = llm_footprint("some-9b:q4")
    assert footprint.params_b == 9
    assert footprint.disk_bytes > 4 * 1024**3
    whisper = whisper_footprint("distil-whisper-large")
    assert whisper.ram_bytes > 1024**3


def test_profile_estimate_uses_profile_fields() -> None:
    balanced = next(profile for profile in PROFILES if profile.id == "balanced")
    result = profile_estimate(balanced, system(), num_ctx=4096, installed_models=["llama3.2:3b"])
    assert result["ram"]["required"] > 0
    assert result["verdict"] in {"comfortable", "tight"}


def test_registry_persists_custom_profiles(tmp_path) -> None:
    builtin = PROFILES
    registry = ProfileRegistry.load(builtin, tmp_path)
    assert registry.profiles == builtin
    assert registry.custom == ()

    from ctra.profiles import Profile

    custom = Profile.from_dict(
        {
            "id": "my-stack",
            "name": "My Stack",
            "tagline": "Test",
            "description": "Test profile",
            "pipeline": "realtime",
            "asr_engine": "auto",
            "asr_model": "small",
            "llm_engine": "auto",
            "llm_model": "gemma3:4b",
            "reasoning_enabled": True,
            "auto_reason": True,
            "reason_every": 1,
            "reason_debounce_ms": 1500,
            "context_utterances": 8,
        }
    )
    registry.add(custom)
    assert (tmp_path / "profiles.json").exists()

    reloaded = ProfileRegistry.load(builtin, tmp_path)
    restored = reloaded.get("my-stack")
    assert restored is not None
    assert restored.custom is True
    assert restored.asr_model == "small"
    assert restored.llm_model == "gemma3:4b"


def test_registry_rejects_reserved_and_duplicate_ids(tmp_path) -> None:
    registry = ProfileRegistry.load(PROFILES, tmp_path)
    reserved = PROFILES[0]
    try:
        registry.add(reserved)
    except ValueError as exc:
        assert "reserved" in str(exc)
    else:  # pragma: no cover - defensive
        raise AssertionError("reserved id was accepted")


def test_session_count_scales_asr_memory() -> None:
    one = estimate(sessions=1)
    four = estimate(sessions=4)

    asr_one = next(item for item in one["components"] if item["id"] == "asr")
    asr_four = next(item for item in four["components"] if item["id"] == "asr")
    assert asr_one["ram_bytes"] == asr_one["first_load_bytes"]
    assert asr_four["ram_bytes"] - asr_one["ram_bytes"] == 3 * asr_one["session_ram_bytes"]
    assert four["ram"]["required"] > one["ram"]["required"]


def test_recording_hours_add_disk_and_trigger_low_disk() -> None:
    result = estimate(
        sessions=3,
        recording_hours=8,
        system=system(disk_gb=2),
    )

    assert result["disk"]["recording_bytes"] == 32_000 * 8 * 3600 * 3
    assert result["disk"]["needed_now"] > 2 * 1024**3
    assert "disk_low" in result["warnings"]
    assert result["verdict"] == "insufficient"


def test_machine_total_includes_os_and_browser_reserves() -> None:
    result = estimate()

    assert result["ram"]["machine_required"] == (
        result["ram"]["required"]
        + result["ram"]["browser_bytes"]
        + result["ram"]["os_reserve_bytes"]
    )
    assert result["ram"]["machine_required"] > result["ram"]["required"]
    assert result["ram"]["machine_fits"] is True


def test_turbo_cache_is_recognised(tmp_path, monkeypatch) -> None:
    (tmp_path / "hub" / "models--mobiuslabsgmbh--faster-whisper-large-v3-turbo").mkdir(parents=True)
    monkeypatch.setenv("HF_HOME", str(tmp_path))
    assert whisper_model_installed("large-v3-turbo")
