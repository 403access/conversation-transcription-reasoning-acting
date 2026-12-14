import { useEffect, useMemo, useState } from "react";
import { Icon } from "./Icon";
import { languageName } from "../lib/format";
import { useI18n } from "../lib/i18n";
import type { AsrEvalStatus, EvalFixture, EvalModelSummary, EvalRow } from "../lib/protocol";

type Progress = { done: number; total: number };

function percent(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `${(value * 100).toFixed(1)}%`;
}

function engineForModel(model: string): string {
  if (model === "parakeet-tdt-0.6b-v3") return "sherpa-onnx";
  if (model === "apple-speech") return "apple-speech";
  return "faster-whisper";
}

function placeholder(model: string): EvalModelSummary {
  return {
    model,
    engine: engineForModel(model),
    fixtures: 0,
    wer: null,
    p95_ms: 0,
    mean_realtime_factor: null,
    failures: 0,
  };
}

function aggregate(rows: EvalRow[]): { wer: number | null; clips: number } {
  let errors = 0;
  let words = 0;
  for (const row of rows) {
    if (row.wer === null || !row.reference_words) continue;
    errors += row.wer * row.reference_words;
    words += row.reference_words;
  }
  return { wer: words ? errors / words : null, clips: rows.length };
}

function ProgressBar({
  progress,
  testId,
  label,
}: {
  progress: Progress;
  testId?: string;
  label?: string;
}) {
  const { t } = useI18n();
  const ratio = progress.total ? progress.done / progress.total : 0;
  return (
    <div className="accuracy-model-progress" data-testid={testId}>
      <div className="accuracy-model-progress-head">
        <span>{label ?? t("accuracy.progress", { done: progress.done, total: progress.total })}</span>
        <span>{Math.round(ratio * 100)}%</span>
      </div>
      <div
        className="accuracy-bar"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={progress.total}
        aria-valuenow={progress.done}
      >
        <span style={{ width: `${ratio * 100}%` }} />
      </div>
    </div>
  );
}

