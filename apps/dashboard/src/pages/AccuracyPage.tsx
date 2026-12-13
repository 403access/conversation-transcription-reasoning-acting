import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  EvalRunLog,
  type EvalLogEntry,
  type EvalLogPayload,
} from "../components/EvalRunLog";
import { Icon } from "../components/Icon";
import { api } from "../lib/api";
import { formatDateTime, languageFlag, languageName } from "../lib/format";
import { useI18n, type TranslationKey } from "../lib/i18n";
import type {
  AsrEvalResult,
  EvalFixture,
  EvalModelSummary,
  EvalProfile,
  EvalRow,
} from "../lib/protocol";

const DEFAULT_MODELS = ["base", "small"];
const PROFILE_ORDER: EvalProfile[] = ["clean", "accented", "noisy"];

function percent(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `${(value * 100).toFixed(1)}%`;
}

function werTone(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "";
  if (value <= 0.15) return "tone-ok";
  if (value <= 0.25) return "tone-warn";
  return "tone-bad";
}

function profileKey(profile: EvalProfile): TranslationKey {
  return `accuracy.profile.${profile}` as TranslationKey;
}

function ModelPicker({
  models,
  selected,
  onToggle,
  disabled,
}: {
  models: string[];
  selected: string[];
  onToggle: (model: string) => void;
  disabled: boolean;
}) {
  if (!models.length) return null;
  return (
    <div className="accuracy-model-picker" role="group" aria-label="ASR models">
      {models.map((model) => (
        <label
          key={model}
          className={`accuracy-model${selected.includes(model) ? " is-selected" : ""}`}
        >
          <input
            type="checkbox"
            checked={selected.includes(model)}
            onChange={() => onToggle(model)}
            disabled={disabled}
          />
          <span>{model}</span>
        </label>
      ))}
    </div>
  );
}

