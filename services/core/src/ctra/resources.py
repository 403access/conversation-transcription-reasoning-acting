"""Detect local hardware and estimate what a profile actually needs.

The estimates are deliberately conservative planning numbers, not benchmarks.
They let the dashboard answer two questions before a session starts:

* how much RAM, disk and CPU will this stack ask for?
* can this machine serve it right now, or will it fall back / swap?

All sizes are bytes. Values for the shipped models are derived from the
measurements in ``HARDWARE_ANALYSIS.md`` (Whisper peak RSS, Q4 Llama 3.2 memory
at 4096 context) and rounded up so a plan that says "comfortable" stays
comfortable with normal browser and OS overhead.
"""

from __future__ import annotations

import ctypes
import os
import platform
import re
import shutil
import subprocess
import sys
from collections.abc import Iterable
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any

from ctra.asr.catalog import (
    APPLE_SPEECH_ENGINE,
    APPLE_SPEECH_MODEL,
    ASR_MODEL_CHOICES,
    COHERE_ENGINE,
    COHERE_MODEL,
    COHERE_MODEL_DISK_BYTES,
    COHERE_MODEL_FILES,
    SHERPA_ENGINE,
    SHERPA_MODEL,
    SHERPA_MODEL_DISK_BYTES,
    VOSK_ENGINE,
    VOSK_MODEL,
    engine_for_model,
    model_available,
)
from ctra.model_catalog import (
    LLM_SPECS,
    asr_spec_entry,
    llm_catalog_entries,
    supporting_models_payload,
)

MB = 1024**2
GB = 1024**3

# Fixed cost of the core process, SQLite, tokeniser and event plumbing. The
# browser and OS are not included: they are already resident on the machine.
RUNTIME_OVERHEAD_BYTES = 400 * MB
# Room kept free after model downloads (SQLite growth, logs, OS caches).
DISK_SAFETY_BYTES = 512 * MB
# Planning reserves for the machine-level total, not for CTRA itself.
BROWSER_RAM_BYTES = 512 * MB
OS_RESERVE_BYTES = 2 * GB
RECORDING_BYTES_PER_SECOND = 32_000

# Measured first-load and marginal RSS from the runtime assessment. Whisper
# shares mapped weights between instances while ONNX Runtime allocates its own
# arenas, so the two engines scale very differently.
ASR_RUNTIME_RAM: dict[str, tuple[int, int]] = {
    "base": (447 * MB, 137 * MB),
    "base.en": (447 * MB, 137 * MB),
    SHERPA_MODEL: (1132 * MB, 753 * MB),
    COHERE_MODEL: (2300 * MB, 1200 * MB),
}


@dataclass(frozen=True)
class Footprint:
    """Disk and memory footprint of one model."""

    disk_bytes: int
    ram_bytes: int
    cpu_cores: int = 2
    label: str = ""


WHISPER_FOOTPRINTS: dict[str, Footprint] = {
    "tiny": Footprint(disk_bytes=75 * MB, ram_bytes=450 * MB, cpu_cores=2),
    "tiny.en": Footprint(disk_bytes=75 * MB, ram_bytes=450 * MB, cpu_cores=2),
    "base": Footprint(disk_bytes=145 * MB, ram_bytes=600 * MB, cpu_cores=2),
    "base.en": Footprint(disk_bytes=145 * MB, ram_bytes=600 * MB, cpu_cores=2),
    "small": Footprint(disk_bytes=484 * MB, ram_bytes=650 * MB, cpu_cores=4),
    "small.en": Footprint(disk_bytes=484 * MB, ram_bytes=650 * MB, cpu_cores=4),
    "medium": Footprint(disk_bytes=1530 * MB, ram_bytes=2600 * MB, cpu_cores=6),
    "medium.en": Footprint(disk_bytes=1530 * MB, ram_bytes=2600 * MB, cpu_cores=6),
    "large-v3": Footprint(disk_bytes=3090 * MB, ram_bytes=5000 * MB, cpu_cores=8),
    "large-v3-turbo": Footprint(disk_bytes=1620 * MB, ram_bytes=3000 * MB, cpu_cores=6),
    "large": Footprint(disk_bytes=3090 * MB, ram_bytes=5000 * MB, cpu_cores=8),
}