function ModelDetail({
  row,
  installed,
  selectedForRun,
  rows,
  fixturesById,
  progress,
  running,
  runState,
  onToggleSelected,
}: {
  row: EvalModelSummary;
  installed: boolean;
  selectedForRun: boolean;
  rows: EvalRow[];
  fixturesById: Map<string, EvalFixture>;
  progress: Progress | null;
  running: boolean;
  runState: string | null;
  onToggleSelected: () => void;
}) {
  const { t, lang } = useI18n();
  const profiles = useMemo(() => {
    const buckets = new Map<string, EvalRow[]>();
    for (const rowItem of rows) {
      const fixture = fixturesById.get(rowItem.fixture);
      const profile = fixture?.profile ?? rowItem.profile;
      const bucket = buckets.get(profile) ?? [];
      bucket.push(rowItem);
      buckets.set(profile, bucket);
    }
    return ["clean", "accented", "noisy"].map((profile) => ({
      profile,
      stats: aggregate(buckets.get(profile) ?? []),
    }));
  }, [fixturesById, rows]);

  const languages = useMemo(() => {
    const buckets = new Map<string, EvalRow[]>();
    for (const rowItem of rows) {
      const fixture = fixturesById.get(rowItem.fixture);
      const code = (fixture?.language ?? rowItem.language ?? "auto").split("-")[0];
      const bucket = buckets.get(code) ?? [];
      bucket.push(rowItem);
      buckets.set(code, bucket);
    }
    return [...buckets.entries()]
      .map(([code, items]) => ({ code, stats: aggregate(items) }))
      .sort((a, b) => b.stats.clips - a.stats.clips)
      .slice(0, 8);
  }, [fixturesById, rows]);

  return (
    <aside className="accuracy-model-detail">
      <header>
        <span className="eyebrow">{t("accuracy.model.detail.title")}</span>
        <h3>{row.model}</h3>
        <div className="accuracy-model-detail-badges">
          <span className="badge badge-muted">{row.engine}</span>
          <span className={`badge ${installed ? "badge-accent" : "badge-muted"}`}>
            {installed ? t("accuracy.models.installed") : t("accuracy.models.missing")}
          </span>
        </div>
      </header>

      <label className="accuracy-model-detail-include">
        <input
          type="checkbox"
          checked={selectedForRun}
          onChange={onToggleSelected}
          disabled={running}
        />
        <span>{t("accuracy.model.detail.include")}</span>
      </label>

      {running && selectedForRun && progress ? (
        <>
          <span
            className={`accuracy-run-state state-${
              progress.done === 0
                ? "queued"
                : progress.done >= progress.total
                  ? "done"
                  : "running"
            }`}
          >
            <i aria-hidden="true" />
            {t(
              `accuracy.models.state.${
                progress.done === 0
                  ? "queued"
                  : progress.done >= progress.total
                    ? "done"
                    : "running"
              }` as "accuracy.models.state.running",
            )}
          </span>
          <ProgressBar progress={progress} />
        </>
      ) : null}
      {!running && runState ? (
        <>
          <span className={`accuracy-run-state state-${runState}`}>
            <i aria-hidden="true" />
            {t(`accuracy.models.state.${runState}` as "accuracy.models.state.running")}
          </span>
          {runState === "running" && progress ? (
            <ProgressBar
              progress={progress}
              testId="model-detail-progress"
              label={t("accuracy.models.progress", {
                done: progress.done,
                total: progress.total,
              })}
            />
          ) : null}
        </>
      ) : null}
      {!running && selectedForRun && !runState ? (
        <p className="accuracy-model-detail-hint muted small">
          {t("accuracy.model.detail.inRun")}
        </p>
      ) : null}

      <dl className="accuracy-model-metrics">
        <div>
          <dt>{t("accuracy.table.wer")}</dt>
          <dd>{percent(row.wer)}</dd>
        </div>
        <div>
          <dt>{t("accuracy.table.p95")}</dt>
          <dd>{row.fixtures ? `${Math.round(row.p95_ms)} ms` : "—"}</dd>
        </div>
        <div>
          <dt>{t("accuracy.table.rtf")}</dt>
          <dd>
            {row.mean_realtime_factor ? `${row.mean_realtime_factor.toFixed(1)}×` : "—"}
          </dd>
        </div>
        <div>
          <dt>{t("accuracy.table.fixtures")}</dt>
          <dd>{row.fixtures || "—"}</dd>
        </div>
        <div>
          <dt>{t("accuracy.model.detail.failures")}</dt>
          <dd>{row.fixtures ? row.failures : "—"}</dd>
        </div>
      </dl>

      <p className="accuracy-model-detail-description muted small">
        {t(`accuracy.model.desc.${row.engine}` as "accuracy.model.desc.faster-whisper")}
      </p>

      {rows.length ? (
        <>
          <section className="accuracy-model-detail-section">
            <h4>{t("accuracy.model.detail.byProfile")}</h4>
            <div className="accuracy-model-breakdown">
              {profiles.map(({ profile, stats }) => (
                <div key={profile} className="accuracy-model-breakdown-row">
                  <span className={`profile-pill profile-${profile}`}>
                    {t(`accuracy.profile.${profile}` as "accuracy.profile.clean")}
                  </span>
                  <span className="accuracy-model-breakdown-track">
                    <i
                      style={{
                        width: `${Math.min(100, ((stats.wer ?? 0) / 0.6) * 100)}%`,
                      }}
                    />
                  </span>
                  <span className="accuracy-model-breakdown-value">
                    {percent(stats.wer)}
                    <em>{stats.clips}</em>
                  </span>
                </div>
              ))}
            </div>
          </section>

          {languages.length > 1 ? (
            <section className="accuracy-model-detail-section">
              <h4>{t("accuracy.model.detail.byLanguage")}</h4>
              <div className="accuracy-model-breakdown">
                {languages.map(({ code, stats }) => (
                  <div key={code} className="accuracy-model-breakdown-row">
                    <span className="accuracy-model-breakdown-label">
                      {code === "auto" ? t("common.auto") : languageName(code, lang)}
                    </span>
                    <span className="accuracy-model-breakdown-track">
                      <i
                        style={{
                          width: `${Math.min(100, ((stats.wer ?? 0) / 0.6) * 100)}%`,
                        }}
                      />
                    </span>
                    <span className="accuracy-model-breakdown-value">
                      {percent(stats.wer)}
                      <em>{stats.clips}</em>
                    </span>
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </>
      ) : (
        <p className="accuracy-model-detail-empty muted small">
          {t("accuracy.model.detail.notScored")}
        </p>
      )}

      <details className="accuracy-glossary">
        <summary>{t("accuracy.glossary.title")}</summary>
        <dl>
          <div>
            <dt>
              <abbr title={t("accuracy.glossary.wer")}>{t("accuracy.table.wer")}</abbr>
            </dt>
            <dd>{t("accuracy.glossary.wer")}</dd>
          </div>
          <div>
            <dt>
              <abbr title={t("accuracy.glossary.p95")}>{t("accuracy.table.p95")}</abbr>
            </dt>
            <dd>{t("accuracy.glossary.p95")}</dd>
          </div>
          <div>
            <dt>
              <abbr title={t("accuracy.glossary.rtf")}>{t("accuracy.table.rtf")}</abbr>
            </dt>
            <dd>{t("accuracy.glossary.rtf")}</dd>
          </div>
        </dl>
      </details>
    </aside>
  );
}

export function ModelComparison({
  available,
  installed,
  summary,
  resultRows,
  fixturesById,
  selected,
  onToggleSelected,
  onSelectInstalled,
  onClear,
  running,
  progress,
  modelProgress,
  onRun,
  best,
  scoredClips,
  totalClips,
  externalStatus,
}: {
  available: string[];
  installed: string[];
  summary: EvalModelSummary[];
  resultRows: EvalRow[];
  fixturesById: Map<string, EvalFixture>;
  selected: string[];
  onToggleSelected: (model: string) => void;
  onSelectInstalled: () => void;
  onClear: () => void;
  running: boolean;
  progress: Progress | null;
  modelProgress: Record<string, Progress>;
  onRun: () => void;
  best: string | null;
  scoredClips: number;
  totalClips: number;
  externalStatus: AsrEvalStatus;
}) {
  const { t } = useI18n();
  const [selectedModel, setSelectedModel] = useState<string | null>(null);

  const models = useMemo(() => {
    const list = [...available];
    const seen = new Set(list);
    for (const row of summary) {
      if (!seen.has(row.model)) {
        seen.add(row.model);
        list.push(row.model);
      }
    }
    return list;
  }, [available, summary]);

  const rowsByModel = useMemo(() => {
    const map = new Map<string, EvalModelSummary>();
    for (const row of summary) map.set(row.model, row);
    return map;
  }, [summary]);

  useEffect(() => {
    if (!models.length) return;
    if (!selectedModel || !models.includes(selectedModel)) setSelectedModel(models[0]);
  }, [models, selectedModel]);

  const benchmarkRunning = running || externalStatus.running;
  const externalModels = externalStatus.models ?? [];
  const externalProgress =
    !running && externalStatus.running && externalModels.length
      ? { done: externalStatus.completed?.length ?? 0, total: externalModels.length }
      : null;
  const effectiveProgress = running ? progress : externalProgress;
  const selectedRow = selectedModel ? rowsByModel.get(selectedModel) ?? placeholder(selectedModel) : null;
  const selectedDetailRows = useMemo(
    () => (selectedModel ? resultRows.filter((row) => row.model === selectedModel) : []),
    [resultRows, selectedModel],
  );

  return (
    <section className="panel accuracy-models">
      <header className="panel-head accuracy-models-head">
        <div>
          <h2>{t("accuracy.summary.title")}</h2>
          <p>{t("accuracy.summary.subtitle")}</p>
        </div>
        <div className="accuracy-model-actions">
          <button
            type="button"
            className="button ghost tiny"
            onClick={onSelectInstalled}
            disabled={running || !installed.length}
          >
            {t("accuracy.models.selectInstalled")}
          </button>
          <button
            type="button"
            className="button ghost tiny"
            onClick={onClear}
            disabled={benchmarkRunning || !selected.length}
          >
            {t("accuracy.models.clear")}
          </button>
          <button
            type="button"
            className="button primary"
            onClick={onRun}
            disabled={benchmarkRunning || !selected.length}
            data-testid="eval-run"
          >
            <Icon name={running ? "bolt" : "gauge"} size={16} />
            {benchmarkRunning
              ? t("accuracy.running")
              : t("accuracy.models.run", { count: selected.length })}
          </button>
        </div>
      </header>

      {effectiveProgress ? (
        <ProgressBar
          progress={effectiveProgress}
          testId="model-progress"
          label={
            running
              ? undefined
              : t("accuracy.models.progress", {
                  done: effectiveProgress.done,
                  total: effectiveProgress.total,
                })
          }
        />
      ) : null}

      <div className="accuracy-model-stage">
        <div className="accuracy-model-list">
          <table className="accuracy-table accuracy-model-table">
            <thead>
              <tr>
                <th className="accuracy-model-select" aria-label={t("accuracy.models.select")}>
                  <Icon name="check" size={13} />
                </th>
                <th>{t("accuracy.table.model")}</th>
                <th>{t("accuracy.models.status")}</th>
                <th>{t("accuracy.table.engine")}</th>
                <th className="num">
                  <abbr title={t("accuracy.glossary.wer")}>{t("accuracy.table.wer")}</abbr>
                </th>
                <th className="num">
                  <abbr title={t("accuracy.glossary.p95")}>{t("accuracy.table.p95")}</abbr>
                </th>
                <th className="num">
                  <abbr title={t("accuracy.glossary.rtf")}>{t("accuracy.table.rtf")}</abbr>
                </th>
                <th className="num">{t("accuracy.table.fixtures")}</th>
              </tr>
            </thead>
            <tbody>
              {models.map((model) => {
                const row = rowsByModel.get(model) ?? placeholder(model);
                const isInstalled = installed.includes(model);
                const isSelected = selected.includes(model);
                const isDetail = selectedModel === model;
                const rowProgress = modelProgress[model];
                const localState =
                  running && isSelected
                    ? !progress || progress.done === 0
                      ? "queued"
                      : progress.done >= progress.total
                        ? "done"
                        : "running"
                    : null;
                const externalState =
                  !running && externalStatus.running
                    ? externalStatus.current === model
                      ? "running"
                      : externalStatus.queued?.includes(model)
                        ? "queued"
                        : externalStatus.completed?.includes(model)
                          ? "done"
                          : null
                    : null;
                const runState = localState ?? externalState;
                return (
                  <tr
                    key={model}
                    className={`${isDetail ? "is-selected" : ""}${row.model === best ? " is-best" : ""}`}
                    onClick={() => setSelectedModel(model)}
                  >
                    <td className="accuracy-model-select" onClick={(event) => event.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => onToggleSelected(model)}
                        disabled={running}
                        aria-label={`${t("accuracy.models.select")} ${model}`}
                      />
                    </td>
                    <td>
                      <strong>{model}</strong>
                      {model === best ? (
                        <span className="badge badge-accent">{t("accuracy.table.best")}</span>
                      ) : null}
                    </td>
                    <td>
                      <span className="accuracy-model-statuses">
                        <span className={`badge ${isInstalled ? "badge-muted" : "badge-warn"}`}>
                          {isInstalled
                            ? t("accuracy.models.installedShort")
                            : t("accuracy.models.missing")}
                        </span>
                        {runState ? (
                          <span className={`accuracy-run-state state-${runState}`}>
                            <i aria-hidden="true" />
                            {t(`accuracy.models.state.${runState}` as "accuracy.models.state.running")}
                          </span>
                        ) : null}
                      </span>
                    </td>
                    <td className="muted">{row.engine}</td>
                    <td className="num">{percent(row.wer)}</td>
                    <td className="num">{row.fixtures ? `${Math.round(row.p95_ms)} ms` : "—"}</td>
                    <td className="num">
                      {row.mean_realtime_factor ? `${row.mean_realtime_factor.toFixed(1)}×` : "—"}
                    </td>
                    <td className="num">
                      {running && isSelected && rowProgress ? (
                        <span className="accuracy-model-row-progress">
                          {rowProgress.done}/{rowProgress.total}
                        </span>
                      ) : row.fixtures ? (
                        row.fixtures
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {scoredClips && scoredClips < totalClips ? (
            <p className="accuracy-coverage muted small">
              {t("accuracy.summary.coverage", { scored: scoredClips, total: totalClips })}
            </p>
          ) : null}
        </div>

        {selectedRow ? (
          <ModelDetail
            row={selectedRow}
            installed={installed.includes(selectedRow.model)}
            selectedForRun={selected.includes(selectedRow.model)}
            rows={selectedDetailRows}
            fixturesById={fixturesById}
            progress={modelProgress[selectedRow.model] ?? progress ?? externalProgress}
            running={running}
            runState={(() => {
              if (!externalStatus.running || running) return null;
              if (externalStatus.current === selectedRow.model) return "running";
              if (externalStatus.queued?.includes(selectedRow.model)) return "queued";
              if (externalStatus.completed?.includes(selectedRow.model)) return "done";
              return null;
            })()}
            onToggleSelected={() => onToggleSelected(selectedRow.model)}
          />
        ) : null}
      </div>
    </section>
  );
}
