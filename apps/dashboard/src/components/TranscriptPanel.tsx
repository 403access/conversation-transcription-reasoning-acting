import { Fragment, memo, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../lib/api";
import { formatClock, formatDateTime } from "../lib/format";
import { useI18n } from "../lib/i18n";
import type { Utterance } from "../lib/protocol";
import type { PlayingWord } from "../lib/useWordPlayback";
import { transcriptWords } from "../lib/words";
import { Icon } from "./Icon";
import { CompactWaveform } from "./Waveform";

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
  sessionId,
  utterance,
  activeWordIndex,
  onPlayWord,
  onPlayUtterance,
  onStop,
  onOpenDetails,
  selected,
  playingUtterance,
  playheadMs,
}: {
  sessionId?: string;
  utterance: Utterance;
  activeWordIndex: number | null;
  onPlayWord?: (utterance: Utterance, index: number) => void;
  onPlayUtterance?: (utterance: Utterance) => void;
  onStop?: () => void;
  onOpenDetails?: (utterance: Utterance) => void;
  selected?: boolean;
  playingUtterance?: boolean;
  playheadMs: number | null;
}) {
  const { t } = useI18n();
  const wordTimings = useMemo(() => transcriptWords(utterance), [utterance]);
  const speaker = utterance.speaker?.trim();
  const [utterancePeaks, setUtterancePeaks] = useState<number[]>([]);

  useEffect(() => {
    if (!sessionId || utterance.end_ms <= utterance.start_ms) {
      setUtterancePeaks([]);
      return;
    }
    let alive = true;
    const timer = window.setTimeout(() => {
      api
        .audioPeaks(
          sessionId,
          200,
          `${utterance.id}-${utterance.end_ms}`,
          { startMs: utterance.start_ms, endMs: utterance.end_ms },
        )
        .then((data) => {
          if (alive) setUtterancePeaks(data.peaks);
        })
        .catch(() => {
          if (alive) setUtterancePeaks([]);
          /* waveform is optional; playback still works without peaks */
        });
    }, 120);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [sessionId, utterance.id, utterance.start_ms, utterance.end_ms]);

  const rowPlaying = Boolean(playingUtterance) || activeWordIndex !== null;
  const playLabel = rowPlaying
    ? t("transcript.stopUtterance")
    : t("transcript.playUtterance", {
        start: formatClock(utterance.start_ms),
        end: formatClock(utterance.end_ms),
      });

  return (
    <li
      className={`transcript-line${rowPlaying ? " is-playing" : ""}${
        selected ? " is-selected" : ""
      }`}
      data-testid="transcript-item"
      role="button"
      tabIndex={0}
      aria-haspopup="dialog"
      aria-label={t("transcript.openDetails", {
        start: formatClock(utterance.start_ms),
        end: formatClock(utterance.end_ms),
      })}
      onClick={() => onOpenDetails?.(utterance)}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onOpenDetails?.(utterance);
        }
      }}
    >
      <div className="transcript-lead">
        <button
          type="button"
          className={`transcript-play${rowPlaying ? " is-playing" : ""}`}
          onClick={(event) => {
            event.stopPropagation();
            if (rowPlaying) onStop?.();
            else onPlayUtterance?.(utterance);
          }}
          aria-label={playLabel}
          aria-pressed={rowPlaying}
          title={playLabel}
          data-testid="transcript-play"
        >
          <Icon name={rowPlaying ? "stop" : "play"} size={12} />
        </button>
        <span className="transcript-time">{formatClock(utterance.start_ms)}</span>
      </div>
      <div className="transcript-copy">
        {utterance.candidates?.length ? (
          <span
            className="transcript-ensemble-badge"
            title={t("transcript.ensembleHint", {
              count: utterance.candidates.length,
            })}
            data-testid="transcript-ensemble-badge"
          >
            {t("transcript.ensembleBadge", {
              count: utterance.candidates.length,
            })}
          </span>
        ) : null}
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
                  onClick={(event) => {
                    event.stopPropagation();
                    onPlayWord?.(utterance, index);
                  }}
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
        <CompactWaveform
          peaks={utterancePeaks}
          durationMs={Math.max(1, utterance.end_ms - utterance.start_ms)}
          currentMs={
            rowPlaying && playheadMs !== null
              ? Math.max(0, playheadMs - utterance.start_ms)
              : 0
          }
          active={rowPlaying}
          label={t("transcript.waveform", {
            start: formatClock(utterance.start_ms),
            end: formatClock(utterance.end_ms),
          })}
          testId="transcript-waveform"
        />
      </div>
    </li>
  );
});

