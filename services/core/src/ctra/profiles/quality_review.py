from ctra.profiles.base import Profile

PROFILE = Profile(
    id="quality-review",
    name="Quality Review",
    name_de="Qualitätsprüfung",
    tagline="Medium Whisper and Qwen 2.5 7B, manual analysis for careful review.",
    tagline_de="Medium-Whisper und Qwen 2.5 7B, manuelle Analyse für genaue Prüfung.",
    description=(
        "A heavier stack for recorded reviews and interviews: the largest "
        "practical local ASR model and a 7B reasoner, invoked only when the "
        "operator asks. Nothing is summarised automatically."
    ),
    description_de=(
        "Ein schwererer Stack für aufgezeichnete Reviews und Interviews: das "
        "größte praktikable lokale ASR-Modell und ein 7B-Reasoner, der nur auf "
        "Anfrage der Bedienung läuft. Nichts wird automatisch zusammengefasst."
    ),
    pipeline="assist",
    asr_engine="auto",
    asr_model="medium",
    asr_language=None,
    llm_engine="auto",
    llm_model="qwen2.5:7b",
    reasoning_enabled=True,
    auto_reason=False,
    reason_every=1,
    reason_debounce_ms=1500,
    context_utterances=20,
    tags=("quality", "gpu", "review"),
    requirements=("faster-whisper", "ollama:qwen2.5:7b"),
)
