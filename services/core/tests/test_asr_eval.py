from __future__ import annotations

import json
import wave
from pathlib import Path

import numpy as np
import pytest

from ctra.asr_eval import (
    FIXTURES_DIR,
    FixtureError,
    check_budgets,
    clean_caption_text,
    format_table,
    load_manifest,
    normalise_pcm,
    parse_vtt,
    read_wav_pcm,
    reference_from_cues,
    summarise,
    write_wav,
)

VTT = """WEBVTT
Kind: captions
Language: en

00:00:01.000 --> 00:00:03.500
-<i>Well</i>, hello there.

00:00:03.600 --> 00:00:06.000
[MUSIC]

00:00:06.100 --> 00:00:08.200
NARRATOR: The end.

00:00:08.300 --> 00:00:09.000
Go to video settings to choose subtitle language
"""


def write_manifest(tmp_path: Path, entries: list[dict]) -> Path:
    manifest = tmp_path / "manifest.json"
    manifest.write_text(json.dumps({"version": 1, "fixtures": entries}), encoding="utf-8")
    return manifest


def test_clean_caption_text_drops_markup_cues_and_labels() -> None:
    assert clean_caption_text("-<i>Well</i>, hello there.") == "Well, hello there."
    assert clean_caption_text("[MUSIC]") == ""
    assert clean_caption_text("(laughs) Nice one.") == "Nice one."
    assert clean_caption_text("NARRATOR: The end.") == "The end."
    assert clean_caption_text("Go to video settings to choose subtitle language") == ""


def test_parse_vtt_returns_timed_cues(tmp_path: Path) -> None:
    path = tmp_path / "sample.en.vtt"
    path.write_text(VTT, encoding="utf-8")
    cues = parse_vtt(path)

    assert [cue.text for cue in cues] == ["Well, hello there.", "The end."]
    assert cues[0].start == pytest.approx(1.0)
    assert cues[0].end == pytest.approx(3.5)


def test_reference_from_cues_keeps_boundary_cues(tmp_path: Path) -> None:
    path = tmp_path / "inline.en.vtt"
    path.write_text(VTT, encoding="utf-8")
    cues = parse_vtt(path)

    # Floating point start times must not drop the first cue at the window edge.
    assert reference_from_cues(cues, 1.0, 8.2) == "Well, hello there. The end."
    assert reference_from_cues(cues, 1.05, 8.2) == "Well, hello there. The end."


def test_normalise_pcm_lifts_quiet_film_audio() -> None:
    rate = 16_000
    t = np.arange(rate, dtype=np.float32) / rate
    quiet = (0.012 * np.sin(2 * np.pi * 220 * t) * 32767).astype(np.int16)

    lifted = np.frombuffer(normalise_pcm(quiet.tobytes()), dtype=np.int16)
    lifted = lifted.astype(np.float32) / 32768
    assert float(np.abs(lifted).max()) <= 0.9
    assert float(np.abs(lifted).max()) > float(np.abs(quiet).max()) / 32768 * 3


def test_read_wav_rejects_non_canonical_format(tmp_path: Path) -> None:
    path = tmp_path / "stereo.wav"
    with wave.open(str(path), "wb") as handle:
        handle.setnchannels(2)
        handle.setsampwidth(2)
        handle.setframerate(44_100)
        handle.writeframes(b"\x00\x00" * 200)

    with pytest.raises(FixtureError, match="16000 Hz mono"):
        read_wav_pcm(path)


def test_load_manifest_resolves_paths_and_reference(tmp_path: Path) -> None:
    audio = tmp_path / "clip.wav"
    write_wav(audio, b"\x00\x00" * 1600)
    (tmp_path / "clip.txt").write_text("hello fixture\n", encoding="utf-8")
    manifest = write_manifest(
        tmp_path,
        [
            {
                "id": "clip",
                "profile": "clean",
                "language": "en",
                "audio": "clip.wav",
                "reference": "clip.txt",
            }
        ],
    )

    fixtures = load_manifest(manifest)
    assert len(fixtures) == 1
    assert fixtures[0].audio == audio
    assert fixtures[0].reference == "hello fixture"


def test_load_manifest_rejects_unknown_profile(tmp_path: Path) -> None:
    manifest = write_manifest(
        tmp_path,
        [{"id": "clip", "profile": "studio", "audio": "clip.wav", "reference": "clip.txt"}],
    )
    with pytest.raises(FixtureError, match="profile 'studio'"):
        load_manifest(manifest)


def test_load_manifest_reports_missing_reference(tmp_path: Path) -> None:
    manifest = write_manifest(tmp_path, [{"id": "clip", "profile": "clean", "audio": "clip.wav"}])
    fixture = load_manifest(manifest)[0]
    with pytest.raises(FixtureError, match="missing reference transcript"):
        _ = fixture.reference


def test_committed_fixtures_are_canonical_pcm() -> None:
    fixtures = load_manifest()
    assert {fixture.profile for fixture in fixtures} == {"clean", "accented", "noisy"}
    for fixture in fixtures:
        pcm = read_wav_pcm(fixture.audio)
        seconds = len(pcm) / (16_000 * 2)
        assert seconds == pytest.approx(fixture.duration_s, abs=0.2)
        assert fixture.reference
        licence = (fixture.source or {}).get("license", "")
        assert licence.startswith("public domain") or licence.startswith("CC BY")


def test_summarise_weights_wer_by_reference_words() -> None:
    rows = [
        {
            "model": "small",
            "engine": "faster-whisper",
            "wer": 0.1,
            "reference_words": 100,
            "p95_ms": 100.0,
            "realtime_factor": 2.0,
            "error": None,
        },
        {
            "model": "small",
            "engine": "faster-whisper",
            "wer": 0.4,
            "reference_words": 100,
            "p95_ms": 300.0,
            "realtime_factor": 1.0,
            "error": None,
        },
    ]
    summary = summarise(rows, ["small"])

    assert summary[0]["wer"] == pytest.approx(0.25)
    assert summary[0]["p95_ms"] == 300.0
    assert summary[0]["mean_realtime_factor"] == pytest.approx(1.5)


def test_summarise_pools_utterance_latencies() -> None:
    def row(p95: float, latencies: list[float]) -> dict[str, object]:
        return {
            "model": "small",
            "engine": "faster-whisper",
            "wer": 0.1,
            "reference_words": 100,
            "p95_ms": p95,
            "latencies_ms": latencies,
            "realtime_factor": 2.0,
            "error": None,
        }

    summary = summarise(
        [
            row(9000.0, [100.0] * 19 + [9000.0]),
            row(200.0, [200.0] * 20),
        ],
        ["small"],
    )

    # The single slow utterance is the 40th of 41 values, so it stays out of p95.
    assert summary[0]["p95_ms"] == pytest.approx(200.0)


def test_format_table_and_budgets() -> None:
    summary = [
        {
            "model": "small",
            "engine": "faster-whisper",
            "wer": 0.31,
            "p95_ms": 2500.0,
            "mean_realtime_factor": 2.1,
            "failures": 0,
        },
    ]
    table = format_table(summary)
    assert "small" in table and "31.0%" in table

    assert check_budgets(summary, max_wer=0.5, max_p95_ms=5000) == []
    problems = check_budgets(summary, max_wer=0.2, max_p95_ms=1000)
    assert len(problems) == 2


def test_fixture_dir_exists() -> None:
    assert (FIXTURES_DIR / "manifest.json").is_file()
