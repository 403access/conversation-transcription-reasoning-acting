from ctra.profiles.base import Profile

PROFILE = Profile(
    id="german-realtime",
    name="German Realtime Ensemble",
    name_de="Deutsch Echtzeit-Ensemble",
    tagline="Apple Speech primary with parallel German voters for sub-5% WER.",
    tagline_de="Apple Speech als Primärmodell mit parallelen deutschen Votern für unter 5 % WER.",
    description=(
        "Apple Speech (de-DE) runs as the fast primary model while Cohere "
        "Transcribe, large-v3-turbo, Parakeet and medium vote in parallel and "
        "weighted ROVER fuses their transcripts. The German slice measured "
        "4.94% WER with all members faster than real time by RTF; the max "
        "per-utterance p95 is dominated by turbo/medium (~4 s) and live "
        "parallel wall-clock/memory have not yet been benchmarked."
    ),
    description_de=(
        "Apple Speech (de-DE) ist das schnelle Primärmodell; Cohere "
        "Transcribe, large-v3-turbo, Parakeet und medium voten parallel und "
        "gewichtetes ROVER fusioniert die Transkripte. Auf der deutschen "
        "Teilmenge wurden 4,94 % WER gemessen; alle Kandidaten sind laut RTF "
        "schneller als Echtzeit, die p95 pro Äußerung wird von turbo/medium "
        "(~4 s) bestimmt, und Live-Parallel-Latenz/Speicher sind noch nicht "
        "vermessen."
    ),
    pipeline="realtime",
    asr_engine="apple-speech",
    asr_model="apple-speech",
    asr_ensemble=(
        "cohere-transcribe-14-lang",
        "large-v3-turbo",
        "parakeet-tdt-0.6b-v3",
        "medium",
    ),
    asr_language="de",
    llm_engine="auto",
    llm_model="granite4.2:3b",
    reasoning_enabled=True,
    auto_reason=True,
    reason_every=1,
    reason_debounce_ms=1300,
    context_utterances=10,
    tags=("german", "ensemble", "apple", "cohere", "realtime"),
    requirements=(
        "apple-speech",
        "cohere-transcribe",
        "faster-whisper",
        "sherpa-onnx",
        "ollama:granite4.2:3b",
    ),
)