function SummaryTable({
  summary,
  best,
}: {
  summary: EvalModelSummary[];
  best: string | null;
}) {
  const { t } = useI18n();
  return (
    <div className="accuracy-table-wrap">
      <table className="accuracy-table">
        <thead>
          <tr>
            <th>{t("accuracy.table.model")}</th>
            <th>{t("accuracy.table.engine")}</th>
            <th className="num">{t("accuracy.table.wer")}</th>
            <th className="num">{t("accuracy.table.p95")}</th>
            <th className="num">{t("accuracy.table.rtf")}</th>
            <th className="num">{t("accuracy.table.fixtures")}</th>
          </tr>
        </thead>
        <tbody>
          {summary.map((row) => (
            <tr key={row.model} className={row.model === best ? "is-best" : undefined}>
              <td>
                <strong>{row.model}</strong>
                {row.model === best ? (
                  <span className="badge badge-accent">{t("accuracy.table.best")}</span>
                ) : null}
              </td>
              <td className="muted">{row.engine}</td>
              <td className="num">{percent(row.wer)}</td>
              <td className="num">{Math.round(row.p95_ms)} ms</td>
              <td className="num">
                {row.mean_realtime_factor ? `${row.mean_realtime_factor.toFixed(1)}×` : "—"}
              </td>
              <td className="num">{row.fixtures}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FixtureCard({
  fixture,
  rows,
}: {
  fixture: EvalFixture;
  rows: EvalRow[];
}) {
  const { t, lang } = useI18n();
  const title = fixture.source.title ?? fixture.id;
  const year =
    fixture.source.year && !title.includes(String(fixture.source.year))
      ? ` · ${fixture.source.year}`
      : "";
  const [open, setOpen] = useState(false);

  return (
    <article className={`accuracy-card profile-${fixture.profile}`}>
      {fixture.has_thumbnail ? (
        <img
          className="accuracy-thumb"
          src={api.fixtureThumbnailUrl(fixture.id)}
          alt=""
          loading="lazy"
          onError={(event) => {
            event.currentTarget.style.display = "none";
          }}
        />
      ) : null}

      <header className="accuracy-card-head">
        <span className={`profile-pill profile-${fixture.profile}`}>
          {t(profileKey(fixture.profile))}
        </span>
        <span className="muted small">
          {languageFlag(fixture.language)}{" "}
          {fixture.language ? languageName(fixture.language, lang) : t("common.auto")}
          {fixture.duration_s ? ` · ${fixture.duration_s.toFixed(1)} s` : ""}
        </span>
      </header>

      <h3>
        {title}
        {year}
      </h3>
      {fixture.notes ? <p className="muted small">{fixture.notes}</p> : null}

      <audio
        controls
        preload="metadata"
        src={api.fixtureAudioUrl(fixture.id)}
        aria-label={`${title} ${t("accuracy.audio")}`}
      />

      <dl className="accuracy-scores">
        {rows.map((row) => (
          <div key={row.model}>
            <dt>{row.model}</dt>
            <dd className={row.error ? "is-error" : werTone(row.wer)}>
              <strong>{percent(row.wer)}</strong>
              <span className="muted"> · {Math.round(row.p95_ms)} ms</span>
            </dd>
          </div>
        ))}
      </dl>

      {rows.length ? (
        <button
          type="button"
          className="accuracy-toggle"
          onClick={() => setOpen((current) => !current)}
          aria-expanded={open}
        >
          <Icon name="chevron" size={14} />
          {t("accuracy.transcripts")}
        </button>
      ) : null}

      {open ? (
        <div className="accuracy-transcripts">
          <div>
            <span className="eyebrow">{t("accuracy.reference")}</span>
            <p>{rows[0]?.reference || t("accuracy.transcripts.empty")}</p>
          </div>
          {rows.map((row) => (
            <div key={row.model}>
              <span className="eyebrow">{row.model}</span>
              <p className={row.error ? "is-error" : undefined}>
                {row.error || row.transcript || t("accuracy.transcripts.empty")}
              </p>
            </div>
          ))}
        </div>
      ) : null}
    </article>
  );
}

export function AccuracyPage() {
  const { t, lang } = useI18n();
  const [fixtures, setFixtures] = useState<EvalFixture[]>([]);
  const [result, setResult] = useState<AsrEvalResult | null>(null);
  const [available, setAvailable] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>(DEFAULT_MODELS);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [logs, setLogs] = useState<EvalLogEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const logSeq = useRef(0);

  const appendLog = useCallback((payload: EvalLogPayload) => {
    logSeq.current += 1;
    const entry: EvalLogEntry = { ...payload, id: logSeq.current, at: Date.now() };
    setLogs((current) => [...current, entry]);
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([api.asrEvalFixtures(), api.asrEval(), api.models()])
      .then(([fixtureList, stored, models]) => {
        if (cancelled) return;
        setFixtures(fixtureList);
        setResult(stored);
        const choices = models.asr_models ?? [];
        setAvailable(choices);
        setSelected((current) => {
          const usable = current.filter((model) => choices.includes(model));
          if (usable.length) return usable;
          const fallback = DEFAULT_MODELS.filter((model) => choices.includes(model));
          return fallback.length ? fallback : choices.slice(0, 2);
        });
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : t("accuracy.failed"));
      });
    return () => {
      cancelled = true;
      abortRef.current?.abort();
    };
  }, [t]);

  const toggleModel = (model: string) => {
    setSelected((current) =>
      current.includes(model) ? current.filter((item) => item !== model) : [...current, model],
    );
  };

  const run = useCallback(async () => {
    if (!selected.length || running) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    setError(null);
    setLogs([]);
    setProgress({ done: 0, total: fixtures.length });
    try {
      await api.runAsrEval(
        selected,
        (event) => {
          if (event.type === "start") {
            setProgress({ done: 0, total: event.fixtures.length });
            appendLog({
              kind: "start",
              models: event.models,
              clips: event.fixtures.length,
            });
          } else if (event.type === "fixture") {
            setProgress({ done: event.index, total: event.total });
            for (const row of event.rows) {
              appendLog({
                kind: "fixture",
                fixtureId: row.fixture,
                model: row.model,
                index: event.index,
                total: event.total,
                wer: row.wer,
                p95Ms: row.p95_ms,
                rtf: row.realtime_factor,
                segments: row.segments,
                words: row.words,
                error: row.error,
              });
            }
          } else if (event.type === "done") {
            setResult(event.result);
            appendLog({
              kind: "done",
              models: event.result.models.length,
              clips: event.result.fixtures.length,
              rows: event.result.rows.length,
            });
          }
        },
        controller.signal,
      );
    } catch (err) {
      if (!controller.signal.aborted) {
        const detail = err instanceof Error ? err.message : t("accuracy.failed");
        setError(detail);
        appendLog({ kind: "error", detail });
      }
    } finally {
      abortRef.current = null;
      setRunning(false);
    }
  }, [appendLog, fixtures.length, running, selected, t]);

  const rowsByFixture = useMemo(() => {
    const map = new Map<string, EvalRow[]>();
    for (const row of result?.rows ?? []) {
      const bucket = map.get(row.fixture) ?? [];
      bucket.push(row);
      map.set(row.fixture, bucket);
    }
    return map;
  }, [result]);

  const bestModel = useMemo(() => {
    const scored = (result?.summary ?? []).filter((row) => row.wer !== null);
    if (!scored.length) return null;
    return scored.reduce((best, row) => (row.wer! < best.wer! ? row : best)).model;
  }, [result]);

  const fixturesById = useMemo(() => {
    const map = new Map(fixtures.map((fixture) => [fixture.id, fixture]));
    for (const fixture of result?.fixtures ?? []) {
      if (!map.has(fixture.id)) map.set(fixture.id, fixture);
    }
    return map;
  }, [fixtures, result]);

  const ordered = useMemo(() => {
    // The manifest is the source of truth; a stored result only adds scores.
    const list = fixtures.length ? fixtures : (result?.fixtures ?? []);
    return [...list].sort(
      (a, b) => PROFILE_ORDER.indexOf(a.profile) - PROFILE_ORDER.indexOf(b.profile),
    );
  }, [fixtures, result]);

  const totalDuration = ordered.reduce((sum, fixture) => sum + (fixture.duration_s ?? 0), 0);

  return (
    <div className="page accuracy-page">
      <header className="page-head">
        <div>
          <span className="eyebrow">{t("accuracy.eyebrow")}</span>
          <h1>{t("accuracy.title")}</h1>
          <p className="lede">{t("accuracy.lede")}</p>
        </div>
        <div className="accuracy-run">
          <ModelPicker
            models={available}
            selected={selected}
            onToggle={toggleModel}
            disabled={running}
          />
          <button
            type="button"
            className="button primary"
            onClick={() => void run()}
            disabled={running || !selected.length}
            data-testid="eval-run"
          >
            <Icon name={running ? "bolt" : "gauge"} size={16} />
            {running ? t("accuracy.running") : t("accuracy.run")}
          </button>
        </div>
      </header>

      {error ? (
        <div className="banner banner-error">
          <Icon name="alert" />
          <div>
            <strong>{t("accuracy.failed")}</strong>
            <span>{error}</span>
          </div>
        </div>
      ) : null}

      {running && progress ? (
        <section className="panel accuracy-progress" data-testid="eval-progress">
          <div className="accuracy-progress-head">
            <strong>{t("accuracy.running")}</strong>
            <span className="muted">
              {t("accuracy.progress", { done: progress.done, total: progress.total })}
            </span>
          </div>
          <div
            className="accuracy-bar"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={progress.total}
            aria-valuenow={progress.done}
          >
            <span
              style={{
                width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%`,
              }}
            />
          </div>
        </section>
      ) : null}

      <EvalRunLog entries={logs} fixtures={fixturesById} running={running} />

      {result ? (
        <>
          <p className="accuracy-meta muted small" data-testid="eval-meta">
            {t("accuracy.lastRun", {
              when: formatDateTime(result.generated_at, lang),
              host: result.host.machine ?? result.host.platform ?? "local",
            })}
          </p>

          <section className="panel">
            <header className="panel-head">
              <div>
                <h2>{t("accuracy.summary.title")}</h2>
                <p>{t("accuracy.summary.subtitle")}</p>
              </div>
            </header>
            <SummaryTable summary={result.summary} best={bestModel} />
          </section>
        </>
      ) : (
        <section className="panel empty" data-testid="eval-empty">
          <Icon name="gauge" size={22} />
          <div>
            <h2>{t("accuracy.empty.title")}</h2>
            <p>{t("accuracy.empty.body")}</p>
          </div>
        </section>
      )}

      <section className="panel accuracy-fixtures-panel">
        <header className="panel-head">
          <div>
            <h2>{t("accuracy.fixtures.title")}</h2>
            <p>
              {t("accuracy.fixtures.subtitle", {
                count: ordered.length,
                seconds: Math.round(totalDuration),
              })}
            </p>
          </div>
        </header>
        <div className="accuracy-grid">
          {ordered.map((fixture) => {
            const full = fixturesById.get(fixture.id) ?? fixture;
            return (
              <FixtureCard
                key={fixture.id}
                fixture={full}
                rows={rowsByFixture.get(fixture.id) ?? []}
              />
            );
          })}
        </div>
      </section>
    </div>
  );
}
