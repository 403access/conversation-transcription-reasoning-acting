import { useEffect, useMemo, useState } from "react";
import { Icon } from "./Icon";
import { languageName } from "../lib/format";
import { useI18n } from "../lib/i18n";
import type { AsrEvalStatus, EvalFixture, EvalModelSummary, EvalRow } from "../lib/protocol";

type Progress = {
  done: number;
  total: number;
  duration_s?: number;
  total_duration_s?: number;
  unit?: "clips" | "models";
};

type RunState = "running" | "queued" | "done";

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

function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return "—";
  if (seconds < 60) return `${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)} s`;
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds % 60);
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

function pooledPercentile(values: number[], percentile: number): number {
  if (!values.length) return 0;
  const ordered = [...values].sort((a, b) => a - b);
  const index = Math.max(0, Math.ceil((percentile / 100) * ordered.length) - 1);
  return ordered[Math.min(index, ordered.length - 1)];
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

function summariseLiveRows(
  model: string,
  rows: EvalRow[],
  engine?: string,
): EvalModelSummary {
  const stats = aggregate(rows);
  const latencies = rows.flatMap((row) =>
    row.latencies_ms?.length ? row.latencies_ms : [row.p95_ms],
  );
  const factors = rows
    .map((row) => row.realtime_factor)
    .filter((value): value is number => value !== null && Number.isFinite(value));
  return {
    model,
    engine: engine ?? rows[0]?.engine ?? engineForModel(model),
    fixtures: rows.length,
    wer: stats.wer,
    p95_ms: pooledPercentile(latencies, 95),
    mean_realtime_factor: factors.length
      ? factors.reduce((sum, value) => sum + value, 0) / factors.length
      : null,
    failures: rows.filter((row) => Boolean(row.error)).length,
  };
}

function ProgressBar({
  progress,
  testId,
  label,
  detail,
}: {
  progress: Progress;
  testId?: string;
  label?: string;
  detail?: string;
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
      {detail ? <span className="accuracy-model-progress-detail">{detail}</span> : null}
    </div>
  );
}

function groupRowsByModel(rows: EvalRow[]): Map<string, EvalRow[]> {
  const map = new Map<string, EvalRow[]>();
  for (const row of rows) {
    const bucket = map.get(row.model) ?? [];
    bucket.push(row);
    map.set(row.model, bucket);
  }
  return map;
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
  runState: RunState | null;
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

  const rankedRows = useMemo(
    () =>
      [...rows].sort((a, b) => {
        if (Boolean(a.error) !== Boolean(b.error)) return a.error ? -1 : 1;
        const werA = a.wer ?? Number.POSITIVE_INFINITY;
        const werB = b.wer ?? Number.POSITIVE_INFINITY;
        if (werA !== werB) return werB - werA;
        return a.fixture.localeCompare(b.fixture);
      }),
    [rows],
  );

  const progressLabel =
    progress?.unit === "models"
      ? t("accuracy.models.progress", { done: progress.done, total: progress.total })
      : progress
        ? t("accuracy.progress", { done: progress.done, total: progress.total })
        : undefined;
  const progressDetail =
    progress &&
    progress.unit !== "models" &&
    typeof progress.duration_s === "number" &&
    typeof progress.total_duration_s === "number"
      ? t("accuracy.progress.content", {
          duration: formatDuration(progress.duration_s),
          total: formatDuration(progress.total_duration_s),
        })
      : undefined;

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

      {runState ? (
        <>
          <span className={`accuracy-run-state state-${runState}`}>
            <i aria-hidden="true" />
            {t(`accuracy.models.state.${runState}` as "accuracy.models.state.running")}
          </span>
          {progress ? (
            <ProgressBar
              progress={progress}
              testId="model-detail-progress"
              label={progressLabel}
              detail={progressDetail}
            />
          ) : null}
        </>
      ) : progress ? (
        <ProgressBar
          progress={progress}
          testId="model-detail-progress"
          label={progressLabel}
          detail={progressDetail}
        />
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

          <section className="accuracy-model-detail-section">
            <div className="accuracy-model-detail-section-head">
              <h4>{t("accuracy.model.detail.perVideo")}</h4>
              <span className="muted small">{rows.length}</span>
            </div>
            <ul className="accuracy-model-clip-list" data-testid="model-detail-rows">
              {rankedRows.map((rowItem) => {
                const fixture = fixturesById.get(rowItem.fixture);
                const title = fixture?.source.title ?? fixture?.id ?? rowItem.fixture;
                return (
                  <li
                    key={`${rowItem.fixture}-${rowItem.model}`}
                    className={`accuracy-model-clip-row${rowItem.error ? " is-error" : ""}`}
                    data-testid="model-detail-row"
                    data-fixture={rowItem.fixture}
                    title={rowItem.error ?? title}
                  >
                    <span className="accuracy-model-clip-title">{title}</span>
                    <span className="accuracy-model-clip-values">
                      <strong className={werTone(rowItem.wer)}>{percent(rowItem.wer)}</strong>
                      <em>
                        {rowItem.error
                          ? t("accuracy.model.detail.failedShort")
                          : `${Math.round(rowItem.p95_ms)} ms`}
                      </em>
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      ) : (
        <p className="accuracy-model-detail-empty muted small">
          {runState === "running" || runState === "queued"
            ? t("accuracy.model.detail.waiting")
            : t("accuracy.model.detail.notScored")}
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
  liveRows,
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
  liveRows: EvalRow[];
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

  const localRowsByModel = useMemo(() => groupRowsByModel(liveRows), [liveRows]);
  const externalRowsByModel = useMemo(
    () => groupRowsByModel(externalStatus.rows ?? []),
    [externalStatus.rows],
  );
  const effectiveRowsByModel = useMemo(() => {
    const map = new Map(rowsByModel);
    if (running) {
      for (const [model, live] of localRowsByModel) {
        if (live.length && selected.includes(model)) {
          map.set(model, summariseLiveRows(model, live, map.get(model)?.engine));
        }
      }
      return map;
    }
    const completed = new Set(externalStatus.completed ?? []);
    for (const [model, live] of externalRowsByModel) {
      if (!live.length) continue;
      const existing = map.get(model);
      if (completed.has(model)) {
        if (!existing) map.set(model, summariseLiveRows(model, live));
        continue;
      }
      if (externalStatus.current === model || !existing) {
        map.set(model, summariseLiveRows(model, live, existing?.engine));
      }
    }
    return map;
  }, [
    externalRowsByModel,
    externalStatus.completed,
    externalStatus.current,
    localRowsByModel,
    rowsByModel,
    running,
    selected,
  ]);

  const totalFixtureDuration = useMemo(() => {
    let total = 0;
    for (const fixture of fixturesById.values()) total += fixture.duration_s ?? 0;
    return total;
  }, [fixturesById]);

  useEffect(() => {
    if (!models.length) return;
    if (!selectedModel || !models.includes(selectedModel)) setSelectedModel(models[0]);
  }, [models, selectedModel]);

  const benchmarkRunning = running || externalStatus.running;
  const externalModels = externalStatus.models ?? [];
  const externalProgress = (
    !running && externalStatus.running && externalModels.length
      ? {
          done: externalStatus.completed?.length ?? 0,
          total: externalModels.length,
          unit: "models" as const,
        }
      : null
  );
  const effectiveProgress = running ? progress : externalProgress;

  const externalStateFor = (model: string): RunState | null => {
    if (running || !externalStatus.running) return null;
    if (externalStatus.completed?.includes(model)) return "done";
    if (externalStatus.current === model) return "running";
    if (externalStatus.queued?.includes(model)) return "queued";
    return null;
  };

  const selectedRow = selectedModel
    ? effectiveRowsByModel.get(selectedModel) ?? placeholder(selectedModel)
    : null;
  const selectedStoredRows = useMemo(
    () => (selectedModel ? resultRows.filter((row) => row.model === selectedModel) : []),
    [resultRows, selectedModel],
  );
  const selectedLocalRows = selectedModel ? localRowsByModel.get(selectedModel) ?? [] : [];
  const selectedExternalRows = selectedModel
    ? externalRowsByModel.get(selectedModel) ?? []
    : [];
  const selectedExternalState = selectedModel ? externalStateFor(selectedModel) : null;
  const selectedLocalState: RunState | null =
    running && selectedModel && selected.includes(selectedModel)
      ? !progress || progress.done === 0
        ? "queued"
        : progress.done >= progress.total
          ? "done"
          : "running"
      : null;
  const selectedRunState = selectedLocalState ?? selectedExternalState;
  const selectedDetailRows = running
    ? selectedLocalRows
    : selectedExternalState === "running"
      ? selectedExternalRows
      : selectedStoredRows.length
        ? selectedStoredRows
        : selectedExternalRows;

  let selectedProgress: Progress | null = null;
  if (selectedModel) {
    if (running) {
      if (selected.includes(selectedModel)) {
        const current = modelProgress[selectedModel] ?? progress;
        selectedProgress = current ? { ...current, unit: "clips" } : null;
      }
    } else if (selectedExternalState === "running") {
      const statusProgress = externalStatus.progress?.[selectedModel];
      if (statusProgress) {
        selectedProgress = { ...statusProgress, unit: "clips" };
      } else if (selectedDetailRows.length) {
        selectedProgress = {
          done: selectedDetailRows.length,
          total: totalClips || selectedDetailRows.length,
          unit: "clips",
        };
      } else if (externalProgress) {
        selectedProgress = externalProgress;
      }
    } else if (selectedExternalState === "done") {
      const statusProgress = externalStatus.progress?.[selectedModel];
      if (statusProgress) {
        selectedProgress = { ...statusProgress, unit: "clips" };
      } else if (selectedRow && (selectedRow.fixtures > 0 || selectedDetailRows.length)) {
        const done = selectedRow.fixtures || selectedDetailRows.length;
        selectedProgress = { done, total: totalClips || done, unit: "clips" };
      }
    } else {
      const statusProgress = externalStatus.progress?.[selectedModel];
      if (statusProgress && externalStatus.running) {
        selectedProgress = { ...statusProgress, unit: "clips" };
      } else if (selectedRow && (selectedRow.fixtures > 0 || selectedDetailRows.length)) {
        const done = selectedRow.fixtures || selectedDetailRows.length;
        selectedProgress = { done, total: totalClips || done, unit: "clips" };
      }
    }
  }
  if (selectedProgress && selectedProgress.unit !== "models") {
    if (
      selectedProgress.duration_s === undefined ||
      selectedProgress.total_duration_s === undefined
    ) {
      const processed = new Set(selectedDetailRows.map((row) => row.fixture));
      let doneDuration = 0;
      for (const fixtureId of processed) {
        doneDuration += fixturesById.get(fixtureId)?.duration_s ?? 0;
      }
      selectedProgress = {
        ...selectedProgress,
        duration_s: selectedProgress.duration_s ?? doneDuration,
        total_duration_s:
          selectedProgress.total_duration_s ?? (totalFixtureDuration || undefined),
      };
    }
  }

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
                const row = effectiveRowsByModel.get(model) ?? placeholder(model);
                const isInstalled = installed.includes(model);
                const isSelected = selected.includes(model);
                const isDetail = selectedModel === model;
                const rowProgress = modelProgress[model];
                const externalRowProgress = externalStatus.progress?.[model];
                const localState: RunState | null =
                  running && isSelected
                    ? !progress || progress.done === 0
                      ? "queued"
                      : progress.done >= progress.total
                        ? "done"
                        : "running"
                    : null;
                const externalState = externalStateFor(model);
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
                      ) : !running &&
                        externalRowProgress &&
                        (runState === "running" || runState === "queued") ? (
                        <span className="accuracy-model-row-progress">
                          {externalRowProgress.done}/{externalRowProgress.total}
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
            progress={selectedProgress}
            running={running}
            runState={selectedRunState}
            onToggleSelected={() => onToggleSelected(selectedRow.model)}
          />
        ) : null}
      </div>
    </section>
  );
}
