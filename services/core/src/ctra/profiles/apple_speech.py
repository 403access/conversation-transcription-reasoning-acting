from ctra.profiles.base import Profile

PROFILE = Profile(
    id="apple-speech",
    name="Apple Speech",
    name_de="Apple Speech",
    tagline="Native macOS SpeechAnalyzer, pinned to English.",
    tagline_de="Nativer macOS SpeechAnalyzer, auf Englisch festgelegt.",
    description=(
        "Runs the macOS 27+ SpeechAnalyzer helper outside the Python process: "
        "the fastest and most accurate English option on Apple Silicon, with "
        "no local model to manage. Apple's transcriber needs a locale, so this "
        "profile pins English; switch the session language to German if needed."
    ),
    description_de=(
        "Nutzt den macOS-27+-SpeechAnalyzer-Helper außerhalb des Python-Prozesses: "
        "die schnellste und genaueste englische Option auf Apple Silicon, ohne "
        "lokales Modell. Apples Transcriber benötigt eine Sprache, daher ist "
        "dieses Profil auf Englisch festgelegt; für Deutsch die Sitzungssprache "
        "ändern."
    ),
    pipeline="realtime",
    asr_engine="apple-speech",
    asr_model="apple-speech",
    asr_language="en",
    llm_engine="auto",
    llm_model="llama3.2:3b",
    reasoning_enabled=True,
    auto_reason=True,
    reason_every=1,
    reason_debounce_ms=1000,
    context_utterances=8,
    tags=("native", "macos", "fast", "english"),
    requirements=("apple-speech",),
)
