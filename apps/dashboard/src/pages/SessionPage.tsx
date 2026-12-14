import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ActionsPanel } from "../components/ActionsPanel";
import { ConnectionDot, EngineBadge, StatusBadge } from "../components/Badges";
import { ConversationCanvas } from "../components/ConversationCanvas";
import { Icon } from "../components/Icon";
import { ProcessingLog } from "../components/ProcessingLog";
import { ReasoningPanel } from "../components/ReasoningPanel";
import { RecordingPanel } from "../components/RecordingPanel";
import { SettingsPanel } from "../components/SettingsPanel";
import { TimeRange, type TimeRangeValue } from "../components/TimeRange";
import { TranscriptPanel } from "../components/TranscriptPanel";
import { api } from "../lib/api";
import { MicStream } from "../lib/audio";
import { useI18n } from "../lib/i18n";
import { useSession } from "../lib/useSession";
import type { AudioPeaks } from "../lib/protocol";
import { useWordPlayback } from "../lib/useWordPlayback";

const MIN_RANGE_MS = 1000;

function normalizeRange(range: TimeRangeValue, total: number): TimeRangeValue {
  const start = Math.min(Math.max(0, range.start), Math.max(0, total - MIN_RANGE_MS));
  const duration = Math.min(Math.max(MIN_RANGE_MS, range.duration), total - start);
  return { start, duration };
}

