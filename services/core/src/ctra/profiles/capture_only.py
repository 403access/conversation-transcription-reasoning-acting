from ctra.profiles.base import Profile

PROFILE = Profile(
    id="capture-only",
    name="Capture Only",
    name_de="Nur Aufzeichnung",
    tagline="Transcripts and exports only — reasoning is disabled.",
    tagline_de="Nur Transkripte und Exporte — Reasoning ist deaktiviert.",
    description=(
        "A privacy-first transcription pipeline: audio is segmented and "
        "transcribed locally, but no reasoning model is invoked and no actions "
        "are proposed. Sessions can still be exported as Markdown."
    ),
    description_de=(
        "Eine datenschutzorientierte Transkriptions-Pipeline: Audio wird lokal "
        "segmentiert und transkribiert, aber kein Reasoning-Modell aufgerufen "
        "und keine Aktion vorgeschlagen. Sitzungen lassen sich weiterhin als "
        "Markdown exportieren."
    ),
    pipeline="capture",
    asr_engine="auto",
    asr_model="base",
    asr_language=None,
    llm_engine="auto",
    llm_model="llama3.2:3b",
    reasoning_enabled=False,
    auto_reason=False,
    reason_every=1,
    reason_debounce_ms=1500,
    context_utterances=8,
    tags=("transcript", "privacy", "no-llm"),
    requirements=("faster-whisper",),
)
