import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import type { Engines, SessionSettings } from "../lib/protocol";
import { EngineBadge } from "./Badges";
import { Icon } from "./Icon";

const LANGUAGES: { value: string; label: string }[] = [
  { value: "de", label: "Deutsch" },
  { value: "en", label: "English" },
  { value: "fr", label: "Français" },
  { value: "es", label: "Español" },
  { value: "it", label: "Italiano" },
  { value: "nl", label: "Nederlands" },
  { value: "pl", label: "Polski" },
];

const ASR_MODELS = ["tiny", "base", "small", "medium", "large-v3", "large-v3-turbo", "tiny.en", "base.en"];
const SHERPA_MODEL = "parakeet-tdt-0.6b-v3";

export function SettingsPanel({
  settings,
  engines,
  onApply,
  onClose,
}: {
  settings: SessionSettings;
  engines: Engines | null;
  onApply: (settings: SessionSettings) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<SessionSettings>(settings);
  const [suggestedModels, setSuggestedModels] = useState<string[]>([]);
  const [asrEngines, setAsrEngines] = useState<string[]>([
    "auto",
    "faster-whisper",
    "sherpa-onnx",
    "apple-speech",
    "mock",
  ]);
  const [asrModelOptions, setAsrModelOptions] = useState<Record<string, string[]>>({});
  const [asrAvailable, setAsrAvailable] = useState<string[]>([]);
  const [ensembleChoices, setEnsembleChoices] = useState<string[]>(ASR_MODELS);
  useEffect(() => setDraft(settings), [settings]);

  useEffect(() => {
    let alive = true;
    api
      .models()
      .then((data) => {
        if (!alive) return;
        setSuggestedModels(data.llm_suggestions);
        if (data.asr_engines?.length) setAsrEngines(data.asr_engines);
        setAsrModelOptions(data.asr_model_options ?? {});
        setAsrAvailable(data.asr.available ?? data.asr_engines ?? []);
        setEnsembleChoices(data.asr_eval_models ?? data.asr_models ?? ASR_MODELS);
      })
      .catch(() => {
        /* the runtime still works with whatever Ollama reports */
      });
    return () => {
      alive = false;
    };
  }, []);

  const installedModels = Array.from(new Set(engines?.ollama_models ?? []));
  const otherModels = Array.from(
    new Set([settings.llm_model, draft.llm_model, ...suggestedModels].filter(Boolean)),
  ).filter((model) => !installedModels.includes(model));

  const update = <K extends keyof SessionSettings>(key: K, value: SessionSettings[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));

  return (
    <section className="panel settings-panel">
      <header className="panel-head">
        <div>
          <h2>{t("settings.title")}</h2>
          <p>
            {t("settings.subtitle")} · {t("settings.profile")}: {settings.profile}
          </p>
        </div>
        <button
          type="button"
          className="icon-button"
          onClick={onClose}
          aria-label={t("common.close")}
        >
          <Icon name="close" size={16} />
        </button>
      </header>
      <form
        className="settings-form"
        onSubmit={(event) => {
          event.preventDefault();
          onApply(draft);
          onClose();
        }}
      >
        <label className="field">
          <span>{t("settings.reasoningModel")}</span>
          <select
            value={draft.llm_model}
            onChange={(event) => update("llm_model", event.target.value)}
          >
            {installedModels.length ? (
              <optgroup label={t("models.installed")}>
                {installedModels.map((model) => (
                  <option key={model} value={model}>
                    {model}
                  </option>
                ))}
              </optgroup>
            ) : null}
            {otherModels.length ? (
              <optgroup label={t("models.suggested")}>
                {otherModels.map((model) => (
                  <option key={model} value={model}>
                    {model}
                  </option>
                ))}
              </optgroup>
            ) : null}
          </select>
          <em>{t("settings.modelHint")}</em>
        </label>

        <label className="field">
          <span>{t("settings.thinking")}</span>
          <select
            value={draft.llm_think ?? "off"}
            onChange={(event) =>
              update("llm_think", event.target.value as SessionSettings["llm_think"])
            }
            disabled={!draft.reasoning_enabled}
          >
            {(["off", "low", "medium", "high"] as const).map((level) => (
              <option key={level} value={level}>
                {t(`settings.thinking.${level}` as "settings.thinking.off")}
              </option>
            ))}
          </select>
          <em>{t("settings.thinkingHint")}</em>
        </label>

        <div className="field-row">
          <label className="field">
            <span>{t("settings.asrEngine")}</span>
            <select
              value={draft.asr_engine}
              onChange={(event) => {
                const engine = event.target.value as SessionSettings["asr_engine"];
                const options =
                  asrModelOptions[engine] ??
                  (engine === "sherpa-onnx" ? [SHERPA_MODEL] : ASR_MODELS);
                setDraft((current) => ({
                  ...current,
                  asr_engine: engine,
                  asr_model: options.includes(current.asr_model)
                    ? current.asr_model
                    : (options[0] ?? current.asr_model),
                }));
              }}
            >
              {asrEngines.map((engine) => (
                <option
                  key={engine}
                  value={engine}
                  disabled={engine !== "auto" && !asrAvailable.includes(engine)}
                >
                  {engine}
                  {engine !== "auto" && !asrAvailable.includes(engine)
                    ? ` · ${t("settings.asrUnavailable")}`
                    : ""}
                </option>
              ))}
            </select>
            <em>
              {draft.asr_engine === "sherpa-onnx"
                ? t("settings.asrSherpaHint")
                : draft.asr_engine === "apple-speech"
                  ? t("settings.asrAppleHint")
                  : t("settings.asrEngineHint")}
            </em>
          </label>
          <label className="field">
            <span>{t("settings.asrModel")}</span>
            <select
              value={draft.asr_model}
              onChange={(event) => update("asr_model", event.target.value)}
              disabled={draft.asr_engine === "sherpa-onnx"}
            >
              {(asrModelOptions[draft.asr_engine] ?? ASR_MODELS).map((model) => (
                <option key={model} value={model}>
                  {model}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{t("settings.language")}</span>
            <select
              value={draft.asr_language ?? "auto"}
              onChange={(event) =>
                update("asr_language", event.target.value === "auto" ? null : event.target.value)
              }
            >
              <option value="auto">{t("common.auto")}</option>
              {LANGUAGES.map((language) => (
                <option key={language.value} value={language.value}>
                  {language.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{t("settings.audioChunk")}</span>
            <input
              type="number"
              min={10}
              max={1000}
              step={10}
              value={draft.audio_chunk_ms}
              onChange={(event) =>
                update("audio_chunk_ms", Number(event.target.value) || 100)
              }
            />
            <em>{t("settings.audioChunkHint")}</em>
          </label>
        </div>

        {draft.asr_model.endsWith(".en") ? (
          <p className="field-warning">{t("settings.englishOnly")}</p>
        ) : null}
        <div className="field">
          <span>{t("settings.ensemble")}</span>
          <div className="ensemble-options">
            {ensembleChoices
              .filter((model) => model !== draft.asr_model)
              .map((model) => {
                const active = (draft.asr_ensemble ?? []).includes(model);
                return (
                  <label key={model} className="checkbox ensemble-option">
                    <input
                      type="checkbox"
                      checked={active}
                      onChange={(event) => {
                        const current = draft.asr_ensemble ?? [];
                        update(
                          "asr_ensemble",
                          event.target.checked
                            ? [...current.filter((item) => item !== model), model]
                            : current.filter((item) => item !== model),
                        );
                      }}
                    />
                    <span>{model}</span>
                  </label>
                );
              })}
          </div>
          <em>{t("settings.ensembleHint")}</em>
        </div>


        <label className="checkbox">
          <input
            type="checkbox"
            checked={draft.reasoning_enabled}
            onChange={(event) => update("reasoning_enabled", event.target.checked)}
          />
          <span>{t("settings.reasoningEnabled")}</span>
        </label>

        {!draft.reasoning_enabled ? (
          <p className="field-warning">{t("settings.reasoningDisabled")}</p>
        ) : null}

        <div className="field-row">
          <label className="field">
            <span>{t("settings.debounce")}</span>
            <input
              type="number"
              min={250}
              max={15000}
              step={50}
              value={draft.reason_debounce_ms}
              onChange={(event) =>
                update("reason_debounce_ms", Number(event.target.value) || 250)
              }
              disabled={!draft.reasoning_enabled}
            />
          </label>
          <label className="field">
            <span>{t("settings.context")}</span>
            <input
              type="number"
              min={1}
              max={50}
              value={draft.context_utterances}
              onChange={(event) => update("context_utterances", Number(event.target.value) || 1)}
              disabled={!draft.reasoning_enabled}
            />
          </label>
          <label className="field">
            <span>{t("settings.reasonEvery")}</span>
            <input
              type="number"
              min={1}
              max={10}
              value={draft.reason_every}
              onChange={(event) => update("reason_every", Number(event.target.value) || 1)}
              disabled={!draft.reasoning_enabled || !draft.auto_reason}
            />
          </label>
        </div>

        <label className="checkbox">
          <input
            type="checkbox"
            checked={draft.auto_reason}
            onChange={(event) => update("auto_reason", event.target.checked)}
            disabled={!draft.reasoning_enabled}
          />
          <span>{t("settings.autoReason")}</span>
        </label>

        <label className="checkbox">
          <input
            type="checkbox"
            checked={draft.speak_replies}
            onChange={(event) => update("speak_replies", event.target.checked)}
          />
          <span>{t("settings.speakReplies")}</span>
        </label>

        <div className="field-row">
          <label className="field">
            <span>{t("settings.voice")}</span>
            <select
              aria-label={t("settings.voice")}
              value={draft.tts_voice ?? ""}
              onChange={(event) =>
                update("tts_voice", event.target.value === "" ? null : event.target.value)
              }
            >
              <option value="">{t("settings.voiceDefault")}</option>
              {(engines?.tts?.voices ?? []).map((voice) => (
                <option key={`${voice.name}-${voice.language ?? ""}`} value={voice.name}>
                  {voice.name}
                  {voice.language ? ` · ${voice.language}` : ""}
                </option>
              ))}
            </select>
            <em>{t("settings.voiceHint")}</em>
          </label>
          <div className="field">
            <span>{t("settings.voiceEngine")}</span>
            <div className="settings-engine">
              <EngineBadge label={t("common.tts")} engine={engines?.tts} />
            </div>
            {engines?.tts?.mock ? <em>{t("settings.voiceMock")}</em> : null}
          </div>
        </div>

        <details className="advanced">
          <summary>{t("settings.systemPrompt")}</summary>
          <textarea
            rows={7}
            value={draft.system_prompt}
            onChange={(event) => update("system_prompt", event.target.value)}
          />
        </details>

        <div className="form-actions">
          <button type="button" className="button ghost" onClick={() => setDraft(settings)}>
            {t("common.reset")}
          </button>
          <button type="submit" className="button primary">
            {t("common.apply")}
          </button>
        </div>
      </form>
    </section>
  );
}
