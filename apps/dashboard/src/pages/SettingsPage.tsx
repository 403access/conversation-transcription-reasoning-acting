import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { EngineBadge } from "../components/Badges";
import { Icon } from "../components/Icon";
import { api } from "../lib/api";
import { links } from "../lib/format";
import { useI18n, type TranslationKey } from "../lib/i18n";
import type { ModelsResponse } from "../lib/protocol";

const ENV_ROWS: [string, string, TranslationKey][] = [
  ["CTRA_PROFILE", "balanced", "env.profile"],
  ["CTRA_DATA_DIR", "./data", "env.dataDir"],
  ["CTRA_ASR_ENGINE", "auto", "env.asrEngine"],
  ["CTRA_ASR_MODEL", "base", "env.asrModel"],
  ["CTRA_ASR_LANGUAGE", "auto", "env.asrLanguage"],
  ["CTRA_LLM_ENGINE", "auto", "env.llmEngine"],
  ["CTRA_LLM_MODEL", "llama3.2:3b", "env.llmModel"],
  ["CTRA_LLM_NUM_CTX", "4096", "env.numCtx"],
  ["CTRA_OLLAMA_URL", "http://127.0.0.1:11434", "env.ollamaUrl"],
  ["CTRA_AUTO_REASON", "true", "env.autoReason"],
  ["CTRA_REASON_DEBOUNCE_MS", "1500", "env.debounce"],
  ["CTRA_VAD_THRESHOLD", "0.012", "env.vad"],
  ["CTRA_RECORD_AUDIO", "true", "env.recordAudio"],
  ["CTRA_TTS_ENGINE", "auto", "env.ttsEngine"],
  ["CTRA_TTS_VOICE", "", "env.ttsVoice"],
  ["CTRA_TTS_AUTO_SPEAK", "false", "env.ttsAutoSpeak"],
  ["CTRA_TTS_MAX_CHARS", "600", "env.ttsMaxChars"],
];

export function SettingsPage() {
  const { t } = useI18n();
  const [models, setModels] = useState<ModelsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .models()
      .then(setModels)
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : t("sessions.coreDown.title")),
      );
  }, [t]);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">{t("runtime.eyebrow")}</span>
          <h1>{t("runtime.title")}</h1>
          <p className="lede">{t("runtime.lede")}</p>
        </div>
        <div className="page-actions">
          <Link className="button ghost" to="/models">
            <Icon name="chip" />
            {t("nav.models")}
          </Link>
          <Link className="button ghost" to="/profiles">
            <Icon name="layers" />
            {t("nav.profiles")}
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

      <div className="runtime-grid">
        <section className="panel runtime-card">
          <header className="panel-head">
            <div>
              <h2>{t("runtime.stt.title")}</h2>
              <p>{t("runtime.stt.subtitle")}</p>
            </div>
            <EngineBadge label={t("common.stt")} engine={models?.asr} />
          </header>
          <div className="panel-body">
            <dl className="kv">
              <div>
                <dt>{t("runtime.activeEngine")}</dt>
                <dd>{models?.asr.engine ?? "…"}</dd>
              </div>
              <div>
                <dt>{t("runtime.model")}</dt>
                <dd>{models?.asr.model ?? "…"}</dd>
              </div>
              <div>
                <dt>{t("runtime.suggested")}</dt>
                <dd>{models?.asr_models.join(" · ") ?? "…"}</dd>
              </div>
            </dl>
            <p className="muted small">{t("runtime.sttHint")}</p>
          </div>
        </section>

        <section className="panel runtime-card">
          <header className="panel-head">
            <div>
              <h2>{t("runtime.llm.title")}</h2>
              <p>{t("runtime.llm.subtitle")}</p>
            </div>
            <EngineBadge label={t("common.llm")} engine={models?.llm} />
          </header>
          <div className="panel-body">
            <dl className="kv">
              <div>
                <dt>{t("runtime.activeEngine")}</dt>
                <dd>{models?.llm.engine ?? "…"}</dd>
              </div>
              <div>
                <dt>{t("runtime.model")}</dt>
                <dd>{models?.llm.model ?? "…"}</dd>
              </div>
              <div>
                <dt>{t("runtime.installed")}</dt>
                <dd>
                  {models?.ollama_models?.length
                    ? models.ollama_models.join(" · ")
                    : t("runtime.none")}
                </dd>
              </div>
            </dl>
            <p className="muted small">
              {t("runtime.llmHint", {
                models: models?.llm_suggestions.join(" · ") ?? "…",
              })}
            </p>
          </div>
        </section>

        <section className="panel runtime-card">
          <header className="panel-head">
            <div>
              <h2>{t("runtime.tts.title")}</h2>
              <p>{t("runtime.tts.subtitle")}</p>
            </div>
            <EngineBadge label={t("common.tts")} engine={models?.tts} />
          </header>
          <div className="panel-body">
            <dl className="kv">
              <div>
                <dt>{t("runtime.activeEngine")}</dt>
                <dd>{models?.tts.engine ?? "…"}</dd>
              </div>
              <div>
                <dt>{t("runtime.model")}</dt>
                <dd>{models?.tts.model ?? "…"}</dd>
              </div>
              <div>
                <dt>{t("runtime.voices")}</dt>
                <dd>
                  {models?.tts.voices.length
                    ? `${models.tts.voices.length} · ${models.tts.voices
                        .slice(0, 3)
                        .map((voice) => voice.name)
                        .join(" · ")}${
                        models.tts.voices.length > 3
                          ? ` +${models.tts.voices.length - 3}`
                          : ""
                      }`
                    : t("runtime.none")}
                </dd>
              </div>
            </dl>
            <p className="muted small">{t("runtime.ttsHint")}</p>
          </div>
        </section>
      </div>

      {models?.notes.length ? (
        <div className="banner banner-info">
          <Icon name="wave" />
          <div>
            <strong>{t("runtime.engineNotes")}</strong>
            <span>{models.notes.join(" · ")}</span>
          </div>
        </div>
      ) : null}

      <section className="panel">
        <header className="panel-head">
          <div>
            <h2>{t("runtime.config.title")}</h2>
            <p>{t("runtime.config.subtitle")}</p>
          </div>
          <a className="text-link" href={links.docs} target="_blank" rel="noreferrer">
            {t("runtime.docs")} <Icon name="external" size={13} />
          </a>
        </header>
        <div className="panel-body">
          <div className="table-wrap">
            <table className="config-table">
              <thead>
                <tr>
                  <th>{t("table.variable")}</th>
                  <th>{t("table.default")}</th>
                  <th>{t("table.purpose")}</th>
                </tr>
              </thead>
              <tbody>
                {ENV_ROWS.map(([name, fallback, purpose]) => (
                  <tr key={name}>
                    <td>
                      <code>{name}</code>
                    </td>
                    <td>
                      <code>{fallback}</code>
                    </td>
                    <td>{t(purpose)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}
