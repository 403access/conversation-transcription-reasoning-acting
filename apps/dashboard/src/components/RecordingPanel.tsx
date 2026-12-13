import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { formatBytes, formatClock, formatDateTime } from "../lib/format";
import { useI18n } from "../lib/i18n";
import type {
  AudioInfo,
  AudioPeaks,
  BenchmarkEvent,
  BenchmarkModelResult,
  BenchmarkRecord,
} from "../lib/protocol";
import { Icon } from "./Icon";
import { Waveform } from "./Waveform";

const ASR_MODELS = ["tiny", "base", "small", "medium", "large-v3", "large-v3-turbo", "tiny.en", "base.en"];
const LANGUAGES: { value: string; label: string }[] = [
  { value: "de", label: "Deutsch" },
  { value: "en", label: "English" },
  { value: "fr", label: "Français" },
  { value: "es", label: "Español" },
  { value: "it", label: "Italiano" },
  { value: "nl", label: "Nederlands" },
  { value: "pl", label: "Polski" },
];

type Progress = Record<string, { done: number; total: number }>;

function defaultModels(currentModel: string): string[] {
  return Array.from(new Set([currentModel, "base", "small"])).slice(0, 3);
}

function percent(value: number | null): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `${(value * 100).toFixed(1)}%`;
}

function BenchmarkCard({ result }: { result: BenchmarkModelResult }) {
  const { t } = useI18n();
  return (
    <article className={`bench-card${result.error ? " is-error" : ""}`} data-testid="benchmark-result">
      <header className="bench-card-head">
        <div>
          <strong>{result.requested_model}</strong>
          <span className="badge badge-muted">
            {result.engine} · {result.model}
          </span>
        </div>
        <span className="muted small">
          {t("recording.benchmark.segmentsValue", { count: result.segments })}
        </span>
      </header>
      {result.error ? <p className="bench-error">{result.error}</p> : null}
      <dl className="bench-metrics">
        <div>
          <dt>{t("recording.benchmark.avg")}</dt>
          <dd>{Math.round(result.avg_ms)} ms</dd>
        </div>
        <div>
          <dt>{t("recording.benchmark.p95")}</dt>
          <dd>{Math.round(result.p95_ms)} ms</dd>
        </div>
        <div>
          <dt>{t("recording.benchmark.rtf")}</dt>
          <dd>{result.realtime_factor ? `${result.realtime_factor}×` : "—"}</dd>
        </div>
        <div>
          <dt>{t("recording.benchmark.wer")}</dt>
          <dd>{percent(result.wer)}</dd>
        </div>
      </dl>
      <details className="bench-transcript">
        <summary>{t("recording.benchmark.transcript")}</summary>
        <p>{result.transcript || t("recording.benchmark.emptyTranscript")}</p>
        {result.languages.length ? (
          <span className="muted small">{result.languages.join(" · ")}</span>
        ) : null}
      </details>
    </article>
  );
}

function BenchmarkResults({ results }: { results: BenchmarkModelResult[] }) {
  if (!results.length) return null;
  return (
    <div className="bench-results">
      {results.map((result) => (
        <BenchmarkCard key={`${result.requested_model}-${result.engine}-${result.model}`} result={result} />
      ))}
    </div>
  );
}