ASR_LANGUAGE_CHOICES: tuple[str | None, ...] = (None, "en", "de", "fr", "es", "it", "nl", "pl")


@dataclass(frozen=True)
class LlmFootprint:
    """One Ollama checkpoint. Memory is weights only; KV cache is added on top."""

    params_b: float
    disk_bytes: int
    weights_bytes: int
    kv_bytes_per_1k: int
    cpu_cores: int = 4


def _llm(params_b: float, disk_gb: float, weights_gb: float, kv_per_1k_gb: float) -> LlmFootprint:
    return LlmFootprint(
        params_b=params_b,
        disk_bytes=int(disk_gb * GB),
        weights_bytes=int(weights_gb * GB),
        kv_bytes_per_1k=int(kv_per_1k_gb * GB),
        cpu_cores=4 if params_b <= 4 else 6 if params_b <= 8 else 8,
    )


# Footprints are derived from the rich model catalogue in ``model_catalog`` so
# the resource planner, the Models page and the API always agree on sizes.
LLM_FOOTPRINTS: dict[str, LlmFootprint] = {
    spec.id: LlmFootprint(
        params_b=spec.params_b,
        disk_bytes=int(spec.disk_gb * GB),
        weights_bytes=int(spec.weights_gb * GB),
        kv_bytes_per_1k=int(spec.kv_per_1k_gb * GB),
        cpu_cores=spec.cpu_cores,
    )
    for spec in LLM_SPECS
}

_PARAM_RE = re.compile(r"(\d+(?:\.\d+)?)\s*b(?:$|[:_-])", re.IGNORECASE)
_PAGE_RE = re.compile(r"page size of (\d+) bytes")


def _run(command: list[str], timeout: float = 1.5) -> str | None:
    try:
        result = subprocess.run(
            command,
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    if result.returncode != 0:
        return None
    return result.stdout.strip() or None


def _total_ram() -> int | None:
    if sys.platform == "darwin":
        raw = _run(["sysctl", "-n", "hw.memsize"])
        if raw and raw.isdigit():
            return int(raw)
    if sys.platform.startswith("linux"):
        try:
            for line in Path("/proc/meminfo").read_text().splitlines():
                if line.startswith("MemTotal:"):
                    return int(line.split()[1]) * 1024
        except OSError:
            pass
    if sys.platform == "win32":

        class MemoryStatus(ctypes.Structure):
            _fields_ = [
                ("dwLength", ctypes.c_ulong),
                ("dwMemoryLoad", ctypes.c_ulong),
                ("ullTotalPhys", ctypes.c_ulonglong),
                ("ullAvailPhys", ctypes.c_ulonglong),
                ("ullTotalPageFile", ctypes.c_ulonglong),
                ("ullAvailPageFile", ctypes.c_ulonglong),
                ("ullTotalVirtual", ctypes.c_ulonglong),
                ("ullAvailVirtual", ctypes.c_ulonglong),
                ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
            ]

        status = MemoryStatus()
        status.dwLength = ctypes.sizeof(MemoryStatus)
        if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(status)):  # type: ignore[attr-defined]
            return int(status.ullTotalPhys)
    return None


def _available_ram(total: int | None) -> int | None:
    if sys.platform == "darwin":
        raw = _run(["vm_stat"])
        if raw:
            page_size = 4096
            match = _PAGE_RE.search(raw)
            if match:
                page_size = int(match.group(1))
            counts: dict[str, int] = {}
            for line in raw.splitlines():
                if ":" not in line:
                    continue
                name, value = line.split(":", 1)
                number = value.strip().rstrip(".").replace(".", "")
                try:
                    counts[name.strip()] = int(number)
                except ValueError:
                    continue
            free = (
                counts.get("Pages free", 0)
                + counts.get("Pages inactive", 0)
                + counts.get("Pages speculative", 0)
                + counts.get("Pages purgeable", 0)
            )
            if free:
                return free * page_size
    if sys.platform.startswith("linux"):
        try:
            for line in Path("/proc/meminfo").read_text().splitlines():
                if line.startswith("MemAvailable:"):
                    return int(line.split()[1]) * 1024
        except OSError:
            pass
    if sys.platform == "win32" and total is not None:
        # Re-use the memory status struct once more; availability is good enough.
        return None
    return total


