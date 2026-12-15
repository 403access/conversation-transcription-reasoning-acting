# ruff: noqa: E501
"""Rich model catalogue metadata for the Models and Accuracy pages.

The footprint numbers in ``resources.py`` are the planning values used by the
resource calculator; this module adds the human-facing metadata (licence,
context, language notes, capabilities and research notes) around the same
download sizes.  Keeping it in one place makes the dashboard catalogue and the
API payload consistent.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Any

MB = 1024**2
GB = 1024**3


@dataclass(frozen=True)
class LlmModelSpec:
    id: str
    family: str
    params_b: float
    disk_gb: float
    weights_gb: float
    kv_per_1k_gb: float
    context_k: int
    license: str
    german: bool
    german_note: str
    capabilities: tuple[str, ...]
    description: str
    tier: str
    recommended: bool
    legacy: bool = False
    cpu_cores: int = 4


def _core(params_b: float) -> int:
    if params_b <= 4:
        return 4
    if params_b <= 9:
        return 6
    return 8


def _llm(
    model_id: str,
    family: str,
    params_b: float,
    disk_gb: float,
    weights_gb: float,
    kv_per_1k_gb: float,
    context_k: int,
    license_name: str,
    german: bool,
    german_note: str,
    capabilities: tuple[str, ...],
    description: str,
    tier: str,
    *,
    recommended: bool = True,
    legacy: bool = False,
) -> LlmModelSpec:
    return LlmModelSpec(
        id=model_id,
        family=family,
        params_b=params_b,
        disk_gb=disk_gb,
        weights_gb=weights_gb,
        kv_per_1k_gb=kv_per_1k_gb,
        context_k=context_k,
        license=license_name,
        german=german,
        german_note=german_note,
        capabilities=capabilities,
        description=description,
        tier=tier,
        recommended=recommended,
        legacy=legacy,
        cpu_cores=_core(params_b),
    )


# Ordered roughly by recommendation tier; the legacy entries remain available
# for existing profiles, custom stacks and regression comparisons.
LLM_SPECS: tuple[LlmModelSpec, ...] = (
    _llm(
        "granite4.2:3b",
        "Granite 4.2",
        3.0,
        2.2,
        2.0,
        0.10,
        128,
        "Apache 2.0",
        True,
        "Official (12 languages incl. German)",
        ("tools", "thinking", "json"),
        "Smallest serious German-first upgrade: dense 3B, native thinking/tools/JSON, Apache 2.0.",
        "live",
    ),
    _llm(
        "qwen3.5:4b",
        "Qwen3.5",
        4.0,
        3.7,
        3.2,
        0.12,
        256,
        "Apache 2.0",
        True,
        "201 languages/dialects",
        ("vision", "tools", "thinking"),
        "Best all-round live-loop candidate: 4B dense, 256K context, vision, tools and thinking.",
        "live",
    ),
    _llm(
        "gemma4:e4b",
        "Gemma 4",
        4.5,
        8.0,
        6.6,
        0.18,
        128,
        "Apache 2.0",
        True,
        "140+ trained / 35+ supported languages",
        ("vision", "audio", "tools", "thinking"),
        "Gemma 4 edge model (4.5B effective, 8B with embeddings/audio encoders); native tools and audio input.",
        "live",
    ),
    _llm(
        "ministral-3:3b",
        "Ministral 3",
        3.4,
        3.0,
        2.7,
        0.14,
        256,
        "Apache 2.0",
        True,
        "Official list incl. German",
        ("vision", "tools", "json"),
        "Edge-sized Mistral with vision, native tools/JSON, 256K context and explicit German support.",
        "live",
    ),
    _llm(
        "qwen3.5:2b",
        "Qwen3.5",
        2.0,
        2.9,
        2.4,
        0.06,
        256,
        "Apache 2.0",
        True,
        "201 languages/dialects",
        ("vision", "tools", "thinking"),
        "Best 8 GB-machine candidate: compact Qwen3.5 with 256K context, tools and thinking.",
        "edge",
    ),
    _llm(
        "granite4.2:8b",
        "Granite 4.2",
        8.0,
        5.3,
        4.8,
        0.26,
        128,
        "Apache 2.0",
        True,
        "Official (12 languages incl. German)",
        ("tools", "thinking", "json"),
        "Quality-review tier of Granite 4.2; same German/tools/JSON strengths at 8B.",
        "quality",
    ),
    _llm(
        "qwen3.5:9b",
        "Qwen3.5",
        9.0,
        7.1,
        6.5,
        0.20,
        256,
        "Apache 2.0",
        True,
        "201 languages/dialects",
        ("vision", "tools", "thinking"),
        "Quality-review tier Qwen3.5: strong multilingual coverage and vision in a 9B dense model.",
        "quality",
    ),
    _llm(
        "gemma4:12b",
        "Gemma 4",
        12.0,
        7.9,
        7.0,
        0.44,
        256,
        "Apache 2.0",
        True,
        "140+ languages",
        ("vision", "tools", "thinking"),
        "Workstation-quality Gemma 4 without audio input; use on-demand for deep review.",
        "quality",
    ),
    _llm(
        "ministral-3:8b",
        "Ministral 3",
        8.4,
        6.0,
        5.4,
        0.26,
        256,
        "Apache 2.0",
        True,
        "Official list incl. German",
        ("vision", "tools", "json"),
        "Balanced 8B Ministral with vision, tools/JSON and a 256K context window.",
        "quality",
    ),
    _llm(
        "ministral-3:14b",
        "Ministral 3",
        14.4,
        9.1,
        8.3,
        0.40,
        256,
        "Apache 2.0",
        True,
        "Official list incl. German",
        ("vision", "tools", "json"),
        "Larger Ministral for 24 GB machines; review/assist use rather than the live default.",
        "quality",
    ),
    _llm(
        "qwen3.5:0.8b",
        "Qwen3.5",
        0.8,
        1.25,
        1.0,
        0.04,
        256,
        "Apache 2.0",
        True,
        "201 languages/dialects",
        ("vision", "tools", "thinking"),
        "Ultra-light edge option for demos and constrained machines; verify action reliability.",
        "edge",
        recommended=False,
    ),
    _llm(
        "gemma4:e2b",
        "Gemma 4",
        2.3,
        5.5,
        4.6,
        0.12,
        128,
        "Apache 2.0",
        True,
        "140+ trained / 35+ supported languages",
        ("vision", "audio", "tools", "thinking"),
        "Gemma 4 edge 2B effective (5.1B with embeddings); audio input, heavier than Qwen3.5 2B.",
        "edge",
        recommended=False,
    ),
    _llm(
        "gpt-oss:20b",
        "gpt-oss",
        21.0,
        14.0,
        12.8,
        0.25,
        128,
        "Apache 2.0 + usage policy",
        False,
        "Not explicitly listed; test",
        ("tools", "thinking", "json"),
        "OpenAI open-weight MoE reasoning model (3.6B active); fits 16 GB+ and needs benchmarking.",
        "quality",
        recommended=False,
    ),
    _llm(
        "qwen3.5:27b",
        "Qwen3.5",
        27.0,
        18.5,
        17.0,
        0.55,
        256,
        "Apache 2.0",
        True,
        "201 languages/dialects",
        ("vision", "tools", "thinking"),
        "Workstation-class Qwen3.5 for 24 GB+ unified memory or a GPU.",
        "workstation",
        recommended=False,
    ),
    _llm(
        "gemma4:26b",
        "Gemma 4",
        25.2,
        17.5,
        16.0,
        0.50,
        256,
        "Apache 2.0",
        True,
        "140+ languages",
        ("vision", "tools", "thinking"),
        "Gemma 4 Mixture-of-Experts (3.8B active); all weights must stay resident.",
        "workstation",
        recommended=False,
    ),
    _llm(
        "gemma4:31b",
        "Gemma 4",
        30.7,
        19.5,
        18.0,
        0.80,
        256,
        "Apache 2.0",
        True,
        "140+ languages",
        ("vision", "tools", "thinking"),
        "Top local Gemma 4 dense quality; 24 GB+ and a strong GPU/Mac.",
        "workstation",
        recommended=False,
    ),
    _llm(
        "granite4.2:30b",
        "Granite 4.2",
        30.0,
        18.0,
        16.5,
        0.60,
        128,
        "Apache 2.0",
        True,
        "Official (12 languages incl. German)",
        ("tools", "thinking", "json"),
        "Largest Granite 4.2 dense model; server/workstation review tier.",
        "workstation",
        recommended=False,
    ),
    _llm(
        "functiongemma:270m",
        "FunctionGemma",
        0.27,
        0.301,
        0.27,
        0.02,
        32,
        "Gemma Terms",
        False,
        "English-centric; not a dialogue model",
        ("tools", "json"),
        "Tiny function-calling specialist for routing experiments only; not a conversation reasoner.",
        "specialist",
        recommended=False,
    ),
    # --- Legacy / comparison entries kept for existing profiles and evals ---
    _llm(
        "llama3.2:3b",
        "Llama 3.2",
        3.2,
        1.9,
        2.15,
        0.11,
        128,
        "Llama 3.2 Community",
        True,
        "8 supported languages incl. German",
        ("tools",),
        "Incumbent default and low-resource baseline; keep for comparison and small installs.",
        "legacy",
        recommended=False,
        legacy=True,
    ),
    _llm(
        "llama3.2:1b",
        "Llama 3.2",
        1.2,
        0.7,
        0.85,
        0.05,
        128,
        "Llama 3.2 Community",
        True,
        "8 supported languages incl. German",
        ("tools",),
        "Ultra-light legacy fallback.",
        "legacy",
        recommended=False,
        legacy=True,
    ),
    _llm(
        "gemma3:4b",
        "Gemma 3",
        4.0,
        3.3,
        3.6,
        0.15,
        128,
        "Gemma Terms of Use",
        True,
        "140+ languages",
        ("vision", "tools"),
        "Previous Gemma generation; superseded by Gemma 4 (Apache 2.0).",
        "legacy",
        recommended=False,
        legacy=True,
    ),
    _llm(
        "gemma3:12b",
        "Gemma 3",
        12.2,
        8.1,
        8.5,
        0.44,
        128,
        "Gemma Terms of Use",
        True,
        "140+ languages",
        ("vision", "tools"),
        "Previous Gemma quality profile; compare against Gemma 4 12B.",
        "legacy",
        recommended=False,
        legacy=True,
    ),
    _llm(
        "qwen2.5:7b",
        "Qwen2.5",
        7.6,
        4.7,
        4.9,
        0.26,
        32,
        "Apache 2.0",
        True,
        "29+ languages",
        ("tools", "json"),
        "Reliable older permissive model; superseded by Qwen3.5 and Granite 4.2.",
        "legacy",
        recommended=False,
        legacy=True,
    ),
    _llm(
        "phi4-mini",
        "Phi-4",
        3.8,
        2.5,
        2.6,
        0.14,
        128,
        "MIT",
        False,
        "Not intended for multilingual use",
        ("tools",),
        "MIT English-focused model; not a German candidate.",
        "legacy",
        recommended=False,
        legacy=True,
    ),
    _llm(
        "mistral:7b",
        "Mistral",
        7.2,
        4.4,
        4.6,
        0.25,
        32,
        "Apache 2.0",
        True,
        "European languages incl. German",
        ("tools",),
        "Legacy Mistral 7B v0.3; replaced by Ministral 3.",
        "legacy",
        recommended=False,
        legacy=True,
    ),
    _llm(
        "gemma4:e4b-it-qat",
        "Gemma 4",
        7.5,
        6.1,
        5.4,
        0.18,
        128,
        "Apache 2.0",
        True,
        "140+ trained / 35+ supported languages",
        ("vision", "audio", "tools", "thinking"),
        "Quantization-aware Gemma 4 E4B build; compare explicitly with the plain gemma4:e4b tag.",
        "live",
        recommended=False,
        legacy=True,
    ),
)

LLM_SPEC_BY_ID = {spec.id: spec for spec in LLM_SPECS}


def llm_catalog_entry(spec: LlmModelSpec, *, installed: bool = False) -> dict[str, Any]:
    entry = asdict(spec)
    entry["capabilities"] = list(spec.capabilities)
    entry["disk_bytes"] = int(spec.disk_gb * GB)
    entry["weights_bytes"] = int(spec.weights_gb * GB)
    entry["kv_bytes_per_1k"] = int(spec.kv_per_1k_gb * GB)
    entry["installed"] = installed
    return entry


def llm_catalog_entries(installed: set[str] | None = None) -> list[dict[str, Any]]:
    installed = installed or set()
    result: list[dict[str, Any]] = []
    for spec in LLM_SPECS:
        is_installed = spec.id in installed or (
            ":" not in spec.id and f"{spec.id}:latest" in installed
        )
        result.append(llm_catalog_entry(spec, installed=is_installed))
    return result


# --- ASR metadata ---------------------------------------------------------


@dataclass(frozen=True)
class AsrModelSpec:
    id: str
    engine: str
    label: str
    license: str
    languages: str
    multilingual: bool
    description: str
    tags: tuple[str, ...] = ()


_COMMON_WHISPER = (
    "fast on CPU for small sizes; fixed 30 s encoder window makes short clips pay a constant cost"
)

ASR_SPECS: tuple[AsrModelSpec, ...] = (
    AsrModelSpec(
        id="tiny",
        engine="faster-whisper",
        label="Whisper tiny",
        license="MIT",
        languages="99 languages",
        multilingual=True,
        description=f"39M parameters; fastest Whisper size, lowest accuracy. {_COMMON_WHISPER}.",
        tags=("fast", "cpu"),
    ),
    AsrModelSpec(
        id="base",
        engine="faster-whisper",
        label="Whisper base",
        license="MIT",
        languages="99 languages",
        multilingual=True,
        description=f"74M parameters; default live model, strong English and weak German. {_COMMON_WHISPER}.",
        tags=("default", "cpu"),
    ),
    AsrModelSpec(
        id="small",
        engine="faster-whisper",
        label="Whisper small",
        license="MIT",
        languages="99 languages",
        multilingual=True,
        description=f"244M parameters; better German than base but slower on CPU. {_COMMON_WHISPER}.",
        tags=("balanced",),
    ),
    AsrModelSpec(
        id="medium",
        engine="faster-whisper",
        label="Whisper medium",
        license="MIT",
        languages="99 languages",
        multilingual=True,
        description=f"769M parameters; quality-review size, slow for realtime on CPU. {_COMMON_WHISPER}.",
        tags=("quality",),
    ),
    AsrModelSpec(
        id="large-v3",
        engine="faster-whisper",
        label="Whisper large-v3",
        license="Apache 2.0",
        languages="99 languages",
        multilingual=True,
        description=f"1.55B parameters; best Whisper accuracy, GPU or review only. {_COMMON_WHISPER}.",
        tags=("quality", "gpu"),
    ),
    AsrModelSpec(
        id="large-v3-turbo",
        engine="faster-whisper",
        label="Whisper large-v3-turbo",
        license="Apache 2.0",
        languages="99 languages",
        multilingual=True,
        description="809M parameters; accurate German review model, too slow for the live CPU loop. "
        "Fixed 30 s window.",
        tags=("quality",),
    ),
    AsrModelSpec(
        id="tiny.en",
        engine="faster-whisper",
        label="Whisper tiny.en",
        license="MIT",
        languages="English only",
        multilingual=False,
        description="English-only ultra-fast checkpoint; demos and constrained machines.",
        tags=("english", "fast"),
    ),
    AsrModelSpec(
        id="base.en",
        engine="faster-whisper",
        label="Whisper base.en",
        license="MIT",
        languages="English only",
        multilingual=False,
        description="English-only live checkpoint; not suitable for German.",
        tags=("english",),
    ),
    AsrModelSpec(
        id="parakeet-tdt-0.6b-v3",
        engine="sherpa-onnx",
        label="Parakeet TDT 0.6B v3",
        license="CC-BY-4.0",
        languages="25 European languages incl. German",
        multilingual=True,
        description="600M int8 ONNX transducer; reads real audio length, CPU-fast, punctuation and casing.",
        tags=("recommended", "cpu", "sherpa"),
    ),
    AsrModelSpec(
        id="cohere-transcribe-14-lang",
        engine="cohere-transcribe",
        label="Cohere Transcribe 14-lang",
        license="Apache-2.0",
        languages="14 languages incl. German",
        multilingual=True,
        description="Cohere Transcribe 14-language int8 ONNX model via sherpa-onnx; strong German candidate, optional 1.6 GB local download.",
        tags=("german", "cpu", "sherpa", "cohere"),
    ),
    AsrModelSpec(
        id="apple-speech",
        engine="apple-speech",
        label="Apple Speech",
        license="System-managed (macOS)",
        languages="Locale-driven (10 languages)",
        multilingual=True,
        description="macOS 27+ SpeechAnalyzer helper; no model download, locale requires a fixed language.",
        tags=("native", "macos", "fast"),
    ),
)

ASR_SPEC_BY_ID = {spec.id: spec for spec in ASR_SPECS}


def asr_spec_entry(model: str, *, installed: bool = False) -> dict[str, Any]:
    spec = ASR_SPEC_BY_ID.get(model)
    if spec is None:
        return {
            "id": model,
            "engine": "faster-whisper",
            "label": model,
            "license": "MIT",
            "languages": "99 languages",
            "multilingual": not model.endswith(".en"),
            "description": "",
            "tags": [],
            "installed": installed,
        }
    entry = asdict(spec)
    entry["tags"] = list(spec.tags)
    entry["installed"] = installed
    return entry


# --- Supporting models (informational + pullable embeddings) ---------------


@dataclass(frozen=True)
class SupportingModelSpec:
    id: str
    category: str
    name: str
    provider: str
    license: str
    german: bool
    german_note: str
    description: str
    recommended: bool = False
    tag: str | None = None
    size: str = ""
    context: str = ""


SUPPORTING_MODELS: tuple[SupportingModelSpec, ...] = (
    # Embeddings: pullable through Ollama's /api/pull where a tag is present.
    SupportingModelSpec(
        id="qwen3-embedding:0.6b",
        category="embedding",
        name="Qwen3-Embedding-0.6B",
        provider="Qwen",
        license="Apache 2.0",
        german=True,
        german_note="100+ languages; German MIRACL 54.21",
        description="Recommended local embedding default: 1024 dims, 32K context, CPU-capable and tiny.",
        recommended=True,
        tag="qwen3-embedding:0.6b",
        size="639 MB",
        context="32K",
    ),
    SupportingModelSpec(
        id="qwen3-embedding:4b",
        category="embedding",
        name="Qwen3-Embedding-4B",
        provider="Qwen",
        license="Apache 2.0",
        german=True,
        german_note="Best German retrieval in survey (MIRACL 62.98)",
        description="Quality embedding tier for GPU profiles; 2560 dims, 32K context, MRL truncation.",
        tag="qwen3-embedding:4b",
        size="2.5 GB",
        context="32K",
    ),
    SupportingModelSpec(
        id="embeddinggemma:300m",
        category="embedding",
        name="EmbeddingGemma 300M",
        provider="Google",
        license="Gemma Terms",
        german=True,
        german_note="100+ languages; German MIRACL 56.60",
        description="Small on-device embedding model; only 2K context, so short utterances are best.",
        tag="embeddinggemma:300m",
        size="622 MB",
        context="2K",
    ),
    SupportingModelSpec(
        id="bge-m3",
        category="embedding",
        name="BGE-M3",
        provider="BAAI",
        license="MIT",
        german=True,
        german_note="Multilingual; German MIRACL 57.59",
        description="Dense, sparse and multi-vector outputs from one model; good hybrid-search option.",
        tag="bge-m3",
        size="~1.1 GB",
        context="8K",
    ),
    SupportingModelSpec(
        id="embeddinggemma-2",
        category="embedding",
        name="EmbeddingGemma 2",
        provider="Google",
        license="Apache 2.0",
        german=False,
        german_note="German not individually listed; test",
        description="Multimodal text/image/audio embeddings in one 768-d space; 8K context; Hugging Face/ONNX.",
        size="740M total (~0.5 GB text-only)",
        context="8K",
    ),
    SupportingModelSpec(
        id="qwen3-reranker-0.6b",
        category="reranker",
        name="Qwen3-Reranker-0.6B",
        provider="Qwen",
        license="Apache 2.0",
        german=True,
        german_note="100+ languages",
        description="Small reranker for a second retrieval stage; add only if retrieval evals need it.",
        recommended=True,
        size="0.6B",
        context="32K",
    ),
    SupportingModelSpec(
        id="bge-reranker-v2-m3",
        category="reranker",
        name="BGE-reranker-v2-m3",
        provider="BAAI",
        license="Check model card",
        german=True,
        german_note="Multilingual",
        description="Standard multilingual reranker baseline.",
        size="0.6B",
        context="8K",
    ),
    SupportingModelSpec(
        id="silero-vad",
        category="vad",
        name="Silero VAD",
        provider="Silero",
        license="MIT",
        german=False,
        german_note="Language-agnostic",
        description="Low-risk optional pre-segmenter: ~2 MB ONNX, under 1 ms per 30 ms CPU chunk. Keep energy VAD for tests.",
        recommended=True,
        size="~2 MB ONNX",
    ),
    SupportingModelSpec(
        id="pyannote-community-1",
        category="diarization",
        name="pyannote Community-1",
        provider="pyannote",
        license="MIT code / CC-BY-4.0 weights",
        german=False,
        german_note="Language-agnostic",
        description="Best open diarization accuracy baseline; optional post-session pass with GPU/PyTorch.",
        size="pyannote.audio 4",
    ),
    SupportingModelSpec(
        id="sherpa-diarization",
        category="diarization",
        name="sherpa-onnx diarization",
        provider="k2-fsa",
        license="Apache 2.0 runtime (check models)",
        german=False,
        german_note="Language-agnostic",
        description="CPU/ONNX segmentation + embedding clustering; lighter fit than PyTorch.",
        size="ONNX models",
    ),
    SupportingModelSpec(
        id="sortformer-v2",
        category="diarization",
        name="NVIDIA Sortformer v2",
        provider="NVIDIA",
        license="NVIDIA Open Model License",
        german=False,
        german_note="Mostly English training",
        description="Streaming end-to-end diarization; capped at four speakers and GPU/NeMo centric.",
        size="NeMo / GPU",
    ),
    SupportingModelSpec(
        id="piper",
        category="tts",
        name="Piper",
        provider="Open Home Foundation",
        license="GPL-3.0 engine; per-voice licences",
        german=True,
        german_note="53 languages incl. German",
        description="First neural TTS candidate: CPU, ~390 ms first audio, separate-process GPL boundary.",
        recommended=True,
        size="21–137 MB per voice",
    ),
    SupportingModelSpec(
        id="pocket-tts",
        category="tts",
        name="Pocket TTS",
        provider="Kyutai",
        license="CC BY-4.0",
        german=True,
        german_note="7 languages incl. German (Python path)",
        description="100M CPU TTS with optional local voice cloning; ONNX export is English-only.",
        recommended=True,
        size="100M",
    ),
    SupportingModelSpec(
        id="qwen3-tts-0.6b",
        category="tts",
        name="Qwen3-TTS 0.6B",
        provider="Qwen",
        license="Apache 2.0",
        german=True,
        german_note="10 languages incl. German",
        description="Modern GPU/Apple-Silicon TTS with streaming and cloning; optional profile only.",
        size="0.6B / 1.7B",
    ),
    SupportingModelSpec(
        id="qwen3-asr-0.6b",
        category="stt",
        name="Qwen3-ASR 0.6B",
        provider="Qwen",
        license="Apache 2.0",
        german=True,
        german_note="30 languages incl. German + 22 dialects",
        description="Next CPU STT benchmark candidate via sherpa-onnx int8; hotword lists supported.",
        size="0.6B",
    ),
    SupportingModelSpec(
        id="cohere-transcribe-2b",
        category="stt",
        name="Cohere Transcribe 2B",
        provider="Cohere Labs",
        license="Apache 2.0",
        german=True,
        german_note="German 3.10% WER on Open ASR",
        description="Offline multilingual model; requires explicit language, no timestamps/speaker labels.",
        size="2B",
    ),
    SupportingModelSpec(
        id="granite-speech-5.0",
        category="stt",
        name="Granite Speech 5.0 2B / 470M",
        provider="IBM",
        license="Apache 2.0",
        german=True,
        german_note="English, French, German, Spanish, Portuguese, Japanese",
        description="Keyword biasing up to 2,000 terms; 470M CTC variant; check runtime story.",
        size="2.3B / 470M",
    ),
    SupportingModelSpec(
        id="moonshine-v2",
        category="stt",
        name="Moonshine v2 Streaming",
        provider="Moonshine AI",
        license="MIT (streaming models)",
        german=True,
        german_note="German added Aug 2026",
        description="Native CPU/ONNX streaming model family; evaluate when partial transcripts land.",
        size="34M / 123M / 245M",
    ),
)

CATEGORY_TITLES = {
    "embedding": "Embeddings",
    "reranker": "Rerankers",
    "vad": "Voice activity detection",
    "diarization": "Diarization",
    "tts": "Voice output candidates",
    "stt": "STT candidates to benchmark",
}


def supporting_models_payload(installed: set[str] | None = None) -> list[dict[str, Any]]:
    installed = installed or set()
    entries: list[dict[str, Any]] = []
    for spec in SUPPORTING_MODELS:
        entry = asdict(spec)
        entry["category_title"] = CATEGORY_TITLES.get(spec.category, spec.category)
        entry["installable"] = bool(spec.tag)
        entry["installed"] = bool(spec.tag and spec.tag in installed)
        entries.append(entry)
    return entries


__all__ = [
    "ASR_SPEC_BY_ID",
    "ASR_SPECS",
    "LLM_SPECS",
    "LLM_SPEC_BY_ID",
    "SUPPORTING_MODELS",
    "AsrModelSpec",
    "LlmModelSpec",
    "SupportingModelSpec",
    "asr_spec_entry",
    "llm_catalog_entries",
    "llm_catalog_entry",
    "supporting_models_payload",
]
