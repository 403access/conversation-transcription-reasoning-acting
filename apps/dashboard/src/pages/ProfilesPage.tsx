import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Icon } from "../components/Icon";
import { ModelSelect } from "../components/ModelSelect";
import { api } from "../lib/api";
import { formatBytes } from "../lib/format";
import { useI18n, type TranslationKey } from "../lib/i18n";
import type {
  EstimateResource,
  PipelineMode,
  ProfileCreatePayload,
  ProfileInfo,
  ProfilesResponse,
} from "../lib/protocol";

function pipelineLabel(mode: PipelineMode, t: (key: TranslationKey) => string): string {
  return t(`pipeline.${mode}` as TranslationKey);
}

function pipelineHint(mode: PipelineMode, t: (key: TranslationKey) => string): string {
  return t(`pipeline.${mode}.hint` as TranslationKey);
}

type FormState = ProfileCreatePayload & { mode: "real" | "mock" };

const EMPTY_FORM: FormState = {
  id: "",
  name: "",
  tagline: "",
  description: "",
  pipeline: "realtime",
  asr_engine: "auto",
  asr_model: "base",
  asr_language: null,
  llm_engine: "auto",
  llm_model: "llama3.2:3b",
  reasoning_enabled: true,
  auto_reason: true,
  reason_every: 1,
  reason_debounce_ms: 1500,
  context_utterances: 8,
  mode: "real",
};

const ASR_CHOICES = ["tiny", "base", "small", "medium", "large-v3", "large-v3-turbo", "tiny.en", "base.en"];
const LLM_CHOICES = [
  "granite4.2:3b",
  "qwen3.5:4b",
  "gemma4:e4b",
  "ministral-3:3b",
  "qwen3.5:2b",
  "granite4.2:8b",
  "qwen3.5:9b",
  "gemma4:12b",
  "ministral-3:8b",
  "llama3.2:3b",
  "gemma4:e4b-it-qat",
  "qwen2.5:7b",
  "gemma3:4b",
  "gemma3:12b",
];
const LANGUAGE_CHOICES: (string | null)[] = [null, "en", "de", "fr", "es", "it", "nl", "pl"];

function slug(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
}

function resourceBadge(
  resources: EstimateResource | undefined,
  t: (key: TranslationKey) => string,
): { label: string; tone: string } | null {
  if (!resources) return null;
  if (resources.verdict === "comfortable") {
    return { label: t("profiles.fits"), tone: "badge-live" };
  }
  if (resources.verdict === "tight") {
    return { label: t("profiles.tight"), tone: "badge-muted" };
  }
  return { label: t("profiles.wontFit"), tone: "badge-warn" };
}

