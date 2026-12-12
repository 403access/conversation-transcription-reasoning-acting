from ctra.profiles.base import Profile

PROFILE = Profile(
    id="balanced",
    name="Balanced",
    name_de="Ausgewogen",
    tagline="Base Whisper and Llama 3.2, reasoning after every utterance.",
    tagline_de="Base-Whisper und Llama 3.2, Analyse nach jeder Äußerung.",
    description=(
        "The default local loop: usable German and English accuracy, modest CPU "
        "load, and immediate reasoning for each finished utterance."
    ),
    description_de=(
        "Die lokale Standardschleife: brauchbare deutsche und englische "
        "Genauigkeit, moderate CPU-Last und sofortige Analyse jeder Äußerung."
    ),
    pipeline="realtime",
    asr_engine="auto",
    asr_model="base",
    asr_language=None,
    llm_engine="auto",
    llm_model="llama3.2:3b",
    reasoning_enabled=True,
    auto_reason=True,
    reason_every=1,
    reason_debounce_ms=1200,
    context_utterances=8,
    tags=("default", "balanced", "local"),
    requirements=("faster-whisper", "ollama:llama3.2:3b"),
)
