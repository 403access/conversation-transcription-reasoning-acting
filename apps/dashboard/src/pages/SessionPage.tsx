import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ActionsPanel } from "../components/ActionsPanel";
import { ConnectionDot, EngineBadge, StatusBadge } from "../components/Badges";
import { Icon } from "../components/Icon";
import { ReasoningPanel } from "../components/ReasoningPanel";
import { SettingsPanel } from "../components/SettingsPanel";
import { TranscriptPanel } from "../components/TranscriptPanel";
import { api } from "../lib/api";
import { MicStream } from "../lib/audio";
import { useI18n } from "../lib/i18n";
import { useSession } from "../lib/useSession";

export function SessionPage() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const { t } = useI18n();
  const { state, sendAudio, reason, updateSettings, setLocalLevel, clearError } =
    useSession(sessionId);
  const micRef = useRef(new MicStream());
  const [micActive, setMicActive] = useState(false);
  const [micBusy, setMicBusy] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);

  useEffect(() => {
    return () => {
      void micRef.current.stop();
    };
  }, []);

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
      await micRef.current.start((pcm, level) => {
        sendAudio(pcm);
        setLocalLevel(level);
      });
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
          <Link className="button ghost" to="/">
            <Icon name="back" /> {t("session.back")}
          </Link>
        </div>
      </div>
    );
  }

  const mockEngines =
    (state.engines?.asr.mock ?? false) || (state.engines?.llm.mock ?? false);
  const levelBars = 32;
  const meterLevel = Math.min(1, state.level * (micActive ? 6 : 1));

  return (
    <div className="page session-page">
      <header className="session-head">
        <div className="session-title">
          <Link to="/" className="back-link">
            <Icon name="back" size={14} /> {t("session.allSessions")}
          </Link>
          <h1>{state.session?.title ?? t("sessions.title")}</h1>
          <div className="session-meta">
            <StatusBadge status={state.status} />
            <ConnectionDot connection={state.connection} />
            <EngineBadge label={t("common.stt")} engine={state.engines?.asr} />
            <EngineBadge label={t("common.llm")} engine={state.engines?.llm} />
            <span className="muted small">
              {t("session.clients", { count: state.clients })}
            </span>
            <span className="badge badge-muted">
              {t("session.profile")}: {state.session?.settings.profile ?? "custom"}
            </span>
            <code>{sessionId}</code>
          </div>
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
          <a className="button ghost" href={api.exportUrl(sessionId)} download>
            <Icon name="download" />
            {t("common.export")}
          </a>
          <button
            type="button"
            className="button ghost"
            onClick={() => setShowSettings((value) => !value)}
            aria-expanded={showSettings}
          >
            <Icon name="settings" />
            {t("common.settings")}
          </button>
        </div>
      </header>

      <div className={`meter ${micActive ? "meter-live" : ""}`} aria-hidden="true">
        {Array.from({ length: levelBars }).map((_, index) => {
          const baseline = 0.18 + 0.22 * Math.abs(Math.sin(index * 1.7));
          const height = Math.max(
            0.08,
            Math.min(1, baseline + meterLevel * (0.4 + (index % 5) / 8)),
          );
          return (
            <span
              key={index}
              className="meter-bar"
              style={{ transform: `scaleY(${height.toFixed(3)})` }}
            />
          );
        })}
      </div>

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

      <div className="session-grid">
        <div className="session-col">
          <TranscriptPanel
            utterances={state.utterances}
            speaking={state.speaking}
            micActive={micActive}
            connection={state.connection}
          />
          {showSettings && state.session ? (
            <SettingsPanel
              settings={state.session.settings}
              engines={state.engines}
              onApply={updateSettings}
              onClose={() => setShowSettings(false)}
            />
          ) : null}
        </div>
        <div className="session-col">
          <ReasoningPanel entries={state.reasoning} />
          <ActionsPanel actions={state.actions} artifacts={state.artifacts} />
        </div>
      </div>
    </div>
  );
}
