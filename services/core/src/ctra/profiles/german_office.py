from ctra.profiles.base import Profile

PROFILE = Profile(
    id="german-office",
    name="German Office",
    name_de="Deutsches Büro",
    tagline="Small multilingual Whisper with German pinned, tuned for meetings.",
    tagline_de="Kleines mehrsprachiges Whisper mit Deutsch, für Besprechungen.",
    description=(
        "German is pinned explicitly, the context covers ten utterances and "
        "reasoning waits a little longer so colleagues can finish a thought."
    ),
    description_de=(
        "Deutsch ist fest eingestellt, der Kontext umfasst zehn Äußerungen und "
        "die Analyse wartet etwas länger, damit Gedanken zu Ende gesprochen "
        "werden können."
    ),
    pipeline="realtime",
    asr_engine="auto",
    asr_model="small",
    asr_language="de",
    llm_engine="auto",
    llm_model="llama3.2:3b",
    reasoning_enabled=True,
    auto_reason=True,
    reason_every=1,
    reason_debounce_ms=1300,
    context_utterances=10,
    tags=("german", "office", "meetings"),
    requirements=("faster-whisper", "ollama:llama3.2:3b"),
)
