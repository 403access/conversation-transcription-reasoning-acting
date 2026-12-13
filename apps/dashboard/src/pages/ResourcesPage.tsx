import { useEffect, useMemo, useState } from "react";
import { Icon } from "../components/Icon";
import { ModelSelect } from "../components/ModelSelect";
import { api } from "../lib/api";
import { formatBytes } from "../lib/format";
import { useI18n, type TranslationKey } from "../lib/i18n";
import type {
  EstimateResource,
  ProfileInfo,
  SystemResponse,
  SystemResources,
} from "../lib/protocol";

type FormState = {
  preset: string;
  mode: "real" | "mock";
  asrModel: string;
  asrLanguage: string | null;
  llmModel: string;
  reasoningEnabled: boolean;
  numCtx: number;
  ttsEnabled: boolean;
  sessions: number;
  recordingHours: number;
};

const CONTEXT_CHOICES = [2048, 4096, 8192, 16384, 32768];
const SHERPA_MODEL = "parakeet-tdt-0.6b-v3";

function ratioTone(ratio: number | null | undefined): "ok" | "warn" | "danger" {
  if (ratio === null || ratio === undefined) return "ok";
  if (ratio > 1) return "danger";
  if (ratio >= 0.7) return "warn";
  return "ok";
}

function clampPercent(ratio: number | null | undefined): number {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return 0;
  return Math.min(100, Math.max(0, Math.round(ratio * 100)));
}

