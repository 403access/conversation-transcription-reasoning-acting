from ctra.profiles.base import Profile

PROFILE = Profile(
    id="quality-review",
    name="Quality Review",
    name_de="Qualitätsprüfung",
    tagline="Medium Whisper and Qwen3.5 9B, manual analysis for careful review.",
    tagline_de="Medium-Whisper und Qwen3.5 9B, manuelle Analyse für genaue Prüfung.",
    description=(
        "A heavier stack for recorded reviews and interviews: medium Whisper "
        "and the 9B Qwen3.5 reasoner (Apache 2.0, 201 languages, 256K "
        "context), invoked only when the operator asks. Thinking stays off by "
        "default; enable low effort for deep passes if latency allows."
    ),
    description_de=(
        "Ein schwererer Stack für aufgezeichnete Reviews und Interviews: "
        "Medium-Whisper und der 9B-Qwen3.5-Reasoner (Apache 2.0, 201 Sprachen, "
        "256K-Kontext), der nur auf Anfrage der Bedienung läuft. Thinking bleibt "
        "standardmäßig aus; bei Bedarf kann niedrige Stufe aktiviert werden."
    ),
    pipeline="assist",
    asr_engine="auto",
    asr_model="medium",
    asr_language=None,
    llm_engine="auto",
    llm_model="qwen3.5:9b",
    reasoning_enabled=True,
    auto_reason=False,
    reason_every=1,
    reason_debounce_ms=1500,
    context_utterances=20,
    tags=("quality", "gpu", "review", "apache"),
    requirements=("faster-whisper", "ollama:qwen3.5:9b"),
)
