import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "./Icon";
import { api } from "../lib/api";
import { formatDateTime, languageFlag, languageName } from "../lib/format";
import { useI18n } from "../lib/i18n";
import type {
  ReasoningEvalResult,
  ReasoningEvalRow,
  ReasoningFixture,
  ReasoningModelSummary,
} from "../lib/protocol";

function percent(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `${(value * 100).toFixed(0)}%`;
}

function scoreTone(score: number | null | undefined): string {
  if (score === null || score === undefined || !Number.isFinite(score)) return "";
  if (score >= 0.8) return "tone-ok";
  if (score >= 0.55) return "tone-warn";
  return "tone-bad";
}

function actionLabel(action: { type: string; payload?: Record<string, unknown> }): string {
  const payload = action.payload ? JSON.stringify(action.payload) : "";
  return payload ? `${action.type} ${payload}` : action.type;
}

function expectedLabel(action: { type: string; keywords: string[] }): string {
  const words = action.keywords.length ? ` (${action.keywords.join(" / ")})` : "";
  return `${action.type}${words}`;
}

function MetricPill({ label, value, ok }: { label: string; value: string; ok?: boolean }) {
  return (
    <span
      className={`reasoning-pill${ok === undefined ? "" : ok ? " is-ok" : " is-bad"}`}
      title={label}
    >
      <em>{label}</em>
      {value}
    </span>
  );
}

function FixtureResultRow({
  fixture,
  rows,
}: {
  fixture: ReasoningFixture;
  rows: ReasoningEvalRow[];
}) {
  const { t } = useI18n();
  return (
    <article className="panel reasoning-fixture-card" data-testid="reasoning-fixture">
      <header className="reasoning-fixture-head">
        <div>
          <span className="eyebrow">{t("reasoning.fixture")}</span>
          <h3>{fixture.title}</h3>
        </div>
        <div className="reasoning-fixture-meta">
          <span className="badge badge-muted">
            {languageFlag(fixture.language)} {languageName(fixture.language, "en")}
          </span>
          <span className="badge badge-muted">
            {t("reasoning.fixture.words", { count: fixture.max_words })}
          </span>
        </div>
      </header>
      <div className="reasoning-fixture-body">
        <div className="reasoning-transcript">
          <span className="eyebrow">{t("reasoning.fixture.transcript")}</span>
          {fixture.transcript.map((line, index) => (
            <p key={index}>
              <code>{`[${(index * 2).toFixed(1)}s]`}</code> {line}
            </p>
          ))}
          {fixture.expected_actions.length ? (
            <div className="reasoning-expected">
              <span className="eyebrow">{t("reasoning.fixture.expected")}</span>
              <div className="reasoning-tags">
                {fixture.expected_actions.map((action, index) => (
                  <span className="model-chip" key={index}>
                    {expectedLabel(action)}
                  </span>
                ))}
              </div>
            </div>
          ) : (
            <p className="reasoning-expected muted small">
              {t("reasoning.fixture.expectedNone")}
            </p>
          )}
        </div>
        <div className="reasoning-results">
          {rows.length ? (
            rows.map((row) => (
              <div
                key={`${row.fixture}-${row.model}`}
                className={`reasoning-result${row.error ? " is-error" : ""}`}
              >
                <div className="reasoning-result-head">
                  <strong>{row.model}</strong>
                  {row.metrics ? (
                    <span className={`reasoning-score ${scoreTone(row.metrics.score)}`}>
                      {percent(row.metrics.score)}
                    </span>
                  ) : (
                    <span className="reasoning-score tone-bad">—</span>
                  )}
                </div>
                {row.error ? (
                  <p className="is-error">{row.error}</p>
                ) : row.metrics ? (
                  <>
                    <p className="reasoning-reply">{row.metrics.prose || t("reasoning.empty")}</p>
                    <div className="reasoning-pills">
                      <MetricPill
                        label={t("reasoning.metric.format")}
                        value={row.metrics.format_ok ? "✓" : "✗"}
                        ok={row.metrics.format_ok}
                      />
                      <MetricPill
                        label={t("reasoning.metric.language")}
                        value={row.metrics.language_ok ? "✓" : row.metrics.language}
                        ok={row.metrics.language_ok}
                      />
                      <MetricPill
                        label={t("reasoning.metric.grounded")}
                        value={row.metrics.grounded ? "✓" : "✗"}
                        ok={row.metrics.grounded}
                      />
                      <MetricPill
                        label={t("reasoning.metric.f1")}
                        value={row.metrics.action_f1.toFixed(2)}
                      />
                      <MetricPill
                        label={t("reasoning.metric.words")}
                        value={String(row.metrics.words)}
                        ok={row.metrics.word_limit_ok}
                      />
                      <MetricPill
                        label={t("reasoning.metric.ttft")}
                        value={
                          row.first_token_ms !== null ? `${row.first_token_ms} ms` : "—"
                        }
                      />
                      <MetricPill
                        label={t("reasoning.metric.total")}
                        value={`${row.latency_ms} ms`}
                      />
                    </div>
                    {row.metrics.actions.length ? (
                      <div className="reasoning-tags">
                        {row.metrics.actions.map((action, index) => (
                          <span className="model-chip" key={index}>
                            {actionLabel(action)}
                          </span>
                        ))}
                      </div>
                    ) : null}
                    {row.metrics.forbidden_hits.length ? (
                      <p className="is-error">
                        {t("reasoning.forbidden", {
                          words: row.metrics.forbidden_hits.join(", "),
                        })}
                      </p>
                    ) : null}
                  </>
                ) : null}
              </div>
            ))
          ) : (
            <p className="muted small">{t("reasoning.fixture.notRun")}</p>
          )}
        </div>
      </div>
    </article>
  );
}

