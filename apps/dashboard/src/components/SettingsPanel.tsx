import { useEffect, useState } from "react";
import type { Engines, SessionSettings } from "../lib/protocol";
import { Icon } from "./Icon";

const LANGUAGES: { value: string; label: string }[] = [
  { value: "en", label: "English" },
  { value: "de", label: "German" },
  { value: "fr", label: "French" },
  { value: "es", label: "Spanish" },
  { value: "it", label: "Italian" },
  { value: "nl", label: "Dutch" },
  { value: "pl", label: "Polish" },
  { value: "auto", label: "Auto-detect" },
];

const ASR_MODELS = ["tiny.en", "base.en", "small.en", "medium.en"];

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
  const [draft, setDraft] = useState<SessionSettings>(settings);
  useEffect(() => setDraft(settings), [settings]);

  const update = <K extends keyof SessionSettings>(key: K, value: SessionSettings[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));

  return (
    <section className="panel settings-panel">
      <header className="panel-head">
        <div>
          <h2>Session settings</h2>
          <p>Applied to this session immediately</p>
        </div>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Close settings">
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
          <span>Reasoning model</span>
          <input
            value={draft.llm_model}
            onChange={(event) => update("llm_model", event.target.value)}
            list="llm-models"
            spellCheck={false}
          />
          <datalist id="llm-models">
            {(engines?.ollama_models ?? []).map((model) => (
              <option key={model} value={model} />
            ))}
          </datalist>
          <em>Any model pulled into Ollama works. Mock mode is active when Ollama is offline.</em>
        </label>

        <div className="field-row">
          <label className="field">
            <span>ASR model</span>
            <select
              value={draft.asr_model}
              onChange={(event) => update("asr_model", event.target.value)}
            >
              {ASR_MODELS.map((model) => (
                <option key={model} value={model}>
                  {model}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Language</span>
            <select
              value={draft.asr_language ?? "auto"}
              onChange={(event) =>
                update("asr_language", event.target.value === "auto" ? null : event.target.value)
              }
            >
              {LANGUAGES.map((language) => (
                <option key={language.value} value={language.value}>
                  {language.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="field-row">
          <label className="field">
            <span>Debounce (ms)</span>
            <input
              type="number"
              min={250}
              max={15000}
              step={50}
              value={draft.reason_debounce_ms}
              onChange={(event) =>
                update("reason_debounce_ms", Number(event.target.value) || 250)
              }
            />
          </label>
          <label className="field">
            <span>Context utterances</span>
            <input
              type="number"
              min={1}
              max={50}
              value={draft.context_utterances}
              onChange={(event) => update("context_utterances", Number(event.target.value) || 1)}
            />
          </label>
        </div>

        <label className="checkbox">
          <input
            type="checkbox"
            checked={draft.auto_reason}
            onChange={(event) => update("auto_reason", event.target.checked)}
          />
          <span>Reason automatically after each utterance</span>
        </label>

        <details className="advanced">
          <summary>System prompt</summary>
          <textarea
            rows={7}
            value={draft.system_prompt}
            onChange={(event) => update("system_prompt", event.target.value)}
          />
        </details>

        <div className="form-actions">
          <button type="button" className="button ghost" onClick={() => setDraft(settings)}>
            Reset
          </button>
          <button type="submit" className="button primary">
            Apply
          </button>
        </div>
      </form>
    </section>
  );
}
