from ctra.profiles.base import Profile

PROFILE = Profile(
    id="low-latency",
    name="Low Latency",
    name_de="Niedrige Latenz",
    tagline="Tiny Whisper, five-utterance context, fastest turnaround.",
    tagline_de="Tiny-Whisper, fünf Äußerungen Kontext, schnellste Antwort.",
    description=(
        "Prioritises time-to-transcript for demos and quick back-and-forth. "
        "Lower accuracy than the balanced stack, especially for German."
    ),
    description_de=(
        "Optimiert die Zeit bis zum Transkript für Demos und schnelle "
        "Wechselreden. Geringere Genauigkeit als der ausgewogene Stack, "
        "besonders auf Deutsch."
    ),
    pipeline="realtime",
    asr_engine="auto",
    asr_model="tiny",
    asr_language=None,
    llm_engine="auto",
    llm_model="llama3.2:3b",
    reasoning_enabled=True,
    auto_reason=True,
    reason_every=1,
    reason_debounce_ms=600,
    context_utterances=5,
    tags=("fast", "cpu", "demo"),
    requirements=("faster-whisper", "ollama:llama3.2:3b"),
)
