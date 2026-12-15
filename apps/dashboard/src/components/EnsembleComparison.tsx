import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../lib/api";
import { languageFlag, languageName } from "../lib/format";
import { useI18n, type TranslationKey } from "../lib/i18n";
import type {
  AsrEvalResult,
  EnsembleClipRow,
  EnsembleEvalResponse,
  EnsemblePool,
  EnsembleSelection,
  EvalFixture,
} from "../lib/protocol";
import { Icon } from "./Icon";

const PAGE_SIZE = 25;

function percent(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `${(value * 100).toFixed(1)}%`;
}

function gainLabel(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const points = value * 100;
  const sign = points > 0 ? "+" : "";
  return `${sign}${points.toFixed(2)} pt`;
}

function werTone(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "";
  if (value <= 0.15) return "tone-ok";
  if (value <= 0.25) return "tone-warn";
  return "tone-bad";
}

function gainTone(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "";
  if (value > 0.0005) return "tone-ok";
  if (value < -0.005) return "tone-bad";
  return "tone-warn";
}

function sameModels(left: string[], right: string[]): boolean {
  if (left.length !== right.length) return false;
  return left.every((item, index) => item === right[index]);
}

function matchedPreset(presets: EnsemblePool[] | undefined, selection: EnsembleSelection) {
  return (
    presets?.find(
      (preset) =>
        sameModels(preset.models, selection.models) && preset.primary === selection.primary,
    )?.id ?? null
  );
}

function poolLabel(id: string, t: (key: TranslationKey) => string): string {
  return t(`accuracy.ensemble.pool.${id}` as TranslationKey);
}

function MetricCard({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: string;
}) {
  return (
    <div className="accuracy-ensemble-metric">
      <span>{label}</span>
      <strong className={tone}>{value}</strong>
      {hint ? <em>{hint}</em> : null}
    </div>
  );
}