export function ProfilesPage() {
  const navigate = useNavigate();
  const { t, lang } = useI18n();
  const [data, setData] = useState<ProfilesResponse | null>(null);
  const [llmOptions, setLlmOptions] = useState<string[]>(LLM_CHOICES);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [idTouched, setIdTouched] = useState(false);

  const load = async () => {
    const profiles = await api.profiles();
    setData(profiles);
  };

  useEffect(() => {
    Promise.all([api.profiles(), api.models()])
      .then(([profiles, models]) => {
        setData(profiles);
        setLlmOptions(
          Array.from(
            new Set([...models.llm_suggestions, ...(models.ollama_models ?? [])]),
          ),
        );
      })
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

  const updateForm = (patch: Partial<FormState>) => {
    setForm((current) => ({ ...current, ...patch }));
  };

  const onName = (value: string) => {
    updateForm({
      name: value,
      ...(idTouched ? {} : { id: slug(value) }),
    });
  };

  const saveProfile = async () => {
    setFormError(null);
    if (!form.name.trim() || !form.id.trim()) {
      setFormError(t("profiles.formError"));
      return;
    }
    setSaving(true);
    try {
      const mock = form.mode === "mock";
      await api.createProfile({
        id: form.id,
        name: form.name.trim(),
        tagline: form.tagline?.trim() || undefined,
        description: form.description?.trim() || undefined,
        pipeline: form.pipeline,
        asr_engine: mock ? "mock" : "auto",
        asr_model: mock ? "mock-asr-1" : form.asr_model,
        asr_language: form.asr_language,
        llm_engine: mock ? "mock" : "auto",
        llm_model: mock ? "mock-reasoner-1" : form.llm_model,
        reasoning_enabled: form.reasoning_enabled,
        auto_reason: form.auto_reason,
        reason_every: form.reason_every,
        reason_debounce_ms: form.reason_debounce_ms,
        context_utterances: form.context_utterances,
      });
      await load();
      setForm(EMPTY_FORM);
      setIdTouched(false);
      setShowForm(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : t("profiles.formError"));
    } finally {
      setSaving(false);
    }
  };

  const deleteProfile = async (profile: ProfileInfo) => {
    const name = lang === "de" ? profile.name_de : profile.name;
    if (!window.confirm(t("profiles.deleteConfirm", { name }))) return;
    setDeleting(profile.id);
    try {
      await api.deleteProfile(profile.id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("profiles.formError"));
    } finally {
      setDeleting(null);
    }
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
        <div className="page-actions">
          <Link className="button ghost" to="/resources">
            <Icon name="range" />
            {t("nav.resources")}
          </Link>
          <button
            type="button"
            className={`button ${showForm ? "ghost" : "primary"}`}
            onClick={() => {
              setShowForm((current) => !current);
              setFormError(null);
            }}
          >
            <Icon name={showForm ? "close" : "plus"} />
            {showForm ? t("profiles.cancel") : t("profiles.new")}
          </button>
        </div>
      </header>

      <div className={`profiles-layout ${showForm ? "has-sidebar" : ""}`}>
        {showForm ? (
          <aside className="profile-sidebar" aria-label={t("profiles.newTitle")}>
            <section className="panel profile-form-panel">
          <header className="panel-head">
            <div>
              <h2>{t("profiles.newTitle")}</h2>
              <p>{t("profiles.newHint")}</p>
            </div>
          </header>
          <div className="panel-body">
            <div className="profile-form">
              <label className="field">
                <span>{t("profiles.name")}</span>
                <input
                  value={form.name}
                  onChange={(event) => onName(event.target.value)}
                  placeholder="Interview Stack"
                  maxLength={60}
                />
              </label>
              <label className="field">
                <span>{t("profiles.id")}</span>
                <input
                  value={form.id}
                  onChange={(event) => {
                    setIdTouched(true);
                    updateForm({ id: slug(event.target.value) });
                  }}
                  placeholder="interview-stack"
                  maxLength={32}
                />
                <small className="muted">{t("profiles.idHint")}</small>
              </label>
              <label className="field">
                <span>{t("profiles.pipeline")}</span>
                <select
                  value={form.pipeline}
                  onChange={(event) => {
                    const pipeline = event.target.value as PipelineMode;
                    updateForm({
                      pipeline,
                      reasoning_enabled:
                        pipeline === "capture" ? false : form.reasoning_enabled,
                      auto_reason:
                        pipeline === "assist" || pipeline === "capture"
                          ? false
                          : true,
                      reason_every: pipeline === "digest" ? 4 : 1,
                    });
                  }}
                >
                  {(["realtime", "digest", "assist", "capture"] as PipelineMode[]).map(
                    (mode) => (
                      <option key={mode} value={mode}>
                        {pipelineLabel(mode, t)}
                      </option>
                    ),
                  )}
                </select>
              </label>
              <label className="field">
                <span>{t("profiles.engines")}</span>
                <select
                  value={form.mode}
                  onChange={(event) =>
                    updateForm({ mode: event.target.value === "mock" ? "mock" : "real" })
                  }
                >
                  <option value="real">{t("profiles.enginesAuto")}</option>
                  <option value="mock">{t("profiles.enginesMock")}</option>
                </select>
              </label>
              <label className="field">
                <span>{t("profiles.asrModel")}</span>
                <select
                  value={form.asr_model}
                  onChange={(event) => updateForm({ asr_model: event.target.value })}
                  disabled={form.mode === "mock"}
                >
                  {ASR_CHOICES.map((model) => (
                    <option key={model} value={model}>
                      {model}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>{t("profiles.language")}</span>
                <select
                  value={form.asr_language ?? ""}
                  onChange={(event) =>
                    updateForm({ asr_language: event.target.value || null })
                  }
                  disabled={form.mode === "mock"}
                >
                  {LANGUAGE_CHOICES.map((language) => (
                    <option key={language ?? "auto"} value={language ?? ""}>
                      {language ? language.toUpperCase() : t("profiles.languageAuto")}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>{t("profiles.llmModel")}</span>
                <ModelSelect
                  value={form.llm_model}
                  options={llmOptions}
                  onChange={(llm_model) => updateForm({ llm_model })}
                  disabled={form.mode === "mock" || !form.reasoning_enabled}
                  placeholder="llama3.2:3b"
                  label={t("profiles.llmModel")}
                  customLabel={t("common.customModel")}
                  customHint={t("common.customModelHint")}
                />
              </label>
              <label className="field">
                <span>{t("profiles.reasonEvery")}</span>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={form.reason_every}
                  onChange={(event) =>
                    updateForm({ reason_every: Number(event.target.value) || 1 })
                  }
                  disabled={!form.reasoning_enabled}
                />
              </label>
              <label className="field">
                <span>{t("profiles.context")}</span>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={form.context_utterances}
                  onChange={(event) =>
                    updateForm({ context_utterances: Number(event.target.value) || 1 })
                  }
                />
              </label>
              <label className="field">
                <span>{t("profiles.reasonDebounce")}</span>
                <input
                  type="number"
                  min={250}
                  max={15000}
                  step={50}
                  value={form.reason_debounce_ms}
                  onChange={(event) =>
                    updateForm({ reason_debounce_ms: Number(event.target.value) || 1500 })
                  }
                />
              </label>
              <label className="field field-wide">
                <span>{t("profiles.tagline")}</span>
                <input
                  value={form.tagline ?? ""}
                  onChange={(event) => updateForm({ tagline: event.target.value })}
                  maxLength={160}
                />
              </label>
              <label className="field field-wide">
                <span>{t("profiles.description")}</span>
                <textarea
                  value={form.description ?? ""}
                  onChange={(event) => updateForm({ description: event.target.value })}
                  rows={2}
                  maxLength={600}
                />
              </label>
              <label className="check-row field-wide">
                <input
                  type="checkbox"
                  checked={form.reasoning_enabled}
                  onChange={(event) =>
                    updateForm({ reasoning_enabled: event.target.checked })
                  }
                  disabled={form.mode === "mock" || form.pipeline === "capture"}
                />
                <span>{t("resources.calc.reasoningOn")}</span>
              </label>
            </div>

            {formError ? (
              <div className="banner banner-error">
                <Icon name="alert" />
                <div>
                  <strong>{t("profiles.formError")}</strong>
                  <span>{formError}</span>
                </div>
              </div>
            ) : null}

            <div className="profile-form-foot">
              <button
                type="button"
                className="button ghost"
                onClick={() => {
                  setShowForm(false);
                  setForm(EMPTY_FORM);
                  setIdTouched(false);
                  setFormError(null);
                }}
              >
                {t("profiles.cancel")}
              </button>
              <button
                type="button"
                className="button primary"
                onClick={() => void saveProfile()}
                disabled={saving}
              >
                <Icon name="plus" />
                {saving ? t("profiles.creating") : t("profiles.create")}
              </button>
            </div>
          </div>
            </section>
          </aside>
        ) : null}

        <div className="profiles-main">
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
          const resource = resourceBadge(profile.resources, t);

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
                <span className="profile-card-badges">
                  {profile.custom ? (
                    <span className="badge badge-muted">{t("profiles.custom")}</span>
                  ) : null}
                  {isDefault ? (
                    <span className="badge badge-live">{t("profiles.default")}</span>
                  ) : null}
                </span>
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

              {resource && profile.resources ? (
                <div
                  className="profile-resources"
                  title={
                    profile.resources.num_ctx
                      ? t("profiles.resourceHint", { context: profile.resources.num_ctx })
                      : undefined
                  }
                >
                  <span className={`badge ${resource.tone}`}>{resource.label}</span>
                  <span className="muted small">
                    {t("profiles.ram")} {formatBytes(profile.resources.ram.required, lang)}
                  </span>
                  <span className="muted small">
                    {t("profiles.download")}{" "}
                    {formatBytes(profile.resources.disk.download_required, lang)}
                  </span>
                </div>
              ) : null}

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
                <div className="profile-foot-actions">
                  {profile.custom ? (
                    <button
                      type="button"
                      className="icon-button danger"
                      title={t("profiles.deleteAria", { name })}
                      aria-label={t("profiles.deleteAria", { name })}
                      onClick={() => void deleteProfile(profile)}
                      disabled={deleting === profile.id}
                    >
                      <Icon name="trash" size={15} />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className={`button ${profile.available ? "primary" : "ghost"}`}
                    onClick={() => void start(profile)}
                    disabled={starting !== null || deleting === profile.id}
                  >
                    {starting === profile.id
                      ? t("sessions.creating")
                      : profile.available
                        ? t("profiles.start")
                        : t("profiles.startDegraded")}
                  </button>
                </div>
              </footer>
            </article>
          );
        })}
          </div>
        </div>
      </div>
    </div>
  );
}
