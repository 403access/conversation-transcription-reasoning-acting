import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { EngineBadge } from "../components/Badges";
import { Icon } from "../components/Icon";
import { api } from "../lib/api";
import { relativeTime } from "../lib/format";
import { useI18n } from "../lib/i18n";
import { getExpectedLanguage } from "../lib/preferences";
import type { Engines, Session } from "../lib/protocol";

export function SessionsPage() {
  const navigate = useNavigate();
  const { t, lang } = useI18n();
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
      const date = new Date().toLocaleString(lang === "de" ? "de-DE" : "en-GB", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      });
      const session = await api.createSession({
        title: t("session.defaultTitle", { date }),
        settings: { asr_language: getExpectedLanguage(lang) },
      });
      navigate(`/sessions/${session.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setCreating(false);
    }
  };

  const remove = async (session: Session) => {
    if (!window.confirm(t("sessions.deleteConfirm", { title: session.title }))) {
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
          <span className="eyebrow">{t("sessions.eyebrow")}</span>
          <h1>{t("sessions.title")}</h1>
          <p className="lede">{t("sessions.lede")}</p>
        </div>
        <button
          type="button"
          className="button primary"
          onClick={createSession}
          disabled={creating}
        >
          <Icon name="plus" />
          {creating ? t("sessions.creating") : t("sessions.new")}
        </button>
      </header>

      {error ? (
        <div className="banner banner-error">
          <Icon name="alert" />
          <div>
            <strong>{t("sessions.coreDown.title")}</strong>
            <span>{t("sessions.coreDown.body", { error })}</span>
          </div>
        </div>
      ) : null}

      <div className="engine-strip">
        <EngineBadge label={t("common.stt")} engine={engines?.asr} />
        <EngineBadge label={t("common.llm")} engine={engines?.llm} />
        <EngineBadge label={t("common.tts")} engine={engines?.tts} />
        <span className="engine-note">{t("sessions.engineNote")}</span>
        <Link className="text-link" to="/settings">
          {t("sessions.runtimeLink")} <span aria-hidden="true">→</span>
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
          <h2>{t("sessions.empty.title")}</h2>
          <p>{t("sessions.empty.body")}</p>
          <button type="button" className="button primary" onClick={createSession}>
            <Icon name="mic" />
            {t("sessions.empty.cta")}
          </button>
          <span className="muted small">{t("sessions.empty.note")}</span>
        </div>
      ) : (
        <div className="card-grid">
          {sessions.map((session) => (
            <article key={session.id} className="session-card">
              <div className="session-card-top">
                <span className="session-card-tags">
                  <span className={`status-dot status-${session.status}`} />
                  <span className="badge badge-muted">{session.settings.profile}</span>
                </span>
                <span className="muted small">{relativeTime(session.updated_at, lang)}</span>
              </div>
              <h2>
                <Link to={`/sessions/${session.id}`}>{session.title}</Link>
              </h2>
              <div className="session-stats">
                <span>
                  <strong>{session.utterance_count ?? 0}</strong>{" "}
                  {t("sessions.stats.utterances")}
                </span>
                <span>
                  <strong>{session.reasoning_count ?? 0}</strong>{" "}
                  {t("sessions.stats.reasoning")}
                </span>
                <span>
                  <strong>{session.action_count ?? 0}</strong> {t("sessions.stats.actions")}
                </span>
              </div>
              <div className="session-card-foot">
                <code>{session.id}</code>
                <div className="card-actions">
                  <Link className="button tiny" to={`/sessions/${session.id}`}>
                    {t("common.open")}
                  </Link>
                  <button
                    type="button"
                    className="icon-button danger"
                    onClick={() => void remove(session)}
                    aria-label={t("sessions.deleteAria", { title: session.title })}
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
