import { Fragment, memo, useEffect, useMemo, useRef } from "react";
import { formatClock } from "../lib/format";
import { useI18n } from "../lib/i18n";
import type { Utterance } from "../lib/protocol";
import type { PlayingWord } from "../lib/useWordPlayback";
import { transcriptWords } from "../lib/words";

const SPEAKER_PALETTE = ["#5cf2b6", "#67c7ff", "#ffd166", "#c7a6ff", "#ff9ecb", "#8ee6a8"];

function speakerLabel(value: string): string {
  const cleaned = value.replace(/[_-]+/g, " ").trim();
  if (!cleaned) return "?";
  if (/^speaker\s*\d+$/i.test(cleaned)) {
    return cleaned.replace(/^speaker\s*/i, "Speaker ");
  }
  return cleaned;
}

function speakerColor(value: string): string {
  let hash = 0;
  for (const char of value.toLowerCase()) {
    hash = (hash * 31 + char.charCodeAt(0)) % SPEAKER_PALETTE.length;
  }
  return SPEAKER_PALETTE[hash];
}

const TranscriptLine = memo(function TranscriptLine({
  utterance,
  activeWordIndex,
  onPlayWord,
}: {
  utterance: Utterance;
  activeWordIndex: number | null;
  onPlayWord?: (utterance: Utterance, index: number) => void;
}) {
  const { t } = useI18n();
  const audioMs = Math.max(0, utterance.end_ms - utterance.start_ms);
  const realtime =
    utterance.latency_ms > 0 ? (audioMs / utterance.latency_ms).toFixed(1) : null;
  const wordCount = utterance.text.split(/\s+/).filter(Boolean).length;
  const wordTimings = useMemo(() => transcriptWords(utterance), [utterance]);
  const speaker = utterance.speaker?.trim();

  return (
    <li className="transcript-line" data-testid="transcript-item">
      <span className="transcript-time">{formatClock(utterance.start_ms)}</span>
      <div className="transcript-copy">
        {speaker ? (
          <span
            className="transcript-speaker"
            style={{ color: speakerColor(speaker) }}
            title={`${t("transcript.speaker")}: ${speakerLabel(speaker)}`}
            data-testid="transcript-speaker"
          >
            <span className="transcript-speaker-dot" aria-hidden="true" />
            {speakerLabel(speaker)}
          </span>
        ) : null}
        <p className="transcript-text">
          {wordTimings.map((word, index) => {
            const isPlaying = activeWordIndex === index;
            return (
              <Fragment key={`${utterance.id}-${index}`}>
                <button
                  type="button"
                  className={`transcript-word${isPlaying ? " is-playing" : ""}`.trim()}
                  onClick={() => onPlayWord?.(utterance, index)}
                  aria-label={t("transcript.playWord", {
                    word: word.text,
                    time: formatClock(word.start_ms),
                  })}
                  aria-pressed={isPlaying}
                  title={t("transcript.playWord", {
                    word: word.text,
                    time: formatClock(word.start_ms),
                  })}
                  data-testid="transcript-word"
                  data-start-ms={word.start_ms}
                >
                  {word.text}
                </button>
                {index < wordTimings.length - 1 ? " " : null}
              </Fragment>
            );
          })}
        </p>
        <div className="transcript-meta">
          <span>
            {t("transcript.audio", {
              seconds: (audioMs / 1000).toFixed(1),
            })}
          </span>
          <span>{t("transcript.asr", { ms: utterance.latency_ms })}</span>
          {realtime ? (
            <span>{t("transcript.realtime", { factor: realtime })}</span>
          ) : null}
          <span>{t("transcript.words", { count: wordCount })}</span>
          {utterance.language ? <span>{utterance.language}</span> : null}
        </div>
      </div>
    </li>
  );
});

function TranscriptPanelBase({
  utterances,
  speaking,
  micActive,
  connection,
  range,
  totalCount,
  onPlayWord,
  playingWord,
  playbackError,
  partial,
}: {
  utterances: Utterance[];
  speaking: boolean;
  micActive: boolean;
  connection: string;
  range?: { start: number; end: number } | null;
  totalCount?: number;
  onPlayWord?: (utterance: Utterance, index: number) => void;
  playingWord?: PlayingWord | null;
  playbackError?: string | null;
  partial?: {
    text: string;
    language: string | null;
    start_ms: number;
    end_ms: number;
  } | null;
}) {
  const { t } = useI18n();
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [utterances.length]);

  return (
    <section className="panel transcript-panel">
      <header className="panel-head">
        <div>
          <h2>{t("transcript.title")}</h2>
          <p>
            {range
              ? t("transcript.filteredSubtitle", {
                  count: utterances.length,
                  total: totalCount ?? utterances.length,
                })
              : t("transcript.subtitle", { count: utterances.length })}
          </p>
        </div>
        <div className="transcript-tags">
          {range ? (
            <span className="badge badge-accent" data-testid="transcript-range-badge">
              {formatClock(range.start)}–{formatClock(range.end)}
            </span>
          ) : null}
          <span
            className={`vad ${
              speaking ? "vad-speaking" : micActive ? "vad-listening" : "vad-idle"
            }`}
          >
            <span className="vad-bar" />
            {speaking ? t("common.speech") : micActive ? t("common.listening") : t("common.micOff")}
          </span>
        </div>
      </header>

      <div className="panel-body transcript-body">
        {playbackError ? (
          <p className="transcript-playback-error" role="status">
            {t("transcript.playbackError", { message: playbackError })}
          </p>
        ) : null}
        {utterances.length === 0 ? (
          range ? (
            <div className="empty compact" data-testid="transcript-range-empty">
              <h3>{t("transcript.rangeEmpty.title")}</h3>
              <p>{t("transcript.rangeEmpty.body")}</p>
            </div>
          ) : (
            <div className="empty">
              <div className="empty-orbit" aria-hidden="true">
                <span />
                <span />
                <span />
              </div>
              <h3>{t("transcript.empty.title")}</h3>
              <p>
                {connection === "open"
                  ? t("transcript.empty.bodyOpen")
                  : t("transcript.empty.bodyClosed")}
              </p>
            </div>
          )
        ) : (
          <ol className="transcript-list">
            {utterances.map((utterance) => (
              <TranscriptLine
                key={utterance.id}
                utterance={utterance}
                activeWordIndex={
                  playingWord?.utteranceId === utterance.id ? playingWord.index : null
                }
                onPlayWord={onPlayWord}
              />
            ))}
            {partial ? (
              <li className="transcript-line is-partial" data-testid="transcript-partial">
                <span className="transcript-time">{formatClock(partial.start_ms)}</span>
                <div className="transcript-copy">
                  <p className="transcript-text">
                    {partial.text}
                    <span className="transcript-partial-tag">{t("transcript.partial")}</span>
                  </p>
                </div>
              </li>
            ) : null}
          </ol>
        )}
        <div ref={endRef} />
      </div>
    </section>
  );
}

export const TranscriptPanel = memo(TranscriptPanelBase);