export function RecordingPanel({
  sessionId,
  audio,
  language,
  currentModel,
}: {
  sessionId: string;
  audio: AudioInfo | null;
  language: string | null;
  currentModel: string;
}) {
  const { t, lang } = useI18n();
  const [info, setInfo] = useState<AudioInfo | null>(audio);
  const [version, setVersion] = useState(0);
  const [availableModels, setAvailableModels] = useState<string[]>(ASR_MODELS);
  const [selectedModels, setSelectedModels] = useState<string[]>(() =>
    defaultModels(currentModel),
  );
  const [languageValue, setLanguageValue] = useState(language ?? "auto");
  const [reference, setReference] = useState("");
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<Progress>({});
  const [results, setResults] = useState<BenchmarkModelResult[]>([]);
  const [latest, setLatest] = useState<BenchmarkRecord | null>(null);
  const [history, setHistory] = useState<BenchmarkRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const peaksRef = useRef<AudioPeaks | null>(null);
  const [peaks, setPeaks] = useState<AudioPeaks | null>(null);
  const [peaksLoading, setPeaksLoading] = useState(false);
  const [currentMs, setCurrentMs] = useState(0);

  useEffect(() => {
    if (audio) setInfo(audio);
  }, [audio]);

  useEffect(() => {
    peaksRef.current = null;
    setPeaks(null);
    setPeaksLoading(false);
    setCurrentMs(0);
  }, [sessionId]);

  const hasAudio = info?.available ?? false;
  const sizeBytes = info?.size_bytes ?? 0;

  useEffect(() => {
    if (!hasAudio) {
      peaksRef.current = null;
      setPeaks(null);
      setPeaksLoading(false);
      return;
    }
    let alive = true;
    const timer = window.setTimeout(() => {
      setPeaksLoading((loading) => loading || peaksRef.current === null);
      api
        .audioPeaks(sessionId, 800, `${sizeBytes}-${version}`)
        .then((data) => {
          if (!alive) return;
          peaksRef.current = data;
          setPeaks(data);
        })
        .catch(() => {
          if (!alive) return;
          peaksRef.current = null;
          setPeaks(null);
        })
        .finally(() => {
          if (alive) setPeaksLoading(false);
        });
    }, 350);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [sessionId, hasAudio, sizeBytes, version]);

  useEffect(() => {
    const element = audioRef.current;
    if (!element) return;
    const sync = () => setCurrentMs(Math.max(0, element.currentTime || 0) * 1000);
    element.addEventListener("timeupdate", sync);
    element.addEventListener("seeked", sync);
    element.addEventListener("loadedmetadata", sync);
    element.addEventListener("ended", sync);
    return () => {
      element.removeEventListener("timeupdate", sync);
      element.removeEventListener("seeked", sync);
      element.removeEventListener("loadedmetadata", sync);
      element.removeEventListener("ended", sync);
    };
  }, [sessionId, version, hasAudio]);

  useEffect(() => {
    const element = audioRef.current;
    if (!element) return;
    let frame = 0;
    let last = 0;
    const tick = (time: number) => {
      if (time - last >= 33) {
        last = time;
        setCurrentMs(Math.max(0, element.currentTime || 0) * 1000);
      }
      frame = requestAnimationFrame(tick);
    };
    const start = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(tick);
    };
    const stop = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      setCurrentMs(Math.max(0, element.currentTime || 0) * 1000);
    };
    element.addEventListener("play", start);
    element.addEventListener("pause", stop);
    if (!element.paused) start();
    return () => {
      cancelAnimationFrame(frame);
      element.removeEventListener("play", start);
      element.removeEventListener("pause", stop);
    };
  }, [sessionId, version, hasAudio]);

  useEffect(() => {
    setLanguageValue(language ?? "auto");
  }, [language]);

  useEffect(() => {
    let alive = true;
    api
      .models()
      .then((models) => {
        if (!alive) return;
        const list = models.asr_models.length ? models.asr_models : ASR_MODELS;
        setAvailableModels(list);
        setSelectedModels((current) =>
          current.filter((model) => list.includes(model)).length
            ? current.filter((model) => list.includes(model))
            : defaultModels(currentModel).filter((model) => list.includes(model)),
        );
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [currentModel]);

  const loadHistory = useCallback(async () => {
    try {
      const records = await api.listBenchmarks(sessionId);
      setHistory([...records].reverse());
      setLatest((current) => current ?? records[records.length - 1] ?? null);
    } catch {
      /* history is optional; live results still work */
    }
  }, [sessionId]);

  useEffect(() => {
    void loadHistory();
    api
      .audioInfo(sessionId)
      .then(setInfo)
      .catch(() => undefined);
    return () => abortRef.current?.abort();
  }, [sessionId, loadHistory]);

  const refreshAudio = async () => {
    try {
      setInfo(await api.audioInfo(sessionId));
      setVersion(Date.now());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("recording.benchmark.failed"));
    }
  };

  const seekAudio = (ms: number) => {
    const element = audioRef.current;
    if (!element) return;
    const duration =
      Number.isFinite(element.duration) && element.duration > 0
        ? element.duration * 1000
        : (peaks?.duration_ms ?? info?.duration_ms ?? 0);
    const target = Math.max(0, Math.min(duration, ms));
    try {
      element.currentTime = target / 1000;
    } catch {
      /* metadata is not ready yet; the state below still moves the playhead */
    }
    setCurrentMs(target);
  };

  const toggleModel = (model: string) => {
    setSelectedModels((current) =>
      current.includes(model)
        ? current.filter((item) => item !== model)
        : [...current, model],
    );
  };

  const run = async () => {
    if (running || !selectedModels.length) return;
    setRunning(true);
    setError(null);
    setResults([]);
    setLatest(null);
    setProgress(Object.fromEntries(selectedModels.map((model) => [model, { done: 0, total: 0 }])));
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await api.benchmark(
        sessionId,
        {
          models: selectedModels,
          language: languageValue === "auto" ? null : languageValue,
          reference: reference.trim() || null,
        },
        (event: BenchmarkEvent) => {
          if (event.type === "start") {
            setProgress(
              Object.fromEntries(
                event.models.map((model) => [model, { done: 0, total: event.segments }]),
              ),
            );
          } else if (event.type === "progress") {
            setProgress((current) => ({
              ...current,
              [event.model]: { done: event.index, total: event.segments },
            }));
          } else if (event.type === "model.done") {
            setResults((current) => [
              ...current.filter((item) => item.requested_model !== event.result.requested_model),
              event.result,
            ]);
            setProgress((current) => ({
              ...current,
              [event.result.requested_model]: {
                done: event.result.segments,
                total: event.result.segments,
              },
            }));
          } else if (event.type === "done") {
            setLatest(event.benchmark);
            setResults(event.benchmark.results);
            void loadHistory();
          }
        },
        controller.signal,
      );
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : t("recording.benchmark.failed"));
      }
    } finally {
      setRunning(false);
      abortRef.current = null;
    }
  };

  const shownResults = latest?.results ?? results;
  const selectedTotal = selectedModels.reduce(
    (sum, model) => sum + (progress[model]?.total ?? 0),
    0,
  );
  const selectedDone = selectedModels.reduce(
    (sum, model) => sum + (progress[model]?.done ?? 0),
    0,
  );

  return (
    <>
      <section className="panel recording-panel">
        <header className="panel-head">
          <div>
            <h2>{t("recording.title")}</h2>
            <p>{t("recording.subtitle")}</p>
          </div>
          <button
            type="button"
            className="button ghost tiny"
            onClick={() => void refreshAudio()}
            disabled={running}
          >
            <Icon name="wave" size={14} />
            {t("recording.refresh")}
          </button>
        </header>
        <div className="panel-body recording-body">
          {info?.available ? (
            <>
              <Waveform
                peaks={peaks?.peaks ?? []}
                durationMs={peaks?.duration_ms ?? info.duration_ms}
                currentMs={currentMs}
                onSeek={seekAudio}
                label={t("recording.waveform.label")}
                hint={t("recording.waveform.hint")}
                loadingLabel={t("recording.waveform.loading")}
                emptyLabel={t("recording.waveform.empty")}
                loading={peaksLoading}
              />
              <audio
                key={version}
                ref={audioRef}
                className="recording-player"
                controls
                preload="metadata"
                src={api.audioUrl(sessionId, version)}
                aria-label={t("recording.player")}
                data-testid="recording-player"
              />
              <div className="recording-meta">
                <span className="badge badge-live">
                  {formatClock(info.duration_ms)} {t("recording.recorded")}
                </span>
                <span className="muted small">
                  {formatBytes(info.size_bytes, lang)} · {info.sample_rate / 1000} kHz ·{" "}
                  {t("recording.mono")}
                </span>
                <a
                  className="button ghost tiny"
                  href={api.audioUrl(sessionId, info.size_bytes, true)}
                  download
                >
                  <Icon name="download" size={14} />
                  {t("recording.download")}
                </a>
              </div>
            </>
          ) : (
            <div className="recording-empty">
              <Icon name="mic" size={20} />
              <div>
                <strong>{t("recording.empty.title")}</strong>
                <p>{t("recording.empty.body")}</p>
              </div>
            </div>
          )}
        </div>
      </section>

      <section className="panel recording-panel">
        <header className="panel-head">
          <div>
            <h2>{t("recording.benchmark.title")}</h2>
            <p>{t("recording.benchmark.subtitle")}</p>
          </div>
          {running ? (
            <span className="badge badge-live">
              {t("recording.benchmark.progress", {
                done: selectedDone,
                total: selectedTotal,
              })}
            </span>
          ) : null}
        </header>
        <div className="panel-body benchmark-body">
          {info && !info.available ? (
            <p className="muted">{t("recording.benchmark.needsAudio")}</p>
          ) : null}

          <fieldset className="bench-fieldset" disabled={running || !info?.available}>
            <legend>{t("recording.benchmark.models")}</legend>
            <div className="bench-models">
              {availableModels.map((model) => (
                <label key={model} className="checkbox bench-model">
                  <input
                    type="checkbox"
                    checked={selectedModels.includes(model)}
                    onChange={() => toggleModel(model)}
                  />
                  <span>{model}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="field-row">
            <label className="field">
              <span>{t("recording.benchmark.language")}</span>
              <select
                value={languageValue}
                onChange={(event) => setLanguageValue(event.target.value)}
                disabled={running || !info?.available}
              >
                <option value="auto">{t("common.auto")}</option>
                {LANGUAGES.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field bench-reference">
              <span>{t("recording.benchmark.reference")}</span>
              <textarea
                rows={3}
                value={reference}
                onChange={(event) => setReference(event.target.value)}
                placeholder={t("recording.benchmark.referencePlaceholder")}
                disabled={running || !info?.available}
              />
              <em>{t("recording.benchmark.referenceHint")}</em>
            </label>
          </div>

          <div className="bench-actions">
            <button
              type="button"
              className="button primary"
              onClick={() => void run()}
              disabled={running || !selectedModels.length || !info?.available}
            >
              <Icon name="sparkles" />
              {running ? t("recording.benchmark.running") : t("recording.benchmark.run")}
            </button>
            <span className="muted small">
              {t("recording.benchmark.segments", { count: latest?.segments ?? 0 })}
            </span>
          </div>

          {error ? (
            <div className="banner banner-error">
              <Icon name="alert" />
              <div>
                <strong>{t("recording.benchmark.failed")}</strong>
                <span>{error}</span>
              </div>
            </div>
          ) : null}

          <BenchmarkResults results={shownResults} />
        </div>
      </section>

      {history.length ? (
        <section className="panel recording-panel">
          <header className="panel-head">
            <div>
              <h2>{t("recording.benchmark.history")}</h2>
              <p>{t("recording.benchmark.historyHint")}</p>
            </div>
          </header>
          <div className="panel-body bench-history">
            {history.map((record) => (
              <button
                key={record.id}
                type="button"
                className="bench-history-item"
                onClick={() => {
                  setLatest(record);
                  setResults(record.results);
                }}
              >
                <span>{formatDateTime(record.created_at, lang)}</span>
                <span className="muted small">
                  {record.models.join(" · ")} · {t("recording.benchmark.segmentsValue", {
                    count: record.segments,
                  })}
                </span>
                <span className="badge badge-muted">
                  {record.results
                    .map((result) =>
                      result.wer === null ? "—" : `${(result.wer * 100).toFixed(1)}%`,
                    )
                    .join(" / ")}
                </span>
              </button>
            ))}
          </div>
        </section>
      ) : null}
    </>
  );
}
