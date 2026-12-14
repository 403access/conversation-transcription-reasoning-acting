from ctra.profiles.base import Profile

PROFILE = Profile(
    id="gemma-quality",
    name="Gemma Quality",
    name_de="Gemma Qualität",
    tagline="Medium Whisper and Gemma 4 12B, on-demand analysis for deep review.",
    tagline_de="Medium-Whisper und Gemma 4 12B, Analyse auf Anfrage für genaue Prüfung.",
    description=(
        "The Gemma counterpart to quality-review: medium Whisper plus the "
        "Gemma 4 12B reasoner (Apache 2.0) for recordings and interviews. "
        "Analysis only runs when the operator asks, and nothing is summarised "
        "automatically."
    ),
    description_de=(
        "Das Gemma-Gegenstück zu quality-review: Medium-Whisper plus der "
        "Gemma-4-12B-Reasoner (Apache 2.0) für Aufzeichnungen und Interviews. "
        "Die Analyse läuft nur auf Anfrage der Bedienung, nichts wird "
        "automatisch zusammengefasst."
    ),
    pipeline="assist",
    asr_engine="auto",
    asr_model="medium",
    asr_language=None,
    llm_engine="auto",
    llm_model="gemma4:12b",
    reasoning_enabled=True,
    auto_reason=False,
    reason_every=1,
    reason_debounce_ms=1500,
    context_utterances=20,
    tags=("gemma", "quality", "gpu"),
    requirements=("faster-whisper", "ollama:gemma4:12b"),
)
