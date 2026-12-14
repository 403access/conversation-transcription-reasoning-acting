from ctra.profiles.base import Profile

PROFILE = Profile(
    id="granite-german",
    name="Granite German",
    name_de="Granite Deutsch",
    tagline="German office stack with Granite 4.2 3B, Apache 2.0 and native tools.",
    tagline_de="Deutsches Büro mit Granite 4.2 3B, Apache 2.0 und nativen Tools.",
    description=(
        "German is pinned explicitly and Granite 4.2 3B handles reasoning: "
        "IBM lists German among its 12 supported languages, and the model "
        "offers tools, structured JSON and a thinking switch. Thinking stays "
        "off in the live loop and the smaller 3B download keeps 16 GB machines "
        "comfortable."
    ),
    description_de=(
        "Deutsch ist fest eingestellt und Granite 4.2 3B übernimmt das "
        "Reasoning: IBM listet Deutsch unter den 12 unterstützten Sprachen, "
        "das Modell bietet Tools, strukturiertes JSON und einen Thinking-Schalter. "
        "Im Live-Betrieb bleibt Thinking aus; der kleine 3B-Download hält "
        "16-GB-Rechner komfortabel."
    ),
    pipeline="realtime",
    asr_engine="auto",
    asr_model="small",
    asr_language="de",
    llm_engine="auto",
    llm_model="granite4.2:3b",
    reasoning_enabled=True,
    auto_reason=True,
    reason_every=1,
    reason_debounce_ms=1300,
    context_utterances=10,
    tags=("german", "office", "meetings", "apache"),
    requirements=("faster-whisper", "ollama:granite4.2:3b"),
)
