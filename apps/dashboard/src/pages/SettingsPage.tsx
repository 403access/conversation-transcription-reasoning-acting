import { useEffect, useState } from "react";
import { EngineBadge } from "../components/Badges";
import { Icon } from "../components/Icon";
import { api } from "../lib/api";
import { links } from "../lib/format";
import type { ModelsResponse } from "../lib/protocol";

const ENV_ROWS = [
  ["CTRA_DATA_DIR", "./data", "SQLite location for sessions and artifacts"],
  ["CTRA_ASR_ENGINE", "auto", "auto · faster-whisper · mock"],
  ["CTRA_ASR_MODEL", "tiny.en", "Whisper model size (downloaded on first use)"],
  ["CTRA_LLM_ENGINE", "auto", "auto · ollama · mock"],
  ["CTRA_LLM_MODEL", "llama3.2:3b", "Default Ollama model per session"],
  ["CTRA_OLLAMA_URL", "http://127.0.0.1:11434", "Local Ollama endpoint"],
  ["CTRA_AUTO_REASON", "true", "Reason automatically after each utterance"],
  ["CTRA_REASON_DEBOUNCE_MS", "1500", "Quiet window before an automatic reasoning pass"],
  ["CTRA_VAD_THRESHOLD", "0.012", "RMS energy threshold for speech"],
];

export function SettingsPage() {
  const [models, setModels] = useState<ModelsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .models()
      .then(setModels)
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : "Could not reach the core service."),
      );
  }, []);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">Runtime</span>
          <h1>Local engines</h1>
          <p className="lede">
            CTRA never needs a hosted API. It talks to faster-whisper and Ollama over localhost and
            degrades to deterministic mock engines when either is missing.
          </p>
        </div>
      </header>

      {error ? (
        <div className="banner banner-error">
          <Icon name="alert" />
          <div>
            <strong>Core service unreachable</strong>
            <span>{error}</span>
          </div>
        </div>
      ) : null}

      <div className="runtime-grid">
        <section className="panel runtime-card">
          <header className="panel-head">
            <div>
              <h2>Speech-to-text</h2>
              <p>faster-whisper · CTranslate2</p>
            </div>
            <EngineBadge label="STT" engine={models?.asr} />
          </header>
          <div className="panel-body">
            <dl className="kv">
              <div>
                <dt>Active engine</dt>
                <dd>{models?.asr.engine ?? "…"}</dd>
              </div>
              <div>
                <dt>Model</dt>
                <dd>{models?.asr.model ?? "…"}</dd>
              </div>
              <div>
                <dt>Suggested sizes</dt>
                <dd>{models?.asr_models.join(" · ") ?? "…"}</dd>
              </div>
            </dl>
            <p className="muted small">
              Install the real engine with <code>make models</code>. Models download once and stay
              in the local Hugging Face cache.
            </p>
          </div>
        </section>

        <section className="panel runtime-card">
          <header className="panel-head">
            <div>
              <h2>Reasoning</h2>
              <p>Ollama chat completions</p>
            </div>
            <EngineBadge label="LLM" engine={models?.llm} />
          </header>
          <div className="panel-body">
            <dl className="kv">
              <div>
                <dt>Active engine</dt>
                <dd>{models?.llm.engine ?? "…"}</dd>
              </div>
              <div>
                <dt>Model</dt>
                <dd>{models?.llm.model ?? "…"}</dd>
              </div>
              <div>
                <dt>Installed models</dt>
                <dd>
                  {models?.ollama_models?.length
                    ? models.ollama_models.join(" · ")
                    : "none detected"}
                </dd>
              </div>
            </dl>
            <p className="muted small">
              Suggested: {models?.llm_suggestions.join(" · ") ?? "…"}. Pull one with{" "}
              <code>ollama pull llama3.2:3b</code>.
            </p>
          </div>
        </section>
      </div>

      {models?.notes.length ? (
        <div className="banner banner-info">
          <Icon name="wave" />
          <div>
            <strong>Engine notes</strong>
            <span>{models.notes.join(" · ")}</span>
          </div>
        </div>
      ) : null}

      <section className="panel">
        <header className="panel-head">
          <div>
            <h2>Configuration</h2>
            <p>Environment variables read at startup</p>
          </div>
          <a className="text-link" href={links.docs} target="_blank" rel="noreferrer">
            Docs <Icon name="external" size={13} />
          </a>
        </header>
        <div className="panel-body">
          <div className="table-wrap">
            <table className="config-table">
              <thead>
                <tr>
                  <th>Variable</th>
                  <th>Default</th>
                  <th>Purpose</th>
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
                    <td>{purpose}</td>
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