function TranscriptPanelBase({
  sessionId,
  utterances,
  speaking,
  micActive,
  connection,
  range,
  totalCount,
  onPlayWord,
  onPlayUtterance,
  onStop,
  playingWord,
  playingUtteranceId,
  playheadMs,
  playbackError,
  partial,
}: {
  sessionId?: string;
  utterances: Utterance[];
  speaking: boolean;
  micActive: boolean;
  connection: string;
  range?: { start: number; end: number } | null;
  totalCount?: number;
  onPlayWord?: (utterance: Utterance, index: number) => void;
  onPlayUtterance?: (utterance: Utterance) => void;
  onStop?: () => void;
  playingWord?: PlayingWord | null;
  playingUtteranceId?: string | null;
  playheadMs?: number | null;
  playbackError?: string | null;
  partial?: {
    text: string;
    language: string | null;
    start_ms: number;
    end_ms: number;
  } | null;
}) {
  const { t, lang } = useI18n();
  const endRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const [selectedUtteranceId, setSelectedUtteranceId] = useState<string | null>(
    null,
  );
  const selectedUtterance = selectedUtteranceId
    ? utterances.find((utterance) => utterance.id === selectedUtteranceId) ?? null
    : null;
  const selectedWordTimings = useMemo(
    () => (selectedUtterance ? transcriptWords(selectedUtterance) : []),
    [selectedUtterance],
  );
  const selectedAudioMs = selectedUtterance
    ? Math.max(0, selectedUtterance.end_ms - selectedUtterance.start_ms)
    : 0;
  const selectedRealtime =
    selectedUtterance && selectedUtterance.latency_ms > 0
      ? (selectedAudioMs / selectedUtterance.latency_ms).toFixed(1)
      : null;
  const selectedWordCount = selectedUtterance
    ? selectedUtterance.text.split(/\s+/).filter(Boolean).length
    : 0;
  const [selectedPeaks, setSelectedPeaks] = useState<number[]>([]);

  useEffect(() => {
    if (
      !sessionId ||
      !selectedUtterance ||
      selectedUtterance.end_ms <= selectedUtterance.start_ms
    ) {
      setSelectedPeaks([]);
      return;
    }
    let alive = true;
    const timer = window.setTimeout(() => {
      api
        .audioPeaks(
          sessionId,
          200,
          `${selectedUtterance.id}-${selectedUtterance.end_ms}`,
          {
            startMs: selectedUtterance.start_ms,
            endMs: selectedUtterance.end_ms,
          },
        )
        .then((data) => {
          if (alive) setSelectedPeaks(data.peaks);
        })
        .catch(() => {
          if (alive) setSelectedPeaks([]);
        });
    }, 60);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [
    sessionId,
    selectedUtterance?.id,
    selectedUtterance?.start_ms,
    selectedUtterance?.end_ms,
  ]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [utterances.length]);

  useEffect(() => {
    if (!selectedUtteranceId) return;
    closeRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelectedUtteranceId(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedUtteranceId]);

  return (
    <>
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
            {utterances.map((utterance) => {
              const wordHere = playingWord?.utteranceId === utterance.id;
              const utteranceHere = playingUtteranceId === utterance.id;
              return (
                <TranscriptLine
                  key={utterance.id}
                  sessionId={sessionId}
                  utterance={utterance}
                  activeWordIndex={
                    playingWord?.utteranceId === utterance.id ? playingWord.index : null
                  }
                  onPlayWord={onPlayWord}
                  onPlayUtterance={onPlayUtterance}
                  onStop={onStop}
                  onOpenDetails={(item) => setSelectedUtteranceId(item.id)}
                  selected={selectedUtteranceId === utterance.id}
                  playingUtterance={utteranceHere}
                  playheadMs={wordHere || utteranceHere ? (playheadMs ?? null) : null}
                />
              );
            })}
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

    {selectedUtterance ? (
      <>
        <button
          type="button"
          className="session-details-backdrop"
          aria-hidden="true"
          tabIndex={-1}
          onClick={() => setSelectedUtteranceId(null)}
        />
        <aside
          id="transcript-details-sidebar"
          className="session-details-sidebar"
          role="dialog"
          aria-modal="true"
          aria-labelledby="transcript-details-title"
          data-testid="transcript-detail-sidebar"
        >
          <header className="session-details-head">
            <div>
              <span className="eyebrow">{t("transcript.details.eyebrow")}</span>
              <h2 id="transcript-details-title">
                {formatClock(selectedUtterance.start_ms)}–
                {formatClock(selectedUtterance.end_ms)}
              </h2>
            </div>
            <button
              ref={closeRef}
              type="button"
              className="icon-button"
              onClick={() => setSelectedUtteranceId(null)}
              aria-label={t("transcript.details.close")}
              title={t("transcript.details.close")}
            >
              <Icon name="close" size={15} />
            </button>
          </header>
          <div className="session-details-body">
            {selectedUtterance.speaker ? (
              <div className="session-details-row">
                <span className="session-details-label">
                  {t("transcript.details.speaker")}
                </span>
                <span
                  className="transcript-speaker"
                  style={{
                    color: speakerColor(selectedUtterance.speaker),
                    marginBottom: 0,
                  }}
                >
                  <span className="transcript-speaker-dot" aria-hidden="true" />
                  {speakerLabel(selectedUtterance.speaker)}
                </span>
              </div>
            ) : null}
            <div className="transcript-detail-waveform-wrap">
              <CompactWaveform
                className="transcript-detail-waveform"
                peaks={selectedPeaks}
                durationMs={Math.max(
                  1,
                  selectedUtterance.end_ms - selectedUtterance.start_ms,
                )}
                currentMs={
                  (playingUtteranceId === selectedUtterance.id ||
                    playingWord?.utteranceId === selectedUtterance.id) &&
                  playheadMs != null
                    ? Math.max(0, playheadMs - selectedUtterance.start_ms)
                    : 0
                }
                active={
                  playingUtteranceId === selectedUtterance.id ||
                  playingWord?.utteranceId === selectedUtterance.id
                }
                label={t("transcript.waveform", {
                  start: formatClock(selectedUtterance.start_ms),
                  end: formatClock(selectedUtterance.end_ms),
                })}
                testId="transcript-detail-waveform"
              />
              <button
                type="button"
                className={`button ghost tiny transcript-detail-play${
                  playingUtteranceId === selectedUtterance.id
                    ? " is-playing"
                    : ""
                }`}
                onClick={() => {
                  if (playingUtteranceId === selectedUtterance.id) {
                    onStop?.();
                  } else {
                    onPlayUtterance?.(selectedUtterance);
                  }
                }}
                aria-pressed={playingUtteranceId === selectedUtterance.id}
                data-testid="transcript-detail-play"
              >
                <Icon
                  name={
                    playingUtteranceId === selectedUtterance.id ? "stop" : "play"
                  }
                  size={12}
                />
                {playingUtteranceId === selectedUtterance.id
                  ? t("transcript.stopUtterance")
                  : t("transcript.details.play")}
              </button>
            </div>
            <section className="processing-detail-section">
              <span className="eyebrow">{t("transcript.details.text")}</span>
              <p className="processing-detail-text">{selectedUtterance.text}</p>
            </section>
            {selectedUtterance.candidates?.length ? (
              <section
                className="processing-detail-section transcript-fusion-section"
                data-testid="transcript-fusion"
              >
                <span className="eyebrow">
                  {t("transcript.details.fusion")} ·{" "}
                  {selectedUtterance.fusion ?? "rover"}
                </span>
                <div className="transcript-candidate-list">
                  {selectedUtterance.candidates.map((candidate, index) => {
                    const failed = Boolean(candidate.error);
                    const agrees =
                      !failed &&
                      candidate.text.trim().toLowerCase() ===
                        selectedUtterance.text.trim().toLowerCase();
                    return (
                      <article
                        key={`${candidate.model}-${index}`}
                        className={`transcript-candidate${failed ? " is-error" : ""}${
                          agrees ? " is-agree" : ""
                        }`}
                        data-testid="transcript-candidate"
                        data-model={candidate.model}
                      >
                        <header>
                          <strong>{candidate.model}</strong>
                          {index === 0 ? (
                            <span className="badge badge-muted">
                              {t("transcript.details.candidatePrimary")}
                            </span>
                          ) : null}
                          <span
                            className={`badge ${
                              failed
                                ? "badge-warn"
                                : agrees
                                  ? "badge-accent"
                                  : "badge-muted"
                            }`}
                          >
                            {failed
                              ? t("transcript.details.candidateFailed")
                              : agrees
                                ? t("transcript.details.candidateAgrees")
                                : t("transcript.details.candidateDiffers")}
                          </span>
                          <em>
                            {candidate.latency_ms != null
                              ? `${candidate.latency_ms} ms · `
                              : ""}
                            w {candidate.weight.toFixed(2)}
                          </em>
                        </header>
                        <p>
                          {candidate.error || candidate.text || "—"}
                        </p>
                      </article>
                    );
                  })}
                </div>
              </section>
            ) : null}
            {selectedWordTimings.length ? (
              <section className="processing-detail-section">
                <span className="eyebrow">
                  {t("transcript.details.wordTimings")}
                </span>
                <div className="transcript-word-timings">
                  {selectedWordTimings.map((word, index) => {
                    const activeWord =
                      playingWord?.utteranceId === selectedUtterance.id &&
                      playingWord.index === index;
                    return (
                      <button
                        key={`${word.start_ms}-${index}`}
                        type="button"
                        className={`transcript-word-timing${
                          activeWord ? " is-playing" : ""
                        }`}
                        onClick={() =>
                          activeWord
                            ? onStop?.()
                            : onPlayWord?.(selectedUtterance, index)
                        }
                        aria-label={t("transcript.playWord", {
                          word: word.text,
                          time: formatClock(word.start_ms),
                        })}
                        aria-pressed={activeWord}
                        title={t("transcript.playWord", {
                          word: word.text,
                          time: formatClock(word.start_ms),
                        })}
                        data-testid="transcript-detail-word"
                      >
                        <strong>{word.text}</strong>
                        <em>
                          {formatClock(word.start_ms)}–{formatClock(word.end_ms)}
                        </em>
                      </button>
                    );
                  })}
                </div>
              </section>
            ) : null}
            <table className="processing-detail-table grouped-detail-table">
              <tbody>
                <tr className="processing-detail-group">
                  <th colSpan={2}>{t("transcript.details.group.audio")}</th>
                </tr>
                <tr>
                  <th scope="row">{t("transcript.details.start")}</th>
                  <td>{formatClock(selectedUtterance.start_ms)}</td>
                </tr>
                <tr>
                  <th scope="row">{t("transcript.details.end")}</th>
                  <td>{formatClock(selectedUtterance.end_ms)}</td>
                </tr>
                <tr>
                  <th scope="row">{t("transcript.details.duration")}</th>
                  <td>{(selectedAudioMs / 1000).toFixed(1)} s</td>
                </tr>
              </tbody>
              <tbody>
                <tr className="processing-detail-group">
                  <th colSpan={2}>{t("transcript.details.group.recognition")}</th>
                </tr>
                <tr>
                  <th scope="row">{t("transcript.details.latency")}</th>
                  <td>{selectedUtterance.latency_ms} ms</td>
                </tr>
                {selectedRealtime ? (
                  <tr>
                    <th scope="row">{t("transcript.details.realtime")}</th>
                    <td>{selectedRealtime}×</td>
                  </tr>
                ) : null}
                <tr>
                  <th scope="row">{t("transcript.details.words")}</th>
                  <td>{selectedWordCount}</td>
                </tr>
                {selectedUtterance.language ? (
                  <tr>
                    <th scope="row">{t("transcript.details.language")}</th>
                    <td>{selectedUtterance.language}</td>
                  </tr>
                ) : null}
              </tbody>
              <tbody>
                <tr className="processing-detail-group">
                  <th colSpan={2}>{t("transcript.details.group.metadata")}</th>
                </tr>
                <tr>
                  <th scope="row">{t("transcript.details.created")}</th>
                  <td>
                    {formatDateTime(selectedUtterance.created_at, lang)}
                  </td>
                </tr>
                <tr>
                  <th scope="row">{t("transcript.details.id")}</th>
                  <td>
                    <code>{selectedUtterance.id}</code>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </aside>
      </>
    ) : null}
    </>
  );
}

export const TranscriptPanel = memo(TranscriptPanelBase);