@lru_cache(maxsize=1)
def _cpu_name() -> str | None:
    if sys.platform == "darwin":
        raw = _run(["sysctl", "-n", "machdep.cpu.brand_string"])
        if raw:
            return raw
    if sys.platform.startswith("linux"):
        try:
            for line in Path("/proc/cpuinfo").read_text().splitlines():
                if line.lower().startswith("model name"):
                    return line.split(":", 1)[1].strip()
        except OSError:
            pass
    value = platform.processor() or platform.machine()
    return value or None


@lru_cache(maxsize=1)
def _gpu() -> tuple[str | None, str, int | None, bool]:
    """Return (name, backend, memory_bytes, unified_memory)."""
    machine = platform.machine().lower()
    if sys.platform == "darwin":
        name = _cpu_name() or "Apple GPU"
        # Apple Silicon has no separate VRAM; the Metal budget is unified RAM.
        if machine in {"arm64", "aarch64"}:
            return name, "metal", _total_ram(), True
        return "Integrated GPU", "metal", None, True

    if shutil.which("nvidia-smi"):
        raw = _run(
            [
                "nvidia-smi",
                "--query-gpu=name,memory.total",
                "--format=csv,noheader,nounits",
            ],
            timeout=2.0,
        )
        if raw:
            first = raw.splitlines()[0]
            parts = [part.strip() for part in first.split(",")]
            if parts and parts[0]:
                memory = None
                if len(parts) > 1 and parts[1].isdigit():
                    memory = int(parts[1]) * MB
                return parts[0], "cuda", memory, False
    return None, "none", None, False


@dataclass(frozen=True)
class SystemResources:
    platform: str
    machine: str
    cpu_name: str | None
    cpu_count: int
    ram_total: int | None
    ram_available: int | None
    disk_path: str
    disk_total: int | None
    disk_free: int | None
    gpu_name: str | None
    gpu_backend: str
    gpu_memory: int | None
    gpu_unified: bool

    def to_dict(self) -> dict[str, Any]:
        return {
            "platform": self.platform,
            "machine": self.machine,
            "cpu": {"name": self.cpu_name, "count": self.cpu_count},
            "memory": {"total": self.ram_total, "available": self.ram_available},
            "disk": {"path": self.disk_path, "total": self.disk_total, "free": self.disk_free},
            "gpu": {
                "name": self.gpu_name,
                "backend": self.gpu_backend,
                "memory": self.gpu_memory,
                "unified": self.gpu_unified,
            },
        }


def detect_system(data_dir: Path | str = ".") -> SystemResources:
    total = _total_ram()
    available = _available_ram(total)
    disk_total: int | None = None
    disk_free: int | None = None
    try:
        usage = shutil.disk_usage(str(data_dir))
    except OSError:
        try:
            usage = shutil.disk_usage(".")
        except OSError:
            usage = None
    if usage is not None:
        disk_total = int(usage.total)
        disk_free = int(usage.free)
    gpu_name, gpu_backend, gpu_memory, gpu_unified = _gpu()
    return SystemResources(
        platform=platform.system(),
        machine=platform.machine(),
        cpu_name=_cpu_name(),
        cpu_count=os.cpu_count() or 1,
        ram_total=total,
        ram_available=available,
        disk_path=str(data_dir),
        disk_total=disk_total,
        disk_free=disk_free,
        gpu_name=gpu_name,
        gpu_backend=gpu_backend,
        gpu_memory=gpu_memory,
        gpu_unified=gpu_unified,
    )


def whisper_footprint(model: str) -> Footprint:
    return WHISPER_FOOTPRINTS.get(model, Footprint(1 * GB, 1530 * MB, cpu_cores=4))


SHERPA_FOOTPRINT = Footprint(
    disk_bytes=SHERPA_MODEL_DISK_BYTES,
    ram_bytes=int(2.2 * GB),
    cpu_cores=4,
    label="Parakeet TDT 0.6B v3 · int8 ONNX",
)

COHERE_FOOTPRINT = Footprint(
    disk_bytes=COHERE_MODEL_DISK_BYTES,
    ram_bytes=int(2.5 * GB),
    cpu_cores=4,
    label="Cohere Transcribe 14-lang · int8 ONNX",
)