export function ResourcesPage() {
  const { t, lang } = useI18n();
  const [data, setData] = useState<SystemResponse | null>(null);
  const [profiles, setProfiles] = useState<ProfileInfo[]>([]);
  const [form, setForm] = useState<FormState | null>(null);
  const [estimate, setEstimate] = useState<EstimateResource | null>(null);
  const [liveSystem, setLiveSystem] = useState<SystemResources | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [estimating, setEstimating] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([api.system(), api.profiles()])
      .then(([system, profileData]) => {
        if (cancelled) return;
        setData(system);
        setProfiles(profileData.profiles);
        setForm({
          preset: "",
          mode: "real",
          asrModel: system.defaults.asr_model,
          asrLanguage: null,
          llmModel: system.defaults.llm_model,
          reasoningEnabled: true,
          numCtx: system.defaults.num_ctx,
          ttsEnabled: system.defaults.tts_engine !== "mock",
          sessions: 1,
          recordingHours: 0,
        });
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : t("resources.error"));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [t]);

  useEffect(() => {
    if (!data || !form) return;
    let cancelled = false;
    setEstimating(true);
    const engine =
      form.mode === "mock"
        ? "mock"
        : form.asrModel === SHERPA_MODEL
          ? "sherpa-onnx"
          : "auto";
    api
      .estimate({
        asr_engine: engine,
        asr_model: form.mode === "mock" ? "mock-asr-1" : form.asrModel,
        llm_engine: engine,
        llm_model: form.mode === "mock" ? "mock-reasoner-1" : form.llmModel,
        reasoning_enabled: form.reasoningEnabled,
        num_ctx: form.numCtx,
        tts_engine: form.mode === "mock" || !form.ttsEnabled ? "mock" : "auto",
        sessions: form.sessions,
        recording_hours: form.recordingHours,
      })
      .then((response) => {
        if (cancelled) return;
        setEstimate(response.estimate);
        setLiveSystem(response.system);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : t("resources.calc.failed"));
        }
      })
      .finally(() => {
        if (!cancelled) setEstimating(false);
      });
    return () => {
      cancelled = true;
    };
  }, [data, form, t]);

  const system = liveSystem ?? data?.system ?? null;
  const asrModels = data?.catalog.asr_models ?? [];
  const llmModels = data?.catalog.llm_models ?? [];
  const languages = data?.catalog.asr_languages ?? [];
  const llmOptions = useMemo(
    () =>
      Array.from(
        new Set([
          ...llmModels.map((model) => model.id),
          ...(data?.effective.ollama_models ?? []),
        ]),
      ),
    [llmModels, data?.effective.ollama_models],
  );

  const presetOptions = useMemo(
    () =>
      profiles.map((profile) => ({
        id: profile.id,
        label: lang === "de" ? profile.name_de : profile.name,
        profile,
      })),
    [profiles, lang],
  );

  const update = (patch: Partial<FormState>) => {
    setForm((current) =>
      current ? { ...current, ...patch, preset: patch.preset ?? "" } : current,
    );
  };

  const choosePreset = (id: string) => {
    if (!data) return;
    if (!id) {
      update({ preset: "" });
      return;
    }
    const profile = profiles.find((item) => item.id === id);
    if (!profile) return;
    setForm({
      preset: id,
      mode: profile.stack.asr_engine === "mock" ? "mock" : "real",
      asrModel: profile.stack.asr_model.startsWith("mock")
        ? data.defaults.asr_model
        : profile.stack.asr_model,
      asrLanguage: profile.stack.asr_language,
      llmModel: profile.stack.llm_model.startsWith("mock")
        ? data.defaults.llm_model
        : profile.stack.llm_model,
      reasoningEnabled: profile.pipeline_config.reasoning_enabled,
      numCtx: data.defaults.num_ctx,
      ttsEnabled: data.defaults.tts_engine !== "mock",
      sessions: 1,
      recordingHours: 0,
    });
  };

  const verdictKey = (verdict: EstimateResource["verdict"]) =>
    `resources.verdict.${verdict}` as TranslationKey;
  const diskUsedRatio =
    estimate && estimate.disk.free
      ? estimate.disk.needed_now / estimate.disk.free
      : null;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">{t("resources.eyebrow")}</span>
          <h1>{t("resources.title")}</h1>
          <p className="lede">{t("resources.lede")}</p>
        </div>
      </header>

      {error ? (
        <div className="banner banner-error">
          <Icon name="alert" />
          <div>
            <strong>{t("resources.error")}</strong>
            <span>{error}</span>
          </div>
        </div>
      ) : null}

      <section className="panel">
        <header className="panel-head">
          <div>
            <h2>{t("resources.system.title")}</h2>
            <p>{t("resources.system.subtitle")}</p>
          </div>
          <span className="badge badge-muted">
            {system ? `${system.platform} · ${system.machine}` : "…"}
          </span>
        </header>
        <div className="panel-body">
          <div className="system-grid">
            <div className="system-card">
              <div className="system-card-head">
                <span className="system-icon">
                  <Icon name="cpu" size={16} />
                </span>
                <span className="system-label">{t("resources.cpu")}</span>
              </div>
              <strong>{system?.cpu.name ?? t("resources.unknown")}</strong>
              <span className="muted small">
                {t("resources.cores", { count: system?.cpu.count ?? "—" })}
              </span>
            </div>
            <div className="system-card">
              <div className="system-card-head">
                <span className="system-icon">
                  <Icon name="memory" size={16} />
                </span>
                <span className="system-label">{t("resources.memory")}</span>
              </div>
              <strong>{formatBytes(system?.memory.total, lang)}</strong>
              <span className="muted small">
                {t("resources.availableOf", {
                  available: formatBytes(system?.memory.available, lang),
                  total: formatBytes(system?.memory.total, lang),
                })}
              </span>
            </div>
            <div className="system-card">
              <div className="system-card-head">
                <span className="system-icon">
                  <Icon name="disk" size={16} />
                </span>
                <span className="system-label">{t("resources.disk")}</span>
              </div>
              <strong>{formatBytes(system?.disk.free, lang)}</strong>
              <span className="muted small">
                {t("resources.freeOf", {
                  free: formatBytes(system?.disk.free, lang),
                  total: formatBytes(system?.disk.total, lang),
                })}
              </span>
            </div>
            <div className="system-card">
              <div className="system-card-head">
                <span className="system-icon">
                  <Icon name="gpu" size={16} />
                </span>
                <span className="system-label">{t("resources.gpu")}</span>
              </div>
              <strong>{system?.gpu.name ?? t("resources.gpuNone")}</strong>
              <span className="muted small">
                {!system?.gpu.name
                  ? t("resources.gpuNone")
                  : system.gpu.unified
                    ? t("resources.gpuUnified", {
                        name: system.gpu.backend.toUpperCase(),
                      })
                    : t("resources.gpuDiscrete", {
                        name: system.gpu.backend.toUpperCase(),
                        memory: formatBytes(system.gpu.memory, lang),
                      })}
              </span>
            </div>
          </div>
        </div>
      </section>

      <div className="calculator-grid">
        <section className="panel">
          <header className="panel-head">
            <div>
              <h2>{t("resources.calc.title")}</h2>
              <p>{t("resources.calc.subtitle")}</p>
            </div>
          </header>
          <div className="panel-body">
            {form ? (
              <div className="calc-form">
                <label className="field">
                  <span>{t("resources.calc.preset")}</span>
                  <select
                    value={form.preset}
                    onChange={(event) => choosePreset(event.target.value)}
                  >
                    <option value="">{t("resources.calc.presetNone")}</option>
                    {presetOptions.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                  <small className="muted">{t("resources.calc.presetHint")}</small>
                </label>

                <label className="field">
                  <span>{t("resources.calc.mode")}</span>
                  <select
                    value={form.mode}
                    onChange={(event) =>
                      update({ mode: event.target.value === "mock" ? "mock" : "real" })
                    }
                  >
                    <option value="real">{t("resources.calc.modeReal")}</option>
                    <option value="mock">{t("resources.calc.modeMock")}</option>
                  </select>
                </label>

                <label className="field">
                  <span>{t("resources.calc.sttModel")}</span>
                  <select
                    value={form.asrModel}
                    onChange={(event) => update({ asrModel: event.target.value })}
                    disabled={form.mode === "mock"}
                  >
                    {asrModels.map((model) => (
                      <option key={model.id} value={model.id}>
                        {model.id}
                        {model.engine === "sherpa-onnx" ? " · sherpa-onnx" : ""} ·{" "}
                        {formatBytes(model.disk_bytes, lang)}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="field">
                  <span>{t("resources.calc.language")}</span>
                  <select
                    value={form.asrLanguage ?? ""}
                    onChange={(event) =>
                      update({ asrLanguage: event.target.value || null })
                    }
                    disabled={form.mode === "mock"}
                  >
                    {languages.map((language) => (
                      <option key={language ?? "auto"} value={language ?? ""}>
                        {language ? language.toUpperCase() : t("profiles.languageAuto")}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="field">
                  <span>{t("resources.calc.context")}</span>
                  <select
                    value={form.numCtx}
                    onChange={(event) => update({ numCtx: Number(event.target.value) })}
                    disabled={form.mode === "mock" || !form.reasoningEnabled}
                  >
                    {CONTEXT_CHOICES.map((value) => (
                      <option key={value} value={value}>
                        {t("resources.calc.contextValue", { count: value })}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="field">
                  <span>{t("resources.calc.sessions")}</span>
                  <input
                    type="number"
                    min="1"
                    max="64"
                    value={form.sessions}
                    onChange={(event) =>
                      update({
                        sessions: Math.max(1, Math.min(64, Number(event.target.value) || 1)),
                      })
                    }
                  />
                </label>

                <label className="field">
                  <span>{t("resources.calc.recordingHours")}</span>
                  <input
                    type="number"
                    min="0"
                    max="720"
                    step="1"
                    value={form.recordingHours}
                    onChange={(event) =>
                      update({
                        recordingHours: Math.max(
                          0,
                          Math.min(720, Number(event.target.value) || 0),
                        ),
                      })
                    }
                  />
                </label>

                <label className="field">
                  <span>{t("resources.calc.llmModel")}</span>
                  <ModelSelect
                    value={form.llmModel}
                    options={llmOptions}
                    onChange={(llmModel) => update({ llmModel })}
                    disabled={form.mode === "mock" || !form.reasoningEnabled}
                    placeholder="llama3.2:3b"
                    label={t("resources.calc.llmModel")}
                    customLabel={t("common.customModel")}
                    customHint={t("common.customModelHint")}
                  />
                </label>

                <div className="field field-checks">
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={form.reasoningEnabled}
                      onChange={(event) =>
                        update({ reasoningEnabled: event.target.checked })
                      }
                      disabled={form.mode === "mock"}
                    />
                    <span>{t("resources.calc.reasoningOn")}</span>
                  </label>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={form.ttsEnabled}
                      onChange={(event) => update({ ttsEnabled: event.target.checked })}
                      disabled={form.mode === "mock"}
                    />
                    <span>{t("resources.calc.ttsOn")}</span>
                  </label>
                </div>
              </div>
            ) : (
              <p className="muted">{t("resources.calculating")}</p>
            )}
          </div>
        </section>

        <section className={`panel resource-result ${estimate ? `is-${estimate.verdict}` : ""}`}>
          <header className="panel-head">
            <div>
              <h2>{t("resources.have")}</h2>
              <p>{t("resources.notes")}</p>
            </div>
            {estimating ? <span className="muted small">{t("resources.calculating")}</span> : null}
          </header>
          <div className="panel-body">
            {estimate ? (
              <>
                <div className={`verdict verdict-${estimate.verdict}`}>
                  <span className="verdict-dot" />
                  <div>
                    <strong>{t(verdictKey(estimate.verdict))}</strong>
                    <p>{t(`resources.verdict.${estimate.verdict}Body` as TranslationKey)}</p>
                  </div>
                </div>

                <div className="resource-meters">
                  <div className="meter-block">
                    <div className="meter-head">
                      <strong>{t("resources.ramNeed")}</strong>
                      <span>
                        {formatBytes(estimate.ram.required, lang)} /{" "}
                        {formatBytes(estimate.ram.available, lang)}
                      </span>
                    </div>
                    <div className="meter">
                      <span
                        className={`meter-fill tone-${ratioTone(estimate.ram.ratio_available)}`}
                        style={{ width: `${clampPercent(estimate.ram.ratio_available)}%` }}
                      />
                    </div>
                    <span className="muted small">
                      {t("resources.ramBar", {
                        required: formatBytes(estimate.ram.required, lang),
                        available: formatBytes(estimate.ram.available, lang),
                      })}
                    </span>
                  </div>

                  <div className="meter-block">
                    <div className="meter-head">
                      <strong>{t("resources.diskNeed")}</strong>
                      <span>
                        {formatBytes(estimate.disk.needed_now, lang)} /{" "}
                        {formatBytes(estimate.disk.free, lang)}
                      </span>
                    </div>
                    <div className="meter">
                      <span
                        className={`meter-fill tone-${ratioTone(diskUsedRatio)}`}
                        style={{ width: `${clampPercent(diskUsedRatio)}%` }}
                      />
                    </div>
                    <span className="muted small">
                      {t("resources.diskBar", {
                        required: formatBytes(estimate.disk.needed_now, lang),
                        free: formatBytes(estimate.disk.free, lang),
                      })}
                    </span>
                  </div>
                </div>

                <div className="resource-facts">
                  <div>
                    <span>{t("resources.cpu")}</span>
                    <strong>
                      {estimate.cpu.cores} / {estimate.cpu.required_cores}
                    </strong>
                  </div>
                  <div>
                    <span>{t("resources.memory")}</span>
                    <strong>{formatBytes(estimate.ram.required, lang)}</strong>
                  </div>
                  <div>
                    <span>{t("resources.machineTotal")}</span>
                    <strong>{formatBytes(estimate.ram.machine_required, lang)}</strong>
                  </div>
                  {estimate.disk.recording_bytes > 0 ? (
                    <div>
                      <span>{t("resources.recordings")}</span>
                      <strong>{formatBytes(estimate.disk.recording_bytes, lang)}</strong>
                    </div>
                  ) : null}
                  <div>
                    <span>{t("resources.gpu")}</span>
                    <strong>{estimate.gpu.name ?? t("resources.gpuNone")}</strong>
                  </div>
                  <div>
                    <span>{t("resources.calc.context")}</span>
                    <strong>{estimate.num_ctx.toLocaleString(lang === "de" ? "de-DE" : "en-GB")}</strong>
                  </div>
                </div>

                {estimate.warnings.length ? (
                  <ul className="resource-warnings">
                    {estimate.warnings.map((warning) => (
                      <li key={warning}>
                        <Icon name="alert" size={14} />
                        <span>{t(`resources.warn.${warning}` as TranslationKey)}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}

                <div className="subhead">{t("resources.breakdown")}</div>
                <div className="table-wrap">
                  <table className="resource-table">
                    <thead>
                      <tr>
                        <th>{t("resources.component")}</th>
                        <th>{t("resources.model")}</th>
                        <th>{t("resources.ram")}</th>
                        <th>{t("resources.colDisk")}</th>
                        <th>{t("resources.status")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {estimate.components.map((component) => (
                        <tr key={component.id}>
                          <td>{t(`resources.component.${component.id}` as TranslationKey)}</td>
                          <td>
                            <code>{component.model ?? "—"}</code>
                          </td>
                          <td>{formatBytes(component.ram_bytes, lang)}</td>
                          <td>
                            {component.disk_bytes
                              ? component.installed
                                ? t("resources.installed")
                                : t("resources.toDownload", {
                                    size: formatBytes(
                                      component.download_bytes ?? component.disk_bytes,
                                      lang,
                                    ),
                                  })
                              : t("resources.noDownload")}
                          </td>
                          <td>
                            <span
                              className={`badge ${
                                component.installed ? "badge-live" : "badge-muted"
                              }`}
                            >
                              {component.installed
                                ? t("resources.installed")
                                : t("resources.toDownload", {
                                    size: formatBytes(component.disk_bytes, lang),
                                  })}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <p className="muted">{t("resources.empty")}</p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
