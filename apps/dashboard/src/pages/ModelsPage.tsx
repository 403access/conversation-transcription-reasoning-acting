import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { EngineBadge } from "../components/Badges";
import { Icon } from "../components/Icon";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import type { ModelsResponse } from "../lib/protocol";

export function ModelsPage() {
  const { t } = useI18n();
  const [models, setModels] = useState<ModelsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setModels(await api.models());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("sessions.coreDown.title"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const installed = models?.ollama_models ?? [];
  const suggestions = (models?.llm_suggestions ?? []).filter(
    (model) => !installed.includes(model),
  );
  const voices = models?.tts.voices ?? [];

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">{t("models.eyebrow")}</span>
          <h1>{t("models.title")}</h1>
          <p className="lede">{t("models.lede")}</p>
        </div>
        <div className="page-actions">
          <button
            type="button"
            className="button ghost"
            onClick={() => void load()}
            disabled={loading}
          >
            <Icon name="sparkles" />
            {t("models.refresh")}
          </button>
          <Link className="button ghost" to="/settings">
            <Icon name="settings" />
            {t("nav.runtime")}
          </Link>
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

      {models === null ? (
        error ? null : (
          <div className="panel">
            <div className="panel-body model-loading">{t("models.loading")}</div>
          </div>
        )
      ) : (
        <>
          <div className="model-stats">
            <div className="model-stat">
              <strong>{models.asr_models.length}</strong>
              <span>{t("models.stat.stt")}</span>
            </div>
            <div className="model-stat">
              <strong>{installed.length}</strong>
              <span>{t("models.stat.llm")}</span>
            </div>
            <div className="model-stat">
              <strong>{voices.length}</strong>
              <span>{t("models.stat.voices")}</span>
            </div>
          </div>

          <div className="model-groups">
            <section className="panel model-panel">
              <header className="panel-head">
                <div>
                  <h2>{t("models.stt.title")}</h2>
                  <p>{t("models.stt.subtitle")}</p>
                </div>
                <EngineBadge label={t("common.stt")} engine={models.asr} />
              </header>
              <div className="panel-body">
                <ul className="model-list">
                  {models.asr_models.map((model) => {
                    const active = models.asr.model === model;
                    return (
                      <li key={model} className={`model-row${active ? " is-active" : ""}`}>
                        <div className="model-row-main">
                          <code>{model}</code>
                          <span className="model-row-hint">
                            {model.endsWith(".en")
                              ? t("models.englishOnly")
                              : t("models.multilingual")}
                          </span>
                        </div>
                        <span className="model-tags">
                          {active ? (
                            <span className="badge badge-live">{t("models.active")}</span>
                          ) : null}
                        </span>
                      </li>
                    );
                  })}
                </ul>

                <div className="model-subhead">
                  <span className="subhead">{t("models.languages")}</span>
                  <span className="model-count">{models.asr_languages.length}</span>
                </div>
                <div className="model-chips">
                  {models.asr_languages.map((language) => (
                    <span className="model-chip" key={language ?? "auto"}>
                      {language ? language.toUpperCase() : t("common.auto")}
                    </span>
                  ))}
                </div>
              </div>
            </section>

            <section className="panel model-panel">
              <header className="panel-head">
                <div>
                  <h2>{t("models.llm.title")}</h2>
                  <p>{t("models.llm.subtitle")}</p>
                </div>
                <EngineBadge label={t("common.llm")} engine={models.llm} />
              </header>
              <div className="panel-body">
                <div className="model-subhead">
                  <span className="subhead">{t("models.installed")}</span>
                  <span className="model-count">{installed.length}</span>
                </div>
                {installed.length ? (
                  <ul className="model-list">
                    {installed.map((model) => {
                      const active = models.llm.model === model;
                      return (
                        <li key={model} className={`model-row${active ? " is-active" : ""}`}>
                          <div className="model-row-main">
                            <code>{model}</code>
                          </div>
                          <span className="model-tags">
                            {active ? (
                              <span className="badge badge-live">{t("models.active")}</span>
                            ) : (
                              <span className="badge badge-muted">{t("models.installed")}</span>
                            )}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="model-empty">{t("models.llm.noneInstalled")}</p>
                )}

                <div className="model-subhead">
                  <span className="subhead">{t("models.suggested")}</span>
                  <span className="model-count">{suggestions.length}</span>
                </div>
                {suggestions.length ? (
                  <ul className="model-list">
                    {suggestions.map((model) => (
                      <li key={model} className="model-row">
                        <div className="model-row-main">
                          <code>{model}</code>
                          <span className="model-row-hint">
                            {t("models.llm.pull", { model })}
                          </span>
                        </div>
                        <span className="model-tags">
                          <span className="badge badge-muted">{t("models.suggested")}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="model-empty">{t("models.none")}</p>
                )}
              </div>
            </section>

            <section className="panel model-panel">
              <header className="panel-head">
                <div>
                  <h2>{t("models.tts.title")}</h2>
                  <p>{t("models.tts.subtitle")}</p>
                </div>
                <EngineBadge label={t("common.tts")} engine={models.tts} />
              </header>
              <div className="panel-body">
                <div className="model-subhead">
                  <span className="subhead">{t("models.voices")}</span>
                  <span className="model-count">{voices.length}</span>
                </div>
                {voices.length ? (
                  <ul className="model-list is-scroll">
                    {voices.map((voice) => (
                      <li key={voice.name} className="model-row">
                        <div className="model-row-main">
                          <code>{voice.name}</code>
                        </div>
                        <span className="model-tags">
                          <span className="badge badge-muted">
                            {voice.language ?? t("runtime.voiceDefault")}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="model-empty">{t("models.tts.empty")}</p>
                )}

                <div className="model-subhead">
                  <span className="subhead">{t("models.tts.engines")}</span>
                  <span className="model-count">{models.tts_engines.length}</span>
                </div>
                <div className="model-chips">
                  {models.tts_engines.map((engine) => (
                    <span className="model-chip" key={engine}>
                      {engine}
                    </span>
                  ))}
                </div>
              </div>
            </section>
          </div>

          {models.notes.length ? (
            <div className="banner banner-info">
              <Icon name="wave" />
              <div>
                <strong>{t("runtime.engineNotes")}</strong>
                <span>{models.notes.join(" · ")}</span>
              </div>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
