import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { EngineBadge } from "../components/Badges";
import { Icon, type IconName } from "../components/Icon";
import { api } from "../lib/api";
import { relativeTime } from "../lib/format";
import { useI18n, type TranslationKey } from "../lib/i18n";
import { getExpectedLanguage } from "../lib/preferences";
import type { Engines, Session } from "../lib/protocol";

type HomeLink = {
  to: string;
  icon: IconName;
  title: TranslationKey;
  body: TranslationKey;
};

const HOME_LINKS: HomeLink[] = [
  {
    to: "/sessions",
    icon: "wave",
    title: "nav.sessions",
    body: "home.link.sessions.body",
  },
  {
    to: "/profiles",
    icon: "layers",
    title: "nav.profiles",
    body: "home.link.profiles.body",
  },
  {
    to: "/models",
    icon: "chip",
    title: "nav.models",
    body: "home.link.models.body",
  },
  {
    to: "/accuracy",
    icon: "gauge",
    title: "nav.accuracy",
    body: "home.link.accuracy.body",
  },
  {
    to: "/resources",
    icon: "range",
    title: "nav.resources",
    body: "home.link.resources.body",
  },
  {
    to: "/settings",
    icon: "settings",
    title: "nav.runtime",
    body: "home.link.settings.body",
  },
];

export function HomePage() {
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

  const recent = (sessions ?? [])
    .slice()
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    .slice(0, 4);

  return (
    <div className="page home-page">
      <section className="panel home-hero">
        <div className="home-hero-copy">
          <span className="eyebrow">{t("home.eyebrow")}</span>
          <h1>{t("home.title")}</h1>
          <p className="lede">{t("home.lede")}</p>
          <div className="home-actions">
            <button
              type="button"
              className="button primary"
              onClick={() => void createSession()}
              disabled={creating}
            >
              <Icon name="plus" />
              {creating ? t("sessions.creating") : t("sessions.new")}
            </button>
            <Link className="button ghost" to="/sessions">
              <Icon name="wave" />
              {t("home.openSessions")}
            </Link>
          </div>
        </div>
        <div className="home-hero-status">
          <div className="home-stat">
            <strong>{sessions === null ? "…" : sessions.length}</strong>
            <span>{t("home.sessionCount")}</span>
          </div>
          <div className="home-engines">
            <EngineBadge label={t("common.stt")} engine={engines?.asr} />
            <EngineBadge label={t("common.llm")} engine={engines?.llm} />
            <EngineBadge label={t("common.tts")} engine={engines?.tts} />
          </div>
          <p className="muted small">{t("sessions.engineNote")}</p>
        </div>
      </section>

      {error ? (
        <div className="banner banner-error">
          <Icon name="alert" />
          <div>
            <strong>{t("sessions.coreDown.title")}</strong>
            <span>{t("sessions.coreDown.body", { error })}</span>
          </div>
        </div>
      ) : null}

      <div className="home-layout">
        <section className="panel home-workspace">
          <header className="panel-head">
            <div>
              <h2>{t("home.links.title")}</h2>
              <p>{t("home.links.subtitle")}</p>
            </div>
          </header>
          <div className="panel-body">
            <div className="home-link-grid">
              {HOME_LINKS.map((item) => (
                <Link key={item.to} className="home-link-card" to={item.to}>
                  <span className="home-link-icon" aria-hidden="true">
                    <Icon name={item.icon} size={18} />
                  </span>
                  <span className="home-link-copy">
                    <strong>{t(item.title)}</strong>
                    <em>{t(item.body)}</em>
                  </span>
                  <Icon name="chevron" size={14} className="home-link-chevron" />
                </Link>
              ))}
            </div>
          </div>
        </section>

        <section className="panel home-recent">
          <header className="panel-head">
            <div>
              <h2>{t("home.recent.title")}</h2>
              <p>{t("home.recent.subtitle")}</p>
            </div>
            <Link className="text-link" to="/sessions">
              {t("home.recent.viewAll")} <span aria-hidden="true">→</span>
            </Link>
          </header>
          <div className="panel-body">
            {sessions === null ? (
              <div className="home-recent-empty muted small">{t("models.loading")}</div>
            ) : recent.length === 0 ? (
              <div className="home-recent-empty">
                <p>{t("home.recent.empty")}</p>
                <button
                  type="button"
                  className="button ghost tiny"
                  onClick={() => void createSession()}
                  disabled={creating}
                >
                  <Icon name="plus" />
                  {t("sessions.new")}
                </button>
              </div>
            ) : (
              <ul className="home-recent-list">
                {recent.map((session) => (
                  <li key={session.id}>
                    <Link to={`/sessions/${session.id}`} className="home-recent-row">
                      <span className={`status-dot status-${session.status}`} />
                      <span className="home-recent-main">
                        <strong>{session.title}</strong>
                        <em>
                          {session.settings.profile} ·{" "}
                          {relativeTime(session.updated_at, lang)}
                        </em>
                      </span>
                      <span className="home-recent-counts">
                        {session.utterance_count ?? 0} {t("sessions.stats.utterances")}
                      </span>
                      <Icon name="chevron" size={14} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
