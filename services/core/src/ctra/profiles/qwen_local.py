from ctra.profiles.base import Profile

PROFILE = Profile(
    id="qwen-local",
    name="Qwen Local",
    name_de="Qwen Lokal",
    tagline="Base Whisper and Qwen3.5 4B, Apache-2.0 live reasoning.",
    tagline_de="Base-Whisper und Qwen3.5 4B, Live-Reasoning unter Apache 2.0.",
    description=(
        "Modern live-loop candidate: Qwen3.5 4B with 256K context, 201 "
        "languages/dialects, tools and thinking controls (disabled for the "
        "live path). Fits a 16 GB machine at 4096 context."
    ),
    description_de=(
        "Moderner Live-Kandidat: Qwen3.5 4B mit 256K-Kontext, 201 Sprachen "
        "und Dialekten, Tools und Thinking-Steuerung (im Live-Pfad aus). Passt "
        "auf einen 16-GB-Rechner bei 4096 Kontext."
    ),
    pipeline="realtime",
    asr_engine="auto",
    asr_model="base",
    asr_language=None,
    llm_engine="auto",
    llm_model="qwen3.5:4b",
    reasoning_enabled=True,
    auto_reason=True,
    reason_every=1,
    reason_debounce_ms=1200,
    context_utterances=8,
    tags=("qwen", "multilingual", "local", "apache"),
    requirements=("faster-whisper", "ollama:qwen3.5:4b"),
)