export function ReasoningAccuracy() {
  const { t, lang } = useI18n();
  const [fixtures, setFixtures] = useState<ReasoningFixture[]>([]);
  const [result, setResult] = useState<ReasoningEvalResult | null>(null);
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([api.reasoningEvalFixtures(), api.reasoningEval(), api.models()])
      .then(([fixtureList, stored, models]) => {
        if (cancelled) return;
        setFixtures(fixtureList);
        setResult(stored);
        const choices =
          models.llm_eval_models?.length
            ? models.llm_eval_models
            : (models.ollama_models ?? []);
        setAvailableModels(choices);
        setSelected((current) => {
          const usable = current.filter((model) => choices.includes(model));
          if (usable.length) return usable;
          return choices.slice(0, 2);
        });
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : t("accuracy.failed"));
        }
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
    setProgress({ done: 0, total: Math.max(1, fixtures.length) });
    try {
      await api.runReasoningEval(
        selected,
        (event) => {
          if (event.type === "start") {
            setFixtures(event.fixtures);
            setProgress({ done: 0, total: event.fixtures.length });
          } else if (event.type === "fixture") {
            setProgress({ done: event.index, total: event.total });
          } else if (event.type === "done") {
            setResult(event.result);
            if (event.result.fixtures.length) setFixtures(event.result.fixtures);
          }
        },
        controller.signal,
      );
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : t("accuracy.failed"));
      }
    } finally {
      abortRef.current = null;
      setRunning(false);
    }
  }, [fixtures.length, running, selected, t]);

  const rowsByFixture = useMemo(() => {
    const map = new Map<string, ReasoningEvalRow[]>();
    for (const row of result?.rows ?? []) {
      const bucket = map.get(row.fixture) ?? [];
      bucket.push(row);
      map.set(row.fixture, bucket);
    }
    return map;
  }, [result]);

  const summaryByModel = useMemo(() => {
    const map = new Map<string, ReasoningModelSummary>();
    for (const row of result?.summary ?? []) map.set(row.model, row);
    return map;
  }, [result]);

  const bestModel = useMemo(() => {
    const scored = (result?.summary ?? []).filter(
      (row) => row.average_score !== null && row.failures === 0,
    );
    if (!scored.length) return null;
    return scored.reduce((best, row) =>
      (row.average_score ?? 0) > (best.average_score ?? 0) ? row : best,
    ).model;
  }, [result]);

  return (
    <div className="reasoning-accuracy">
      <header className="page-head">
        <div>
          <span className="eyebrow">{t("accuracy.eyebrow")}</span>
          <h1>{t("reasoningAccuracy.title")}</h1>
          <p className="lede">{t("reasoning.lede")}</p>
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

      {result ? (
        <p className="accuracy-meta muted small">
          {t("reasoning.lastRun", {
            when: formatDateTime(result.generated_at, lang),
          })}
        </p>
      ) : null}

      <section className="panel accuracy-models reasoning-controls">
        <header className="panel-head accuracy-models-head">
          <div>
            <h2>{t("reasoning.summary.title")}</h2>
            <p>{t("reasoning.summary.subtitle")}</p>
          </div>
          <div className="accuracy-model-actions">
            <button
              type="button"
              className="button ghost tiny"
              onClick={() =>
                setSelected(
                  availableModels.length ? [...availableModels] : selected,
                )
              }
              disabled={running || !availableModels.length}
            >
              {t("accuracy.models.selectInstalled")}
            </button>
            <button
              type="button"
              className="button ghost tiny"
              onClick={() => setSelected([])}
              disabled={running || !selected.length}
            >
              {t("accuracy.models.clear")}
            </button>
            <button
              type="button"
              className="button primary"
              onClick={() => void run()}
              disabled={running || !selected.length}
              data-testid="reasoning-eval-run"
            >
              <Icon name={running ? "bolt" : "gauge"} size={16} />
              {running
                ? t("accuracy.running")
                : t("accuracy.models.run", { count: selected.length })}
            </button>
          </div>
        </header>
        <div className="panel-body reasoning-controls-body">
          <div className="reasoning-model-picker">
            {availableModels.length ? (
              availableModels.map((model) => {
                const isSelected = selected.includes(model);
                const row = summaryByModel.get(model);
                return (
                  <button
                    type="button"
                    key={model}
                    className={`accuracy-model${isSelected ? " is-selected" : ""}`}
                    onClick={() => toggleModel(model)}
                    disabled={running}
                  >
                    <input type="checkbox" checked={isSelected} readOnly tabIndex={-1} />
                    {model}
                    {row ? (
                      <span className={`reasoning-score ${scoreTone(row.average_score)}`}>
                        {percent(row.average_score)}
                      </span>
                    ) : null}
                  </button>
                );
              })
            ) : (
              <p className="muted small">{t("reasoning.noModels")}</p>
            )}
          </div>
          {running && progress ? (
            <div className="accuracy-model-progress" data-testid="reasoning-progress">
              <div className="accuracy-model-progress-head">
                <span>
                  {t("reasoning.progress", {
                    done: progress.done,
                    total: progress.total,
                  })}
                </span>
                <span>
                  {Math.round(
                    (progress.total ? progress.done / progress.total : 0) * 100,
                  )}
                  %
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
            </div>
          ) : null}
        </div>
      </section>

      {result?.summary.length ? (
        <section className="panel accuracy-models">
          <header className="panel-head">
            <div>
              <h2>{t("reasoning.models.title")}</h2>
              <p>{t("reasoning.models.subtitle")}</p>
            </div>
          </header>
          <div className="accuracy-table-wrap">
            <table className="accuracy-table accuracy-model-table">
              <thead>
                <tr>
                  <th>{t("accuracy.table.model")}</th>
                  <th className="num">{t("reasoning.col.score")}</th>
                  <th className="num">{t("reasoning.col.passed")}</th>
                  <th className="num">{t("reasoning.col.f1")}</th>
                  <th className="num">{t("reasoning.col.precision")}</th>
                  <th className="num">{t("reasoning.col.recall")}</th>
                  <th className="num">{t("reasoning.col.format")}</th>
                  <th className="num">{t("reasoning.col.language")}</th>
                  <th className="num">{t("reasoning.col.grounded")}</th>
                  <th className="num">{t("reasoning.col.ttft")}</th>
                  <th className="num">{t("reasoning.col.p95")}</th>
                  <th className="num">{t("reasoning.col.fixtures")}</th>
                </tr>
              </thead>
              <tbody>
                {result.summary.map((row) => (
                  <tr key={row.model} className={row.model === bestModel ? "is-best" : ""}>
                    <td>
                      <strong>{row.model}</strong>
                      {row.model === bestModel ? (
                        <span className="badge badge-accent">{t("accuracy.table.best")}</span>
                      ) : null}
                    </td>
                    <td className="num">
                      <span className={`reasoning-score ${scoreTone(row.average_score)}`}>
                        {percent(row.average_score)}
                      </span>
                    </td>
                    <td className="num">
                      {row.passed}/{row.fixtures}
                    </td>
                    <td className="num">
                      {row.action_f1 !== null ? row.action_f1.toFixed(2) : "—"}
                    </td>
                    <td className="num">
                      {row.action_precision !== null
                        ? row.action_precision.toFixed(2)
                        : "—"}
                    </td>
                    <td className="num">
                      {row.action_recall !== null ? row.action_recall.toFixed(2) : "—"}
                    </td>
                    <td className="num">{percent(row.format_rate)}</td>
                    <td className="num">{percent(row.language_rate)}</td>
                    <td className="num">{percent(row.grounded_rate)}</td>
                    <td className="num">
                      {row.mean_ttft_ms !== null ? `${Math.round(row.mean_ttft_ms)} ms` : "—"}
                    </td>
                    <td className="num">
                      {row.p95_latency_ms ? `${Math.round(row.p95_latency_ms)} ms` : "—"}
                    </td>
                    <td className="num">
                      {row.fixtures - row.failures}/{row.fixtures}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="accuracy-coverage muted small">
            {t("reasoning.models.coverage")}
          </p>
        </section>
      ) : null}

      <section className="reasoning-scenarios">
        <header className="panel-head">
          <div>
            <h2>{t("reasoning.fixtures.title")}</h2>
            <p>{t("reasoning.fixtures.subtitle", { count: fixtures.length })}</p>
          </div>
        </header>
        <div className="reasoning-fixture-list">
          {fixtures.map((fixture) => (
            <FixtureResultRow
              key={fixture.id}
              fixture={fixture}
              rows={rowsByFixture.get(fixture.id) ?? []}
            />
          ))}
        </div>
      </section>
    </div>
  );
}
