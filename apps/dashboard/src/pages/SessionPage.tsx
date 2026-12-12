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
import { useSession } from "../lib/useSession";

export function SessionPage() {
  const { sessionId } = useParams<{ sessionId: string }>();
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
          ? `${err.message}. Check the browser microphone permission for this site.`
          : "Could not open the microphone.",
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
          <h2>Connecting to the core service…</h2>
          <p>
            The dashboard is trying to open a session socket. If this persists, verify that the
            FastAPI service is running on port 8787.
          </p>
          <Link className="button ghost" to="/">
            <Icon name="back" /> Back to sessions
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
            <Icon name="back" size={14} /> All sessions
          </Link>
          <h1>{state.session?.title ?? "Session"}</h1>
          <div className="session-meta">
            <StatusBadge status={state.status} />
            <ConnectionDot connection={state.connection} />
            <EngineBadge label="STT" engine={state.engines?.asr} />
            <EngineBadge label="LLM" engine={state.engines?.llm} />
            <span className="muted small">
              {state.clients} client{state.clients === 1 ? "" : "s"}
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
            {micBusy ? "Starting…" : micActive ? "Stop listening" : "Start listening"}
          </button>
          <button
            type="button"
            className="button ghost"
            onClick={() => reason()}
            disabled={!state.utterances.length || state.connection !== "open"}
          >
            <Icon name="sparkles" />
            Reason now
          </button>
          <a className="button ghost" href={api.exportUrl(sessionId)} download>
            <Icon name="download" />
            Export
          </a>
          <button
            type="button"
            className="button ghost"
            onClick={() => setShowSettings((value) => !value)}
            aria-expanded={showSettings}
          >
            <Icon name="settings" />
            Settings
          </button>
        </div>
      </header>

      <div className={`meter ${micActive ? "meter-live" : ""}`} aria-hidden="true">
        {Array.from({ length: levelBars }).map((_, index) => {
          const baseline = 0.18 + 0.22 * Math.abs(Math.sin(index * 1.7));
          const height = Math.max(0.08, Math.min(1, baseline + meterLevel * (0.4 + (index % 5) / 8)));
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
            <strong>Microphone unavailable</strong>
            <span>{micError}</span>
          </div>
          <button type="button" className="icon-button" onClick={() => setMicError(null)}>
            <Icon name="close" size={14} />
          </button>
        </div>
      ) : null}

      {state.lastError ? (
        <div className="banner banner-warn">
          <Icon name="alert" />
          <div>
            <strong>Pipeline notice</strong>
            <span>{state.lastError}</span>
          </div>
          <button type="button" className="icon-button" onClick={clearError}>
            <Icon name="close" size={14} />
          </button>
        </div>
      ) : null}

      {mockEngines ? (
        <div className="banner banner-info">
          <Icon name="wave" />
          <div>
            <strong>Mock engines active</strong>
            <span>
              The pipeline, event stream and action executor are real; transcription and reasoning
              are deterministic placeholders. {state.engines?.notes[0] ?? ""}
            </span>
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