function BreakdownTable({
  title,
  rows,
  language,
}: {
  title: string;
  rows: EnsembleSelection["breakdown"]["profile"];
  language: "en" | "de";
}) {
  const { t } = useI18n();
  return (
    <div className="accuracy-ensemble-breakdown">
      <h4>{title}</h4>
      <table className="accuracy-table accuracy-ensemble-table">
        <thead>
          <tr>
            <th>{t("accuracy.ensemble.group")}</th>
            <th className="num">{t("accuracy.table.wer")}</th>
            <th className="num">{t("accuracy.ensemble.oracle")}</th>
            <th className="num">{t("accuracy.table.fixtures")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((item) => (
            <tr key={item.key}>
              <td>
                {item.key === "auto"
                  ? t("common.auto")
                  : ["clean", "accented", "noisy"].includes(item.key)
                    ? t(`accuracy.profile.${item.key}` as TranslationKey)
                    : languageName(item.key, language)}
              </td>
              <td className={`num ${werTone(item.wer)}`}>{percent(item.wer)}</td>
              <td className="num">{percent(item.oracle)}</td>
              <td className="num">{item.clips}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ClipTable({
  rows,
  fixturesById,
}: {
  rows: EnsembleClipRow[];
  fixturesById: Map<string, EvalFixture>;
}) {
  const { t } = useI18n();
  const [page, setPage] = useState(1);

  const sorted = useMemo(
    () =>
      [...rows].sort((a, b) => {
        const werA = a.wer ?? Number.POSITIVE_INFINITY;
        const werB = b.wer ?? Number.POSITIVE_INFINITY;
        if (werA !== werB) return werB - werA;
        return a.fixture.localeCompare(b.fixture);
      }),
    [rows],
  );
  useEffect(() => setPage(1), [rows]);
  const pageCount = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const paged = sorted.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  return (
    <section className="accuracy-ensemble-clips">
      <header className="accuracy-ensemble-section-head">
        <h3>{t("accuracy.ensemble.clips")}</h3>
        <span className="muted small">{sorted.length}</span>
      </header>
      <div className="accuracy-ensemble-table-wrap">
        <table className="accuracy-table accuracy-ensemble-table">
          <thead>
            <tr>
              <th>{t("accuracy.ensemble.clip")}</th>
              <th className="num">{t("accuracy.ensemble.fused")}</th>
              <th>{t("accuracy.ensemble.bestSingle")}</th>
              <th className="num">{t("accuracy.ensemble.oracle")}</th>
              <th>{t("accuracy.ensemble.agreement")}</th>
            </tr>
          </thead>
          <tbody>
            {paged.map((row) => {
              const fixture = fixturesById.get(row.fixture);
              const title = fixture?.source.title ?? fixture?.id ?? row.fixture;
              return (
                <Fragment key={`${row.fixture}-${row.best_single_model ?? "none"}`}>
                  <tr>
                    <td>
                      <strong>{title}</strong>
                      <span className="accuracy-ensemble-clip-meta muted small">
                        {row.profile ?? "—"}
                        {row.language ? ` · ${languageFlag(row.language)} ${row.language}` : ""}
                      </span>
                    </td>
                    <td className={`num ${werTone(row.wer)}`}>{percent(row.wer)}</td>
                    <td>
                      <span className="accuracy-ensemble-best">
                        <strong>{row.best_single_model ?? "—"}</strong>
                        <em>{percent(row.best_single_wer)}</em>
                      </span>
                    </td>
                    <td className="num">{percent(row.oracle)}</td>
                    <td>
                      <span
                        className={`badge ${
                          row.primary_agreement ? "badge-accent" : "badge-muted"
                        }`}
                      >
                        {row.primary_agreement
                          ? t("accuracy.ensemble.agree")
                          : t("accuracy.ensemble.differs")}
                      </span>
                    </td>
                  </tr>
                  <tr className="accuracy-ensemble-detail-row">
                    <td colSpan={5}>
                      <details>
                        <summary>{t("accuracy.ensemble.candidateTranscripts")}</summary>
                        <div className="accuracy-ensemble-transcripts">
                          <div>
                            <span className="eyebrow">
                              {t("accuracy.ensemble.fusedTranscript")}
                            </span>
                            <p>{row.transcript || "—"}</p>
                          </div>
                          <div>
                            <span className="eyebrow">
                              {t("accuracy.ensemble.reference")}
                            </span>
                            <p>{row.reference || "—"}</p>
                          </div>
                          <div className="accuracy-ensemble-candidate-list">
                            {row.candidates.map((candidate) => (
                              <div
                                key={candidate.model}
                                className={`accuracy-ensemble-candidate${
                                  candidate.error ? " is-error" : ""
                                }`}
                              >
                                <header>
                                  <strong>{candidate.model}</strong>
                                  <span className="muted small">
                                    {percent(candidate.wer)}
                                    {candidate.p95_ms != null
                                      ? ` · ${Math.round(candidate.p95_ms)} ms`
                                      : ""}
                                    {candidate.error
                                      ? ` · ${t("accuracy.ensemble.error")}`
                                      : ""}
                                  </span>
                                </header>
                                <p>{candidate.error || candidate.text || "—"}</p>
                              </div>
                            ))}
                          </div>
                        </div>
                      </details>
                    </td>
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {pageCount > 1 ? (
        <nav className="accuracy-ensemble-pagination" aria-label={t("accuracy.pagination.label")}>
          <button
            type="button"
            className="button ghost tiny"
            onClick={() => setPage(currentPage - 1)}
            disabled={currentPage === 1}
          >
            {t("accuracy.ensemble.prev")}
          </button>
          <span className="muted small">
            {t("accuracy.ensemble.page", { page: currentPage, pages: pageCount })}
          </span>
          <button
            type="button"
            className="button ghost tiny"
            onClick={() => setPage(currentPage + 1)}
            disabled={currentPage === pageCount}
          >
            {t("accuracy.ensemble.next")}
          </button>
        </nav>
      ) : null}
    </section>
  );
}

export function EnsembleComparison({
  result,
  fixturesById,
  active,
}: {
  result: AsrEvalResult | null;
  fixturesById: Map<string, EvalFixture>;
  active: boolean;
}) {
  const { t, lang } = useI18n();
  const [report, setReport] = useState<EnsembleEvalResponse | null>(null);
  const [selection, setSelection] = useState<EnsembleSelection | null>(null);
  const [models, setModels] = useState<string[]>([]);
  const [primary, setPrimary] = useState("");
  const [activePreset, setActivePreset] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [computing, setComputing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);
  const loadedKeyRef = useRef("");

  const resultKey = result
    ? `${result.generated_at}:${result.rows.length}:${result.models.join("|")}`
    : "";

  useEffect(() => {
    if (!result) {
      loadedKeyRef.current = "";
      setReport(null);
      setSelection(null);
      return;
    }
    if (!active || loadedKeyRef.current === resultKey) return;
    let cancelled = false;
    const requestId = ++requestRef.current;
    setLoading(true);
    setError(null);
    api
      .asrEnsemble()
      .then((data) => {
        if (cancelled || requestRef.current !== requestId) return;
        loadedKeyRef.current = resultKey;
        setReport(data);
        setSelection(data.selection);
        setModels(data.selection.models);
        setPrimary(data.selection.primary);
        setActivePreset(matchedPreset(data.presets, data.selection));
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled || requestRef.current !== requestId) return;
        setLoading(false);
        setError(err instanceof Error ? err.message : t("accuracy.failed"));
      });
    return () => {
      cancelled = true;
    };
  }, [active, result, resultKey, t]);

  const applySelection = async (nextModels: string[], nextPrimary: string) => {
    if (!nextModels.length) return;
    const requestId = ++requestRef.current;
    setComputing(true);
    setError(null);
    try {
      const data = await api.asrEnsembleSelection(nextModels, nextPrimary || nextModels[0]);
      if (requestRef.current !== requestId) return;
      setSelection(data.selection);
      setModels(data.selection.models);
      setPrimary(data.selection.primary);
    } catch (err: unknown) {
      if (requestRef.current !== requestId) return;
      setError(err instanceof Error ? err.message : t("accuracy.failed"));
    } finally {
      if (requestRef.current === requestId) setComputing(false);
    }
  };

  const toggleModel = (model: string) => {
    const next = models.includes(model)
      ? models.filter((item) => item !== model)
      : [...models, model];
    if (!next.length) return;
    const nextPrimary = next.includes(primary) ? primary : next[0];
    setModels(next);
    setPrimary(nextPrimary);
    setActivePreset(null);
    void applySelection(next, nextPrimary);
  };

  const usePreset = (preset: EnsemblePool) => {
    setModels(preset.models);
    setPrimary(preset.primary);
    setActivePreset(preset.id);
    void applySelection(preset.models, preset.primary);
  };

  if (!result) {
    return (
      <section className="panel empty accuracy-ensemble-empty" data-testid="ensemble-empty">
        <Icon name="sparkles" size={22} />
        <div>
          <h2>{t("accuracy.ensemble.title")}</h2>
          <p>{t("accuracy.ensemble.empty")}</p>
        </div>
      </section>
    );
  }

  if (loading && !report) {
    return (
      <section className="panel accuracy-loading" data-testid="ensemble-loading">
        <span className="accuracy-spinner" aria-hidden="true" />
        <div>
          <h2>{t("accuracy.ensemble.title")}</h2>
          <p>{t("accuracy.ensemble.loading")}</p>
        </div>
      </section>
    );
  }

  const metrics = selection?.metrics;

  return (
    <section className="panel accuracy-ensemble" data-testid="ensemble-comparison">
      <header className="panel-head accuracy-ensemble-head">
        <div>
          <h2>{t("accuracy.ensemble.title")}</h2>
          <p>{t("accuracy.ensemble.subtitle")}</p>
        </div>
        {computing ? (
          <span className="accuracy-run-state state-running">
            <i aria-hidden="true" />
            {t("accuracy.ensemble.computing")}
          </span>
        ) : null}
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

      {report?.presets?.length ? (
        <section className="accuracy-ensemble-section">
          <h3>{t("accuracy.ensemble.presets")}</h3>
          <div className="accuracy-ensemble-presets">
            {report.presets.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className={`accuracy-ensemble-preset${
                  activePreset === preset.id ? " is-active" : ""
                }`}
                onClick={() => usePreset(preset)}
                data-testid={`ensemble-preset-${preset.id}`}
              >
                <span className="eyebrow">{poolLabel(preset.id, t)}</span>
                <strong>{percent(preset.metrics.rover)}</strong>
                <span className="accuracy-ensemble-preset-models muted small">
                  {preset.models.join(" + ")}
                </span>
                <span className="accuracy-ensemble-preset-meta small">
                  <em className="muted">{t("accuracy.ensemble.bestSingle")}</em>{" "}
                  {percent(preset.metrics.best_single)}
                  <span className={gainTone(preset.metrics.gain)}>
                    {gainLabel(preset.metrics.gain)}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      <section className="accuracy-ensemble-section accuracy-ensemble-config">
        <div className="accuracy-ensemble-config-head">
          <div className="accuracy-ensemble-field">
            <span className="eyebrow">{t("accuracy.ensemble.primary")}</span>
            <select
              value={primary}
              onChange={(event) => {
                const nextPrimary = event.target.value;
                setPrimary(nextPrimary);
                setActivePreset(null);
                void applySelection(models, nextPrimary);
              }}
              disabled={!models.length || computing}
              data-testid="ensemble-primary"
            >
              {models.map((model) => (
                <option key={model} value={model}>
                  {model}
                </option>
              ))}
            </select>
          </div>
          <div className="accuracy-ensemble-field accuracy-ensemble-models">
            <span className="eyebrow">{t("accuracy.ensemble.candidates")}</span>
            <div className="accuracy-ensemble-model-list">
              {(report?.available_models ?? []).map((model) => {
                const active = models.includes(model);
                return (
                  <label
                    key={model}
                    className={`accuracy-model${active ? " is-selected" : ""}`}
                  >
                    <input
                      type="checkbox"
                      checked={active}
                      onChange={() => toggleModel(model)}
                      disabled={computing}
                    />
                    <span className="accuracy-model-dot" aria-hidden="true" />
                    <span>{model}</span>
                    <em className="muted">
                      {(report?.weights?.[model] ?? 0).toFixed(2)}
                    </em>
                  </label>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {metrics && selection ? (
        <>
          <section className="accuracy-ensemble-metrics">
            <MetricCard
              label={t("accuracy.ensemble.fused")}
              value={percent(metrics.rover)}
              hint={`${metrics.clips} ${t("accuracy.stats.clips")}`}
              tone={werTone(metrics.rover)}
            />
            <MetricCard
              label={t("accuracy.ensemble.bestSingle")}
              value={percent(metrics.best_single)}
              hint={metrics.best_single_model ?? "—"}
              tone={werTone(metrics.best_single)}
            />
            <MetricCard
              label={t("accuracy.ensemble.oracle")}
              value={percent(metrics.oracle)}
            />
            <MetricCard
              label={t("accuracy.ensemble.gain")}
              value={gainLabel(metrics.gain)}
              tone={gainTone(metrics.gain)}
            />
            <MetricCard
              label={t("accuracy.ensemble.agreement")}
              value={percent(metrics.primary_agreement_rate)}
            />
          </section>

          <section className="accuracy-ensemble-section">
            <h3>{t("accuracy.ensemble.breakdown")}</h3>
            <div className="accuracy-ensemble-breakdowns">
              <BreakdownTable
                title={t("accuracy.ensemble.byProfile")}
                rows={selection.breakdown.profile}
                language={lang}
              />
              <BreakdownTable
                title={t("accuracy.ensemble.byLanguage")}
                rows={selection.breakdown.language}
                language={lang}
              />
            </div>
          </section>

          <ClipTable rows={selection.rows} fixturesById={fixturesById} />
        </>
      ) : null}
    </section>
  );
}