export function SessionPage() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const { t } = useI18n();
  const {
    state,
    sendAudio,
    reason,
    updateSettings,
    setLocalLevel,
    clearError,
    speak,
    stopSpeech,
  } = useSession(sessionId);
  const wordPlayback = useWordPlayback(sessionId);
  const micRef = useRef(new MicStream());
  const [micActive, setMicActive] = useState(false);
  const [micBusy, setMicBusy] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [tab, setTab] = useState<"live" | "recording" | "settings">("live");
  const [focus, setFocus] = useState<TimeRangeValue | null>(null);
  const [livePeaks, setLivePeaks] = useState<AudioPeaks | null>(null);
  const [livePeaksLoading, setLivePeaksLoading] = useState(false);
  const livePeaksRef = useRef<AudioPeaks | null>(null);

  useEffect(() => {
    return () => {
      void micRef.current.stop();
    };
  }, []);

  useEffect(() => {
    setFocus(null);
    livePeaksRef.current = null;
    setLivePeaks(null);
    setLivePeaksLoading(false);
  }, [sessionId]);

  const audioAvailable = state.audio?.available ?? false;
  const audioSize = state.audio?.size_bytes ?? 0;
  const utteranceCount = state.utterances.length;

  useEffect(() => {
    if (!sessionId || !audioAvailable) {
      livePeaksRef.current = null;
      setLivePeaks(null);
      setLivePeaksLoading(false);
      return;
    }
    let alive = true;
    const timer = window.setTimeout(() => {
      setLivePeaksLoading((loading) => loading || livePeaksRef.current === null);
      api
        .audioPeaks(sessionId, 800, `${audioSize}-${utteranceCount}`)
        .then((data) => {
          if (!alive) return;
          livePeaksRef.current = data;
          setLivePeaks(data);
        })
        .catch(() => {
          if (!alive) return;
          livePeaksRef.current = null;
          setLivePeaks(null);
        })
        .finally(() => {
          if (alive) setLivePeaksLoading(false);
        });
    }, 350);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [sessionId, audioAvailable, audioSize, utteranceCount]);

  const audioChunkMs = state.session?.settings.audio_chunk_ms ?? 100;

  useEffect(() => {
    micRef.current.setChunkMs(audioChunkMs);
  }, [audioChunkMs]);

  useEffect(() => {
    if (state.connection === "closed" && micRef.current.active) {
      void micRef.current.stop();
      setMicActive(false);
    }
  }, [state.connection]);

  const toggleMic = async () => {
    if (micActive) {
      await micRef.current.stop();
      setMicActive(false);
      setLocalLevel(0);
      return;
    }
    setMicBusy(true);
    setMicError(null);
    try {
      await micRef.current.start(
        (pcm, level) => {
          sendAudio(pcm);
          setLocalLevel(level);
        },
        { chunkMs: audioChunkMs },
      );
      setMicActive(true);
    } catch (err) {
      setMicError(
        err instanceof Error
          ? t("session.micUnavailable.permission", { message: err.message })
          : t("session.micUnavailable.open"),
      );
    } finally {
      setMicBusy(false);
    }
  };

  const speakReasoning = useCallback(
    (reasoningId: string, text: string) => speak({ reasoning_id: reasoningId, text }),
    [speak],
  );

  const timelineEnd = useMemo(
    () =>
      state.utterances.reduce(
        (max, utterance) => Math.max(max, utterance.end_ms),
        0,
      ),
    [state.utterances],
  );
  const audioDuration = state.audio?.duration_ms ?? 0;
  const timelineTotal = useMemo(() => {
    const extent = Math.max(timelineEnd, audioDuration);
    return extent > 0 ? Math.max(extent, MIN_RANGE_MS) : 60_000;
  }, [timelineEnd, audioDuration]);
  const activeRange = useMemo(
    () =>
      focus
        ? normalizeRange(focus, timelineTotal)
        : { start: 0, duration: timelineTotal },
    [focus, timelineTotal],
  );
  const rangeEnd = activeRange.start + activeRange.duration;
  const visibleUtterances = useMemo(
    () =>
      focus
        ? state.utterances.filter(
            (utterance) =>
              utterance.end_ms > activeRange.start && utterance.start_ms < rangeEnd,
          )
        : state.utterances,
    [state.utterances, focus, activeRange.start, rangeEnd],
  );
  const rangeLabels = useMemo(
    () => ({
      group: t("range.group"),
      startHandle: t("range.startHandle"),
      endHandle: t("range.endHandle"),
      startValue: t("range.in"),
      spanValue: t("range.span"),
      empty: t("range.emptyTimeline"),
    }),
    [t],
  );
  const transcriptRange = useMemo(
    () => (focus ? { start: activeRange.start, end: rangeEnd } : null),
    [focus, activeRange.start, rangeEnd],
  );

  if (!sessionId) return null;

  if (!state.loaded && state.connection !== "open") {
    return (
      <div className="page">
        <div className="panel empty-board">
          <div className="empty-orbit" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <h2>{t("session.connectingTitle")}</h2>
          <p>{t("session.connectingBody")}</p>
          <Link className="button ghost" to="/sessions">
            <Icon name="back" /> {t("session.back")}
          </Link>
        </div>
      </div>
    );
  }

  const voiceOn = state.session?.settings.speak_replies ?? false;

  const toggleVoice = () => {
    if (!state.session) return;
    const next = !state.session.settings.speak_replies;
    if (!next) stopSpeech();
    updateSettings({ ...state.session.settings, speak_replies: next });
  };

  const mockEngines =
    (state.engines?.asr.mock ?? false) ||
    (state.engines?.llm.mock ?? false) ||
    (state.engines?.tts?.mock ?? false);
  const levelBars = 32;
  const meterLevel = Math.min(1, state.level * (micActive ? 6 : 1));

  return (
    <div className="page session-page">
      <header className="session-head">
        <div className="session-title">
          <Link to="/sessions" className="back-link">
            <Icon name="back" size={14} /> {t("session.allSessions")}
          </Link>
          <h1>{state.session?.title ?? t("sessions.title")}</h1>
          <div className="session-meta">
            <StatusBadge status={state.status} />
            <ConnectionDot connection={state.connection} />
            <EngineBadge label={t("common.stt")} engine={state.engines?.asr} />
            <EngineBadge label={t("common.llm")} engine={state.engines?.llm} />
            <EngineBadge label={t("common.tts")} engine={state.engines?.tts} />
            <span className="muted small">
              {t("session.clients", { count: state.clients })}
            </span>
            <span className="badge badge-muted">
              {t("session.profile")}: {state.session?.settings.profile ?? "custom"}
            </span>
            <code>{sessionId}</code>
          </div>
        </div>
        <div className="session-controls">
          <div className="session-tabs" role="tablist" aria-label={t("session.tabs.label")}>
            <button
              type="button"
              role="tab"
              id="session-tab-live"
              className={`session-tab ${tab === "live" ? "is-active" : ""}`.trim()}
              aria-selected={tab === "live"}
              aria-controls="session-panel-live"
              onClick={() => setTab("live")}
            >
              <Icon name="wave" size={15} />
              {t("session.tabs.live")}
            </button>
            <button
              type="button"
              role="tab"
              id="session-tab-recording"
              className={`session-tab ${tab === "recording" ? "is-active" : ""}`.trim()}
              aria-selected={tab === "recording"}
              aria-controls="session-panel-recording"
              onClick={() => setTab("recording")}
            >
              <Icon name="wave" size={15} />
              {t("session.tabs.recording")}
            </button>
            <button
              type="button"
              role="tab"
              id="session-tab-settings"
              className={`session-tab ${tab === "settings" ? "is-active" : ""}`.trim()}
              aria-selected={tab === "settings"}
              aria-controls="session-panel-settings"
              onClick={() => setTab("settings")}
            >
              <Icon name="settings" size={15} />
              {t("session.tabs.settings")}
            </button>
          </div>
          <div className="session-actions">
            <button
              type="button"
              className={`button ${micActive ? "danger" : "primary"}`}
              onClick={() => void toggleMic()}
              disabled={micBusy || state.connection !== "open"}
              aria-pressed={micActive}
            >
              <Icon name={micActive ? "stop" : "mic"} />
              {micBusy
                ? t("common.starting")
                : micActive
                  ? t("common.stopListening")
                  : t("common.startListening")}
            </button>
            <button
              type="button"
              className="button ghost"
              onClick={() => reason()}
              disabled={
                !state.utterances.length ||
                state.connection !== "open" ||
                state.session?.settings.reasoning_enabled === false
              }
            >
              <Icon name="sparkles" />
              {t("common.reasonNow")}
            </button>
            <button
              type="button"
              className={`button ghost voice-toggle ${voiceOn ? "is-on" : ""}`.trim()}
              onClick={toggleVoice}
              disabled={!state.session || state.connection !== "open"}
              aria-pressed={voiceOn}
              title={voiceOn ? t("common.voiceOn") : t("common.voiceOff")}
              data-testid="voice-toggle"
            >
              <Icon name={voiceOn ? "volume" : "volumeOff"} />
              {voiceOn ? t("common.voiceOn") : t("common.voiceOff")}
            </button>
            <a className="button ghost" href={api.exportUrl(sessionId)} download>
              <Icon name="download" />
              {t("common.export")}
            </a>
          </div>
        </div>
      </header>

      <section className="panel meter-panel">
        <header className="panel-head">
          <div>
            <h2>{t("session.meter.title")}</h2>
            <p>{t("session.meter.subtitle")}</p>
          </div>
        </header>
        <div className="panel-body meter-body">
          <div
            className="meter-canvas-wrap"
            role="meter"
            aria-label={t("session.meter.level")}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(meterLevel * 100)}
          >
            <div className="level-meter-plot">
              <div className="level-meter-grid" aria-hidden="true">
                {[0, 25, 50, 75, 100].map((tick) => (
                  <span key={tick} style={{ bottom: `${tick}%` }} />
                ))}
              </div>
              <div
                className={`level-meter ${micActive ? "level-meter-live" : ""}`}
                aria-hidden="true"
              >
                {Array.from({ length: levelBars }).map((_, index) => {
                  const baseline = 0.18 + 0.22 * Math.abs(Math.sin(index * 1.7));
                  const height = Math.max(
                    0.08,
                    Math.min(1, baseline + meterLevel * (0.4 + (index % 5) / 8)),
                  );
                  return (
                    <span
                      key={index}
                      className="level-meter-bar"
                      style={{ transform: `scaleY(${height.toFixed(3)})` }}
                    />
                  );
                })}
              </div>
            </div>
            <div className="level-meter-axis" aria-hidden="true">
              {[0, 25, 50, 75, 100].map((tick) => (
                <span key={tick} style={{ bottom: `${tick}%` }}>
                  <i />
                  {tick}%
                </span>
              ))}
            </div>
          </div>
          <p className="meter-hint">
            <Icon name="mic" size={12} />
            <span>{t("session.meter.hint")}</span>
            <em>{Math.round(meterLevel * 100)}%</em>
          </p>
        </div>
      </section>
      {micError ? (
        <div className="banner banner-error">
          <Icon name="alert" />
          <div>
            <strong>{t("session.micUnavailable.title")}</strong>
            <span>{micError}</span>
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={() => setMicError(null)}
            aria-label={t("common.close")}
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      ) : null}

      {state.lastError ? (
        <div className="banner banner-warn">
          <Icon name="alert" />
          <div>
            <strong>{t("session.pipelineNotice")}</strong>
            <span>{state.lastError}</span>
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={clearError}
            aria-label={t("common.close")}
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      ) : null}

      {state.session?.settings.reasoning_enabled === false ? (
        <div className="banner banner-info">
          <Icon name="alert" />
          <div>
            <strong>{t("session.reasoningOff.title")}</strong>
            <span>{t("session.reasoningOff.body")}</span>
          </div>
        </div>
      ) : null}

      {mockEngines ? (
        <div className="banner banner-info">
          <Icon name="wave" />
          <div>
            <strong>{t("session.mock.title")}</strong>
            <span>{t("session.mock.body")}</span>
          </div>
        </div>
      ) : null}

      {tab === "live" ? (
        <div
          className="session-tabpanel"
          id="session-panel-live"
          role="tabpanel"
          aria-labelledby="session-tab-live"
        >
          <section className="panel range-panel">
            <header className="panel-head">
              <div>
                <h2>{t("range.title")}</h2>
                <p>{t("range.subtitle")}</p>
              </div>
              <div className="range-actions">
                <span className={`range-count${focus ? " is-active" : ""}`}>
                  {t(focus ? "range.count" : "range.countAll", {
                    count: visibleUtterances.length,
                  })}
                </span>
                <button
                  type="button"
                  className="button tiny ghost"
                  onClick={() => setFocus(null)}
                  disabled={!focus}
                >
                  <Icon name="range" size={13} />
                  {t("range.reset")}
                </button>
              </div>
            </header>
            <div className="panel-body range-body">
              <TimeRange
                total={timelineTotal}
                value={activeRange}
                onChange={setFocus}
                labels={rangeLabels}
                waveform={{
                  peaks: livePeaks?.peaks ?? [],
                  durationMs: livePeaks?.duration_ms ?? state.audio?.duration_ms ?? 0,
                  currentMs: wordPlayback.playheadMs ?? 0,
                  loading: livePeaksLoading,
                  label: t("range.waveform.label"),
                  loadingLabel: t("recording.waveform.loading"),
                  emptyLabel: t("range.waveform.empty"),
                  testId: "live-waveform",
                }}
              />
              <p className="range-hint">
                <Icon name="range" size={12} />
                {t("range.hint")}
              </p>
            </div>
          </section>

          <ConversationCanvas
            utterances={state.utterances}
            total={timelineTotal}
            active={micActive}
          />

          <div className="session-grid">
            <div className="session-col">
              <TranscriptPanel
                sessionId={sessionId}
                utterances={visibleUtterances}
                totalCount={state.utterances.length}
                range={transcriptRange}
                speaking={state.speaking}
                micActive={micActive}
                connection={state.connection}
                onPlayWord={wordPlayback.play}
                onPlayUtterance={wordPlayback.playUtterance}
                onStop={wordPlayback.stop}
                playingWord={wordPlayback.playing}
                playingUtteranceId={wordPlayback.playingUtteranceId}
                playheadMs={wordPlayback.playheadMs}
                playbackError={wordPlayback.error}
                partial={state.partial}
              />
            </div>
            <div className="session-col">
              <ReasoningPanel
                entries={state.reasoning}
                speech={state.speech}
                onSpeak={speakReasoning}
                onStop={stopSpeech}
              />
              <ActionsPanel actions={state.actions} artifacts={state.artifacts} />
              <ProcessingLog activity={state.activity} />
            </div>
          </div>
        </div>
      ) : tab === "recording" ? (
        <div
          className="session-tabpanel"
          id="session-panel-recording"
          role="tabpanel"
          aria-labelledby="session-tab-recording"
        >
          <RecordingPanel
            sessionId={sessionId}
            audio={state.audio}
            language={state.session?.settings.asr_language ?? null}
            currentModel={state.session?.settings.asr_model ?? "base"}
          />
        </div>
      ) : (
        <div
          className="session-tabpanel session-tabpanel-settings"
          id="session-panel-settings"
          role="tabpanel"
          aria-labelledby="session-tab-settings"
        >
          {state.session ? (
            <SettingsPanel
              settings={state.session.settings}
              engines={state.engines}
              onApply={updateSettings}
              onClose={() => setTab("live")}
            />
          ) : null}
        </div>
      )}
    </div>
  );
}
