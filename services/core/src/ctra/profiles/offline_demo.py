from ctra.profiles.base import Profile

PROFILE = Profile(
    id="offline-demo",
    name="Offline Demo",
    name_de="Offline-Demo",
    tagline="Deterministic mocks, zero downloads — demos and CI.",
    tagline_de="Deterministische Mocks, keine Downloads — Demos und CI.",
    description=(
        "Forces the mock transcriber and mock reasoner for this session. The "
        "segmentation, event stream, persistence and action executor are real; "
        "only the model output is a stable placeholder. Nothing is downloaded."
    ),
    description_de=(
        "Erzwingt für diese Sitzung den Mock-Transcriber und Mock-Reasoner. "
        "Segmentierung, Event-Stream, Speicherung und Action-Executor sind "
        "echt; nur die Modellausgabe ist ein stabiler Platzhalter. Es wird "
        "nichts heruntergeladen."
    ),
    pipeline="realtime",
    asr_engine="mock",
    asr_model="mock-asr-1",
    asr_language=None,
    llm_engine="mock",
    llm_model="mock-reasoner-1",
    reasoning_enabled=True,
    auto_reason=True,
    reason_every=1,
    reason_debounce_ms=300,
    context_utterances=8,
    tags=("offline", "ci", "demo"),
    requirements=(),
)
