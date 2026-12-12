from ctra.profiles.base import Profile

PROFILE = Profile(
    id="gemma-local",
    name="Gemma Local",
    name_de="Gemma Lokal",
    tagline="Base Whisper and Gemma 3 4B, multilingual reasoning in realtime.",
    tagline_de="Base-Whisper und Gemma 3 4B, mehrsprachiges Reasoning in Echtzeit.",
    description=(
        "Swaps Llama 3.2 for Gemma 3 4B: the same light footprint with broader "
        "language coverage and strong German. Reasoning runs after every "
        "finished utterance."
    ),
    description_de=(
        "Tauscht Llama 3.2 gegen Gemma 3 4B: gleicher leichter Fußabdruck, "
        "breitere Sprachabdeckung und starkes Deutsch. Die Analyse läuft nach "
        "jeder abgeschlossenen Äußerung."
    ),
    pipeline="realtime",
    asr_engine="auto",
    asr_model="base",
    asr_language=None,
    llm_engine="auto",
    llm_model="gemma3:4b",
    reasoning_enabled=True,
    auto_reason=True,
    reason_every=1,
    reason_debounce_ms=1000,
    context_utterances=8,
    tags=("gemma", "multilingual", "local"),
    requirements=("faster-whisper", "ollama:gemma3:4b"),
)
