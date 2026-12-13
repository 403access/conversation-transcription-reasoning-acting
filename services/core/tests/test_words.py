from __future__ import annotations

from ctra.asr.base import WordTiming
from ctra.words import split_words, word_timings


def assert_valid(words: list[dict[str, int | str]], start: int, end: int) -> None:
    assert words
    assert all(isinstance(word["text"], str) and word["text"] for word in words)
    previous_end = start
    for word in words:
        word_start = int(word["start_ms"])
        word_end = int(word["end_ms"])
        assert previous_end <= word_start <= word_end <= end
        previous_end = word_end
    assert int(words[-1]["end_ms"]) == end


def test_estimates_words_across_the_utterance_span() -> None:
    text = "Remember the latency budget."
    words = word_timings(text, (), 1_000, 3_400)

    assert [word["text"] for word in words] == split_words(text)
    assert int(words[0]["start_ms"]) == 1_000
    assert int(words[-1]["end_ms"]) == 3_400
    assert_valid(words, 1_000, 3_400)


def test_uses_engine_word_timings_when_aligned() -> None:
    words = word_timings(
        "Hello world",
        (
            WordTiming(text=" Hello", start_ms=120, end_ms=380),
            WordTiming(text=" world", start_ms=410, end_ms=900),
        ),
        2_000,
        3_000,
    )

    assert words == [
        {"text": "Hello", "start_ms": 2_120, "end_ms": 2_380},
        {"text": "world", "start_ms": 2_410, "end_ms": 2_900},
    ]


def test_alignment_ignores_punctuation_in_engine_tokens() -> None:
    words = word_timings(
        "Hello world.",
        (
            WordTiming(text=" Hello", start_ms=0, end_ms=100),
            WordTiming(text=" world", start_ms=110, end_ms=240),
            WordTiming(text=".", start_ms=240, end_ms=250),
        ),
        0,
        500,
    )

    assert [word["text"] for word in words] == ["Hello", "world."]
    assert words[1] == {"text": "world.", "start_ms": 110, "end_ms": 240}


def test_misaligned_engine_timings_fall_back_safely() -> None:
    words = word_timings(
        "one two three",
        (WordTiming(text="something else", start_ms=0, end_ms=100),),
        500,
        1_500,
    )

    assert [word["text"] for word in words] == ["one", "two", "three"]
    assert_valid(words, 500, 1_500)


def test_engine_timings_are_clamped_and_kept_monotonic() -> None:
    words = word_timings(
        "one two",
        (
            WordTiming(text="one", start_ms=-50, end_ms=1_500),
            WordTiming(text="two", start_ms=100, end_ms=2_000),
        ),
        1_000,
        1_800,
    )

    assert words == [
        {"text": "one", "start_ms": 1_000, "end_ms": 1_800},
        {"text": "two", "start_ms": 1_800, "end_ms": 1_800},
    ]


def test_empty_and_punctuation_only_text() -> None:
    assert word_timings("", (), 0, 1_000) == []
    assert word_timings("   ", (), 0, 1_000) == []
    words = word_timings("...", (), 0, 1_000)
    assert [word["text"] for word in words] == ["..."]
    assert_valid(words, 0, 1_000)