APPLE_SPEECH_FOOTPRINT = Footprint(
    disk_bytes=0,
    ram_bytes=120 * MB,
    cpu_cores=2,
    label="Apple Speech · system-managed",
)


def asr_footprint(engine: str, model: str) -> Footprint:
    if engine == COHERE_ENGINE or model == COHERE_MODEL:
        return COHERE_FOOTPRINT
    if engine == SHERPA_ENGINE or model == SHERPA_MODEL:
        return SHERPA_FOOTPRINT
    if engine == APPLE_SPEECH_ENGINE or model == APPLE_SPEECH_MODEL:
        return APPLE_SPEECH_FOOTPRINT
    if engine == VOSK_ENGINE or model == VOSK_MODEL:
        return Footprint(disk_bytes=68 * MB, ram_bytes=350 * MB, cpu_cores=2)
    return whisper_footprint(model)


def llm_footprint(model: str) -> LlmFootprint:
    known = LLM_FOOTPRINTS.get(model)
    if known is not None:
        return known
    # Unknown tag: derive a conservative Q4 plan from the parameter count.
    match = _PARAM_RE.search(model)
    params = float(match.group(1)) if match else 7.0
    return LlmFootprint(
        params_b=params,
        disk_bytes=int(params * 0.68 * GB),
        weights_bytes=int(params * 0.75 * GB),
        kv_bytes_per_1k=int(params * 0.04 * GB),
        cpu_cores=4 if params <= 4 else 6 if params <= 8 else 8,
    )


def _hf_cache_paths(model: str) -> list[Path]:
    home = Path.home()
    roots = [Path(os.getenv("HF_HOME", home / ".cache" / "huggingface")) / "hub"]
    roots.append(home / ".cache" / "huggingface" / "hub")
    names = [
        f"models--Systran--faster-whisper-{model}",
        f"models--guillaumekln--faster-whisper-{model}",
        f"models--openai--whisper-{model}",
    ]
    if model == "large-v3-turbo":
        names.append("models--mobiuslabsgmbh--faster-whisper-large-v3-turbo")
    return [root / name for root in roots for name in names]


def whisper_model_installed(model: str) -> bool:
    return any(path.exists() for path in _hf_cache_paths(model))


def asr_model_installed(engine: str, model: str, model_dir: Path | None = None) -> bool:
    if engine == SHERPA_ENGINE or model == SHERPA_MODEL:
        return model_dir is not None and model_available(model_dir)
    if engine == APPLE_SPEECH_ENGINE or model == APPLE_SPEECH_MODEL:
        return True
    if engine == VOSK_ENGINE or model == VOSK_MODEL:
        return model_dir is not None and model_dir.is_dir()
    if engine == COHERE_ENGINE or model == COHERE_MODEL:
        return (
            model_dir is not None
            and model_dir.is_dir()
            and all((model_dir / name).is_file() for name in COHERE_MODEL_FILES)
        )
    return whisper_model_installed(model)


def _installed_llm(model: str, installed: Iterable[str]) -> bool:
    names = set(installed)
    if model in names:
        return True
    # Ollama reports a bare name that it serves as ``<name>:latest``.
    return ":" not in model and f"{model}:latest" in names


def _ratio(part: int, whole: int | None) -> float | None:
    if not whole:
        return None
    return round(part / whole, 3)


