from ctra.profiles.base import Profile

PROFILE = Profile(
    id="digest",
    name="Long Meeting Digest",
    name_de="Langzeit-Digest",
    tagline="Analyse every fourth utterance with a wider context window.",
    tagline_de="Analyse jeder vierten Äußerung mit größerem Kontextfenster.",
    description=(
        "Built for long sessions: transcripts stay live, but the model only "
        "speaks up every fourth utterance with sixteen lines of context, "
        "trading immediacy for fewer interruptions and lower CPU load."
    ),
    description_de=(
        "Für lange Sitzungen gedacht: Das Transkript bleibt live, aber das "
        "Modell meldet sich nur bei jeder vierten Äußerung mit sechzehn Zeilen "
        "Kontext — weniger Unterbrechungen und geringere CPU-Last."
    ),
    pipeline="digest",
    asr_engine="auto",
    asr_model="base",
    asr_language=None,
    llm_engine="auto",
    llm_model="llama3.2:3b",
    reasoning_enabled=True,
    auto_reason=True,
    reason_every=4,
    reason_debounce_ms=2500,
    context_utterances=16,
    tags=("long", "meetings", "digest"),
    requirements=("faster-whisper", "ollama:llama3.2:3b"),
)
