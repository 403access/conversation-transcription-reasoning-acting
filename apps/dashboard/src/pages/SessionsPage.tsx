import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { EngineBadge } from "../components/Badges";
import { Icon } from "../components/Icon";
import { api } from "../lib/api";
import { relativeTime } from "../lib/format";
import type { Engines, Session } from "../lib/protocol";

export function SessionsPage() {
  const navigate = useNavigate();
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [engines, setEngines] = useState<Engines | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      const [items, health] = await Promise.all([api.listSessions(), api.health()]);
      setSessions(items);
      setEngines(health.engines);
      setError(null);
    } catch (err) {
      setSessions([]);
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const createSession = async () => {
    setCreating(true);
    try {
      const session = await api.createSession({});
      navigate(`/sessions/${session.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setCreating(false);
    }
  };

  const remove = async (session: Session) => {
    if (!window.confirm(`Delete “${session.title}”? This removes its transcript and artifacts.`)) {
      return;
    }
    try {
      await api.deleteSession(session.id);
      setSessions((current) => current?.filter((item) => item.id !== session.id) ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">Local session board</span>
          <h1>Sessions</h1>
          <p className="lede">
            Each session is a microphone stream, its transcript, local reasoning traces and the
            actions they produced.
          </p>
        </div>
        <button
          type="button"
          className="button primary"
          onClick={createSession}
          disabled={creating}
        >
          <Icon name="plus" />
          {creating ? "Creating…" : "New session"}
        </button>
      </header>

      {error ? (
        <div className="banner banner-error">
          <Icon name="alert" />
          <div>
            <strong>Core service unreachable</strong>
            <span>
              {error}. Start it with <code>make dev-core</code>, then reload this page.
            </span>
          </div>
        </div>
      ) : null}

      <div className="engine-strip">
        <EngineBadge label="STT" engine={engines?.asr} />
        <EngineBadge label="LLM" engine={engines?.llm} />
        <span className="engine-note">
          {engines?.notes[0] ?? "Audio, transcripts and reasoning stay on this machine."}
        </span>
        <Link className="text-link" to="/settings">
          Runtime details <span aria-hidden="true">→</span>
        </Link>
      </div>

      {sessions === null ? (
        <div className="card-grid">
          {[0, 1, 2].map((key) => (
            <div key={key} className="session-card skeleton-card" aria-hidden="true">
              <span className="skeleton-line wide" />
              <span className="skeleton-line" />
              <span className="skeleton-line short" />
            </div>
          ))}
        </div>
      ) : sessions.length === 0 ? (
        <div className="panel empty-board">
          <div className="empty-orbit large" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <h2>No sessions yet</h2>
          <p>
            Start one, allow the microphone, and CTRA will segment speech, transcribe it with a
            local Whisper model, reason over the transcript and execute the actions it proposes.
          </p>
          <button type="button" className="button primary" onClick={createSession}>
            <Icon name="mic" />
            Start the first session
          </button>
          <span className="muted small">
            No cloud keys, no uploads. The mock engines make this work offline too.
          </span>
        </div>
      ) : (
        <div className="card-grid">
          {sessions.map((session) => (
            <article key={session.id} className="session-card">
              <div className="session-card-top">
                <span className={`status-dot status-${session.status}`} />
                <span className="muted small">{relativeTime(session.updated_at)}</span>
              </div>
              <h2>
                <Link to={`/sessions/${session.id}`}>{session.title}</Link>
              </h2>
              <div className="session-stats">
                <span>
                  <strong>{session.utterance_count ?? 0}</strong> utterances
                </span>
                <span>
                  <strong>{session.reasoning_count ?? 0}</strong> reasoning
                </span>
                <span>
                  <strong>{session.action_count ?? 0}</strong> actions
                </span>
              </div>
              <div className="session-card-foot">
                <code>{session.id}</code>
                <div className="card-actions">
                  <Link className="button tiny" to={`/sessions/${session.id}`}>
                    Open
                  </Link>
                  <button
                    type="button"
                    className="icon-button danger"
                    onClick={() => void remove(session)}
                    aria-label={`Delete ${session.title}`}
                  >
                    <Icon name="trash" size={15} />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