def estimate_stack(
    *,
    asr_engine: str,
    asr_model: str,
    llm_engine: str,
    llm_model: str,
    reasoning_enabled: bool,
    num_ctx: int,
    tts_engine: str,
    system: SystemResources,
    installed_models: Iterable[str] = (),
    asr_installed: bool | None = None,
    asr_model_dir: Path | None = None,
    sessions: int = 1,
    recording_hours: float = 0.0,
) -> dict[str, Any]:
    """Estimate the footprint of one stack and compare it with the machine."""
    installed_models = list(installed_models)
    sessions = max(1, min(64, int(sessions)))
    recording_hours = max(0.0, float(recording_hours))
    asr_real = asr_engine != "mock"
    llm_real = reasoning_enabled and llm_engine != "mock"
    tts_real = tts_engine not in {"mock", ""}

    components: list[dict[str, Any]] = []
    ram_required = RUNTIME_OVERHEAD_BYTES
    disk_download = 0
    disk_total = 0
    cores_required = 2

    components.append(
        {
            "id": "runtime",
            "ram_bytes": RUNTIME_OVERHEAD_BYTES,
            "disk_bytes": 0,
            "installed": True,
        }
    )

    if asr_real:
        footprint = asr_footprint(asr_engine, asr_model)
        if asr_installed is None:
            asr_installed = asr_model_installed(asr_engine, asr_model, asr_model_dir)
        download = 0 if asr_installed else footprint.disk_bytes
        first_load, marginal = ASR_RUNTIME_RAM.get(
            asr_model,
            (footprint.ram_bytes, max(48 * MB, footprint.ram_bytes // 4)),
        )
        asr_ram = first_load + (sessions - 1) * marginal
        ram_required += asr_ram
        disk_total += footprint.disk_bytes
        disk_download += download
        cores_required = max(cores_required, footprint.cpu_cores)
        components.append(
            {
                "id": "asr",
                "model": asr_model,
                "ram_bytes": asr_ram,
                "first_load_bytes": first_load,
                "session_ram_bytes": marginal,
                "sessions": sessions,
                "disk_bytes": footprint.disk_bytes,
                "download_bytes": download,
                "installed": bool(asr_installed),
            }
        )

    if llm_real:
        footprint = llm_footprint(llm_model)
        kv_bytes = int(footprint.kv_bytes_per_1k * max(num_ctx, 0) / 1000)
        llm_ram = footprint.weights_bytes + kv_bytes
        installed = _installed_llm(llm_model, installed_models)
        download = 0 if installed else footprint.disk_bytes
        ram_required += llm_ram
        disk_total += footprint.disk_bytes
        disk_download += download
        cores_required = max(cores_required, footprint.cpu_cores)
        components.append(
            {
                "id": "llm",
                "model": llm_model,
                "ram_bytes": llm_ram,
                "disk_bytes": footprint.disk_bytes,
                "download_bytes": download,
                "installed": installed,
                "kv_bytes": kv_bytes,
            }
        )

    if tts_real:
        ram_required += 80 * MB
        components.append({"id": "tts", "ram_bytes": 80 * MB, "disk_bytes": 0, "installed": True})

    recording_bytes = int(RECORDING_BYTES_PER_SECOND * recording_hours * 3600 * sessions)

    warnings: list[str] = []
    ram_total = system.ram_total
    ram_available = system.ram_available or ram_total
    disk_free = system.disk_free
    machine_required = ram_required + BROWSER_RAM_BYTES + OS_RESERVE_BYTES

    ram_fits_total = ram_total is None or ram_required <= int(ram_total * 0.9)
    ram_fits_now = ram_available is None or ram_required <= ram_available
    machine_fits = ram_total is None or machine_required <= int(ram_total * 0.9)
    fits_ram = ram_fits_total and ram_fits_now
    if ram_total is not None and ram_required > int(ram_total * 0.7):
        warnings.append("ram_tight")
    if ram_available is not None and ram_required > ram_available:
        warnings.append("ram_now")
    if not machine_fits:
        warnings.append("machine_tight")

    disk_needed = int(disk_download + DISK_SAFETY_BYTES + recording_bytes)
    disk_fits = disk_free is None or disk_needed <= disk_free
    if not disk_fits:
        warnings.append("disk_low")
    elif disk_free is not None and disk_needed > disk_free * 0.5:
        warnings.append("disk_tight")

    cpu_ok = system.cpu_count >= cores_required
    if not cpu_ok:
        warnings.append("cpu_low")

    if llm_real and system.gpu_backend == "none":
        warnings.append("no_gpu")
    elif (
        llm_real
        and system.gpu_memory is not None
        and llm_footprint(llm_model).weights_bytes > system.gpu_memory
    ):
        warnings.append("gpu_offload")

    if num_ctx > 32768:
        warnings.append("context_large")

    if not fits_ram or not disk_fits:
        verdict = "insufficient"
    elif warnings:
        verdict = "tight"
    else:
        verdict = "comfortable"

    return {
        "ok": verdict != "insufficient",
        "verdict": verdict,
        "warnings": warnings,
        "sessions": sessions,
        "recording_hours": recording_hours,
        "ram": {
            "required": ram_required,
            "total": ram_total,
            "available": ram_available,
            "headroom": (ram_available - ram_required) if ram_available is not None else None,
            "ratio_total": _ratio(ram_required, ram_total),
            "ratio_available": _ratio(ram_required, ram_available),
            "browser_bytes": BROWSER_RAM_BYTES,
            "os_reserve_bytes": OS_RESERVE_BYTES,
            "machine_required": machine_required,
            "machine_headroom": (ram_total - machine_required) if ram_total is not None else None,
            "machine_ratio": _ratio(machine_required, ram_total),
            "machine_fits": machine_fits,
        },
        "disk": {
            "models_total": disk_total,
            "download_required": disk_download,
            "recording_bytes": recording_bytes,
            "recording_hours": recording_hours,
            "needed_now": disk_needed,
            "free": disk_free,
            "headroom": (disk_free - disk_needed) if disk_free is not None else None,
            "ratio": _ratio(disk_download, disk_free),
        },
        "cpu": {
            "required_cores": cores_required,
            "cores": system.cpu_count,
            "ok": cpu_ok,
        },
        "gpu": {
            "name": system.gpu_name,
            "backend": system.gpu_backend,
            "memory": system.gpu_memory,
            "unified": system.gpu_unified,
        },
        "num_ctx": num_ctx,
        "components": components,
    }


def _asr_catalog_entry(model: str) -> dict[str, Any]:
    engine = engine_for_model(model)
    footprint = asr_footprint(engine, model)
    return {
        **asr_spec_entry(model),
        "id": model,
        "engine": engine,
        "disk_bytes": footprint.disk_bytes,
        "ram_bytes": footprint.ram_bytes,
        "cpu_cores": footprint.cpu_cores,
    }


def asr_catalog_entry(model: str, *, installed: bool = False) -> dict[str, Any]:
    """Rich ASR catalogue entry, including the metadata displayed in the UI."""
    entry = _asr_catalog_entry(model)
    entry["installed"] = installed
    return entry


def catalog_payload(installed_models: Iterable[str] = ()) -> dict[str, Any]:
    """Static model footprints and metadata the calculator and UI can offer."""
    llm_models = []
    for entry in llm_catalog_entries(set(installed_models)):
        llm_models.append(
            {
                "id": entry["id"],
                "params_b": entry["params_b"],
                "disk_bytes": entry["disk_bytes"],
                "weights_bytes": entry["weights_bytes"],
                "kv_bytes_per_1k": entry["kv_bytes_per_1k"],
                "cpu_cores": entry["cpu_cores"],
                "family": entry["family"],
                "context_k": entry["context_k"],
                "license": entry["license"],
                "german": entry["german"],
                "german_note": entry["german_note"],
                "capabilities": entry["capabilities"],
                "description": entry["description"],
                "tier": entry["tier"],
                "recommended": entry["recommended"],
                "legacy": entry["legacy"],
                "installed": entry["installed"],
            }
        )
    return {
        "asr_models": [_asr_catalog_entry(model) for model in ASR_MODEL_CHOICES],
        "llm_models": llm_models,
        "supporting_models": supporting_models_payload(set(installed_models)),
        "asr_languages": list(ASR_LANGUAGE_CHOICES),
        "tts_engines": ["auto", "say", "piper", "espeak", "mock"],
    }


def profile_estimate(
    profile: Any,
    system: SystemResources,
    *,
    num_ctx: int,
    installed_models: Iterable[str] = (),
    asr_model_dir: Path | None = None,
    sessions: int = 1,
    recording_hours: float = 0.0,
) -> dict[str, Any]:
    """Convenience wrapper for a Profile-like object."""
    return estimate_stack(
        asr_engine=profile.asr_engine,
        asr_model=profile.asr_model,
        llm_engine=profile.llm_engine,
        llm_model=profile.llm_model,
        reasoning_enabled=profile.reasoning_enabled,
        num_ctx=num_ctx,
        tts_engine="auto",
        system=system,
        installed_models=installed_models,
        asr_model_dir=asr_model_dir,
        sessions=sessions,
        recording_hours=recording_hours,
    )
