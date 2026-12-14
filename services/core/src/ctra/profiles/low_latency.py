from ctra.profiles.base import Profile

PROFILE = Profile(
    id="low-latency",
    name="Low Latency",
    name_de="Niedrige Latenz",
    tagline="Tiny Whisper and compact Qwen3.5 2B, fastest turnaround.",
    tagline_de="Tiny-Whisper und kompaktes Qwen3.5 2B, schnellste Antwort.",
    description=(
        "Prioritises time-to-transcript and low memory for demos and quick "
        "back-and-forth: tiny Whisper with compact Qwen3.5 2B (256K context, "
        "Apache 2.0). Lower ASR accuracy than the balanced stack, especially "
        "for German."
    ),
    description_de=(
        "Optimiert die Zeit bis zum Transkript und den Speicherbedarf für "
        "Demos und schnelle Wechselreden: Tiny-Whisper mit kompaktem Qwen3.5 2B "
        "(256K-Kontext, Apache 2.0). Geringere ASR-Genauigkeit als der "
        "ausgewogene Stack, besonders auf Deutsch."
    ),
    pipeline="realtime",
    asr_engine="auto",
    asr_model="tiny",
    asr_language=None,
    llm_engine="auto",
    llm_model="qwen3.5:2b",
    reasoning_enabled=True,
    auto_reason=True,
    reason_every=1,
    reason_debounce_ms=600,
    context_utterances=5,
    tags=("fast", "cpu", "demo", "apache"),
    requirements=("faster-whisper", "ollama:qwen3.5:2b"),
)
