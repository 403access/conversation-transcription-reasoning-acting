import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Icon } from "../components/Icon";
import { api } from "../lib/api";
import { useI18n, type TranslationKey } from "../lib/i18n";
import type { PipelineMode, ProfileInfo, ProfilesResponse } from "../lib/protocol";

function pipelineLabel(mode: PipelineMode, t: (key: TranslationKey) => string): string {
  return t(`pipeline.${mode}` as TranslationKey);
}

function pipelineHint(mode: PipelineMode, t: (key: TranslationKey) => string): string {
  return t(`pipeline.${mode}.hint` as TranslationKey);
}

export function ProfilesPage() {
  const navigate = useNavigate();
  const { t, lang } = useI18n();
  const [data, setData] = useState<ProfilesResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState<string | null>(null);

  useEffect(() => {
    api
      .profiles()
      .then(setData)
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : t("sessions.coreDown.title")),
      );
  }, [t]);

  const cadence = (profile: ProfileInfo): string => {
    if (!profile.pipeline_config.reasoning_enabled) return t("profiles.cadenceOff");
    if (!profile.pipeline_config.auto_reason) return t("profiles.cadenceManual");
    const count = profile.pipeline_config.reason_every;
    return count === 1
      ? t("profiles.cadenceEvery")
      : t("profiles.cadenceEveryN", { count });
  };

  const start = async (profile: ProfileInfo) => {
    setStarting(profile.id);
    try {
      const date = new Date().toLocaleString(lang === "de" ? "de-DE" : "en-GB", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      });
      const name = lang === "de" ? profile.name_de : profile.name;
      const session = await api.createSession({
        profile: profile.id,
        title: `${name} · ${date}`,
      });
      navigate(`/sessions/${session.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setStarting(null);
    }
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">{t("profiles.eyebrow")}</span>
          <h1>{t("profiles.title")}</h1>
          <p className="lede">{t("profiles.lede")}</p>
        </div>
      </header>

      {error ? (
        <div className="banner banner-error">
          <Icon name="alert" />
          <div>
            <strong>{t("sessions.coreDown.title")}</strong>
            <span>{error}</span>
          </div>
        </div>
      ) : null}

      <div className="profile-grid">
        {(data?.profiles ?? []).map((profile) => {
          const isDefault = data?.default === profile.id;
          const name = lang === "de" ? profile.name_de : profile.name;
          const tagline = lang === "de" ? profile.tagline_de : profile.tagline;
          const description = lang === "de" ? profile.description_de : profile.description;
          const language = profile.stack.asr_language
            ? profile.stack.asr_language.toUpperCase()
            : t("profiles.languageAuto");

          return (
            <article
              className={`profile-card ${isDefault ? "is-default" : ""}`}
              key={profile.id}
              data-testid="profile-card"
            >
              <header className="profile-card-head">
                <span className="badge badge-accent">
                  <span className="badge-dot" />
                  {pipelineLabel(profile.pipeline, t)}
                </span>
                {isDefault ? (
                  <span className="badge badge-live">{t("profiles.default")}</span>
                ) : null}
              </header>

              <h2>{name}</h2>
              <p className="profile-tagline">{tagline}</p>
              <p className="profile-description">{description}</p>
              <p className="profile-pipeline-hint">{pipelineHint(profile.pipeline, t)}</p>

              <dl className="profile-stack">
                <div>
                  <dt>{t("profiles.asr")}</dt>
                  <dd>
                    <code>{profile.stack.asr_model}</code>
                    <span className="muted small">{profile.stack.asr_engine}</span>
                  </dd>
                </div>
                <div>
                  <dt>{t("profiles.llm")}</dt>
                  <dd>
                    <code>
                      {profile.pipeline_config.reasoning_enabled
                        ? profile.stack.llm_model
                        : t("profiles.cadenceOff")}
                    </code>
                    <span className="muted small">
                      {profile.pipeline_config.reasoning_enabled
                        ? profile.stack.llm_engine
                        : t("pipeline.capture.hint")}
                    </span>
                  </dd>
                </div>
                <div>
                  <dt>{t("profiles.language")}</dt>
                  <dd>{language}</dd>
                </div>
                <div>
                  <dt>{t("profiles.cadence")}</dt>
                  <dd>{cadence(profile)}</dd>
                </div>
                <div>
                  <dt>{t("profiles.context")}</dt>
                  <dd>
                    {t("profiles.contextValue", {
                      count: profile.pipeline_config.context_utterances,
                    })}
                  </dd>
                </div>
              </dl>

              {!profile.available ? (
                <div className="profile-missing">
                  <strong>{t("profiles.unavailable")}</strong>
                  <ul>
                    {profile.missing.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <footer className="profile-foot">
                <span className="muted small">{profile.tags.join(" · ")}</span>
                <button
                  type="button"
                  className={`button ${profile.available ? "primary" : "ghost"}`}
                  onClick={() => void start(profile)}
                  disabled={starting !== null}
                >
                  {starting === profile.id
                    ? t("sessions.creating")
                    : profile.available
                      ? t("profiles.start")
                      : t("profiles.startDegraded")}
                </button>
              </footer>
            </article>
          );
        })}
      </div>
    </div>
  );
}
