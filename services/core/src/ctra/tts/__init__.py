"""Local text-to-speech engines.

The pipeline never sends speech text to a hosted service. Engines are local OS
voices (`say` on macOS, `espeak-ng` elsewhere) with a deterministic mock used by
tests, CI and installations without a voice binary.
"""

from ctra.tts.base import Speech, SpeechSynthesizer, Voice, wav_duration_ms

__all__ = ["Speech", "SpeechSynthesizer", "Voice", "wav_duration_ms"]
