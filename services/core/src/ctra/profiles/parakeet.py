from ctra.asr.catalog import SHERPA_MODEL
from ctra.profiles.base import Profile

PROFILE = Profile(
    id="parakeet",
    name="Parakeet",
    name_de="Parakeet",
    tagline="Parakeet TDT v3 on CPU, shared across sessions, with Llama 3.2.",
    tagline_de="Parakeet TDT v3 auf der CPU, sitzungsübergreifend geteilt, mit Llama 3.2.",
    description=(
        "The faster and more accurate English stack from the accuracy harness. "
        "Parakeet benefits most from the shared model pool because each ONNX "
        "instance is heavier than Whisper; keep this profile for one or two "
        "concurrent sessions on machines with at least 16 GB."
    ),
    description_de=(
        "Der schnellere und genauere englische Stack aus dem Genauigkeits-Test. "
        "Parakeet profitiert am meisten vom geteilten Modellpool, weil jede "
        "ONNX-Instanz schwerer als Whisper ist; für eine oder zwei parallele "
        "Sitzungen auf Rechnern mit mindestens 16 GB."
    ),
    pipeline="realtime",
    asr_engine="sherpa-onnx",
    asr_model=SHERPA_MODEL,
    asr_language=None,
    llm_engine="auto",
    llm_model="llama3.2:3b",
    reasoning_enabled=True,
    auto_reason=True,
    reason_every=1,
    reason_debounce_ms=1200,
    context_utterances=8,
    tags=("parakeet", "fast", "english", "cpu"),
    requirements=("sherpa-onnx", "ollama:llama3.2:3b"),
)
