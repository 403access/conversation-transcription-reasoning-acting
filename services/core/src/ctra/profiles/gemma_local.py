from ctra.profiles.base import Profile

PROFILE = Profile(
    id="gemma-local",
    name="Gemma Local",
    name_de="Gemma Lokal",
    tagline="Base Whisper and Gemma 4 E4B, Apache-2.0 multilingual reasoning.",
    tagline_de="Base-Whisper und Gemma 4 E4B, mehrsprachiges Reasoning unter Apache 2.0.",
    description=(
        "Uses the Gemma 4 edge model (4.5B effective, 8B with embeddings): "
        "Apache 2.0 licence, 140+ trained languages, native tools/thinking and "
        "optional audio input. Reasoning runs after every finished utterance."
    ),
    description_de=(
        "Nutzt das Gemma-4-Edge-Modell (4,5B effektiv, 8B mit Embeddings): "
        "Apache-2.0-Lizenz, über 140 trainierte Sprachen, native Tools/Thinking "
        "und optionale Audioeingabe. Die Analyse läuft nach jeder Äußerung."
    ),
    pipeline="realtime",
    asr_engine="auto",
    asr_model="base",
    asr_language=None,
    llm_engine="auto",
    llm_model="gemma4:e4b",
    reasoning_enabled=True,
    auto_reason=True,
    reason_every=1,
    reason_debounce_ms=1000,
    context_utterances=8,
    tags=("gemma", "multilingual", "local"),
    requirements=("faster-whisper", "ollama:gemma4:e4b"),
)
