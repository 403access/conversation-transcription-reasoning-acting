import { useMemo, useState, type ReactNode } from "react";
import { languageFlag, languageName } from "../lib/format";
import { useI18n, type TranslationKey } from "../lib/i18n";
import type { EvalFixture, EvalModelSummary, EvalRow } from "../lib/protocol";

type Dimension = "language" | "speakers" | "kind" | "profile" | "decade" | "duration";
type Metric = "wer" | "p95";

const DIMENSIONS: Dimension[] = [
  "language",
  "speakers",
  "kind",
  "profile",
  "decade",
  "duration",
];

const DURATION_BUCKETS = ["0-15", "15-30", "30-60", "60+"] as const;

const MODEL_COLORS = [
  "#5cf2b6",
  "#7ab7ff",
  "#ffd166",
  "#ff8fab",
  "#c3a6ff",
  "#7ee3e6",
  "#f4a261",
  "#a3d977",
  "#e6e6e6",
  "#ff6b6b",
];

type ModelValue = {
  wer: number | null;
  p95: number | null;
  clips: number;
  errors: number;
  words: number;
};
type Bucket = { key: string; label: string; sort: number; clips: number; models: Record<string, ModelValue> };

type ScoredPoint = { fixture: EvalFixture; row: EvalRow };

function percent(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `${(value * 100).toFixed(1)}%`;
}

function fixtureYear(fixture: EvalFixture): number | null {
  if (fixture.content?.year) return fixture.content.year;
  if (fixture.source.year) return fixture.source.year;
  return null;
}

function durationBucket(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return "0-15";
  if (seconds < 15) return "0-15";
  if (seconds < 30) return "15-30";
  if (seconds < 60) return "30-60";
  return "60+";
}

function bucketKey(fixture: EvalFixture, dimension: Dimension): string {
  switch (dimension) {
    case "language":
      return (fixture.language ?? "auto").split("-")[0];
    case "speakers":
      return String(fixture.content?.speakers ?? 1);
    case "kind":
      return fixture.content?.kind ?? "unknown";
    case "profile":
      return fixture.profile;
    case "decade": {
      const year = fixtureYear(fixture);
      return year ? `${Math.floor(year / 10) * 10}s` : "unknown";
    }
    case "duration":
      return durationBucket(fixture.duration_s);
  }
}

function bucketLabel(
  key: string,
  dimension: Dimension,
  t: (key: TranslationKey, values?: Record<string, string | number>) => string,
  lang: "en" | "de",
): string {
  switch (dimension) {
    case "language":
      return languageName(key, lang);
    case "speakers":
      return t(
        Number(key) === 1 ? "accuracy.card.speaker" : "accuracy.card.speakers",
        { count: Number(key) },
      );
    case "kind":
      return t(`accuracy.kind.${key}` as TranslationKey) || key;
    case "profile":
      return t(`accuracy.profile.${key}` as TranslationKey) || key;
    case "decade":
      return key;
    case "duration":
      return t(`accuracy.insights.duration.${key}` as TranslationKey) || key;
  }
}

function bucketSort(key: string, dimension: Dimension): number {
  if (dimension === "speakers") return Number(key);
  if (dimension === "decade") return Number(key.replace("s", ""));
  if (dimension === "duration") return DURATION_BUCKETS.indexOf(key as (typeof DURATION_BUCKETS)[number]);
  if (dimension === "profile") return ["clean", "accented", "noisy"].indexOf(key);
  return 0;
}

function werColor(wer: number | null): string {
  if (wer === null || !Number.isFinite(wer)) return "rgba(255,255,255,0.03)";
  const clamped = Math.max(0, Math.min(1, wer / 0.5));
  const hue = 150 - 150 * clamped;
  return `hsla(${hue}, 70%, 42%, 0.28)`;
}

function ChartCard({
  title,
  hint,
  children,
}: {
  title: string;
  hint: string;
  children: ReactNode;
}) {
  return (
    <article className="accuracy-chart-card">
      <header>
        <h3>{title}</h3>
        <p className="muted small">{hint}</p>
      </header>
      {children}
    </article>
  );
}

function Legend({ models }: { models: string[] }) {
  return (
    <div className="accuracy-chart-legend">
      {models.map((model, index) => (
        <span key={model}>
          <i style={{ background: MODEL_COLORS[index % MODEL_COLORS.length] }} />
          {model}
        </span>
      ))}
    </div>
  );
}

function GroupedBarChart({
  buckets,
  models,
  metric,
}: {
  buckets: Bucket[];
  models: string[];
  metric: Metric;
}) {
  const { t } = useI18n();
  const width = Math.max(640, buckets.length * 82);
  const height = 310;
  const margin = { top: 18, right: 14, bottom: 78, left: 52 };
  const innerW = width - margin.left - margin.right;
  const innerH = height - margin.top - margin.bottom;
  const values = buckets.flatMap((bucket) =>
    models.map((model) => bucket.models[model]?.[metric] ?? null),
  );
  const rawMax = Math.max(
    metric === "wer" ? 0.25 : 100,
    ...values.filter((value): value is number => value !== null && Number.isFinite(value)),
  );
  const max = metric === "wer" ? Math.min(1, rawMax * 1.12) : rawMax * 1.12;
  const groupWidth = innerW / Math.max(1, buckets.length);
  const barWidth = Math.min(18, (groupWidth * 0.72) / Math.max(1, models.length));
  const ticks = 4;
  const tickValue = (index: number) => (max * index) / ticks;
  const barHeight = (value: number) => (value / max) * innerH;

  return (
    <div className="accuracy-chart">
      <svg viewBox={`0 0 ${width} ${height}`} role="img">
        {Array.from({ length: ticks + 1 }, (_, index) => {
          const value = tickValue(index);
          const y = margin.top + innerH - (value / max) * innerH;
          return (
            <g key={index}>
              <line
                x1={margin.left}
                x2={margin.left + innerW}
                y1={y}
                y2={y}
                className="accuracy-chart-gridline"
              />
              <text x={margin.left - 8} y={y + 4} textAnchor="end" className="accuracy-chart-axis">
                {metric === "wer" ? `${Math.round(value * 100)}%` : `${Math.round(value)}`}
              </text>
            </g>
          );
        })}
        {buckets.map((bucket, bucketIndex) => {
          const start = margin.left + bucketIndex * groupWidth;
          return (
            <g key={bucket.key}>
              {models.map((model, modelIndex) => {
                const value = bucket.models[model]?.[metric] ?? null;
                if (value === null || !Number.isFinite(value)) return null;
                const heightValue = Math.max(1, barHeight(value));
                const x = start + (groupWidth - barWidth * models.length) / 2 + modelIndex * barWidth;
                return (
                  <rect
                    key={model}
                    x={x}
                    y={margin.top + innerH - heightValue}
                    width={Math.max(3, barWidth - 2)}
                    height={heightValue}
                    rx={3}
                    fill={MODEL_COLORS[modelIndex % MODEL_COLORS.length]}
                    opacity={0.9}
                  >
                    <title>
                      {`${bucket.label} · ${model}: ${
                        metric === "wer" ? percent(value) : `${Math.round(value)} ms`
                      }`}
                    </title>
                  </rect>
                );
              })}
              <text
                x={start + groupWidth / 2}
                y={margin.top + innerH + 16}
                textAnchor="end"
                className="accuracy-chart-axis"
                transform={`rotate(-32 ${start + groupWidth / 2} ${margin.top + innerH + 16})`}
              >
                {bucket.label.length > 18 ? `${bucket.label.slice(0, 17)}…` : bucket.label}
              </text>
            </g>
          );
        })}
        <text
          x={12}
          y={margin.top + innerH / 2}
          transform={`rotate(-90 12 ${margin.top + innerH / 2})`}
          textAnchor="middle"
          className="accuracy-chart-axis-title"
        >
          <title>
            {metric === "wer" ? t("accuracy.glossary.wer") : t("accuracy.glossary.p95")}
          </title>
          {metric === "wer" ? t("accuracy.insights.werAxis") : t("accuracy.insights.latencyAxis")}
        </text>
      </svg>
      <Legend models={models} />
    </div>
  );
}

function Heatmap({
  buckets,
  models,
  dimensionLabel,
}: {
  buckets: Bucket[];
  models: string[];
  dimensionLabel: string;
}) {
  return (
    <div className="accuracy-heatmap-wrap">
      <div
        className="accuracy-heatmap"
        style={{
          gridTemplateColumns: `128px repeat(${buckets.length}, minmax(64px, 1fr))`,
        }}
      >
        <span className="accuracy-heatmap-corner">{dimensionLabel}</span>
        {buckets.map((bucket) => (
          <span key={bucket.key} className="accuracy-heatmap-head" title={bucket.label}>
            {bucket.label.length > 10 ? `${bucket.label.slice(0, 9)}…` : bucket.label}
          </span>
        ))}
        {models.map((model) => (
          <div key={model} className="accuracy-heatmap-row">
            <span className="accuracy-heatmap-model">{model}</span>
            {buckets.map((bucket) => {
              const value = bucket.models[model]?.wer ?? null;
              return (
                <span
                  key={bucket.key}
                  className="accuracy-heatmap-cell"
                  style={{ background: werColor(value) }}
                  title={`${model} · ${bucket.label}: ${percent(value)}`}
                >
                  {value === null ? "—" : `${(value * 100).toFixed(0)}%`}
                </span>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

function ScatterChart({ points, models }: { points: ScoredPoint[]; models: string[] }) {
  const { t } = useI18n();
  const width = 660;
  const height = 300;
  const margin = { top: 18, right: 18, bottom: 46, left: 52 };
  const innerW = width - margin.left - margin.right;
  const innerH = height - margin.top - margin.bottom;
  const maxDuration = Math.max(20, ...points.map((point) => point.fixture.duration_s ?? 0));
  const maxWer = Math.min(
    1,
    Math.max(0.25, ...points.map((point) => point.row.wer ?? 0)) * 1.1,
  );
  const x = (value: number) => margin.left + (value / maxDuration) * innerW;
  const y = (value: number) => margin.top + innerH - (Math.min(value, maxWer) / maxWer) * innerH;

  return (
    <div className="accuracy-chart">
      <svg viewBox={`0 0 ${width} ${height}`} role="img">
        {[0, 0.25, 0.5, 0.75, 1].map((ratio) => (
          <g key={ratio}>
            <line
              x1={margin.left}
              x2={margin.left + innerW}
              y1={margin.top + innerH * ratio}
              y2={margin.top + innerH * ratio}
              className="accuracy-chart-gridline"
            />
            <text
              x={margin.left - 8}
              y={margin.top + innerH * ratio + 4}
              textAnchor="end"
              className="accuracy-chart-axis"
            >
              {`${Math.round((1 - ratio) * maxWer * 100)}%`}
            </text>
          </g>
        ))}
        {[0, 0.25, 0.5, 0.75, 1].map((ratio) => (
          <text
            key={ratio}
            x={margin.left + innerW * ratio}
            y={height - 18}
            textAnchor="middle"
            className="accuracy-chart-axis"
          >
            {`${Math.round(maxDuration * ratio)}s`}
          </text>
        ))}
        {models.map((model, modelIndex) =>
          points
            .filter((point) => point.row.model === model && point.row.wer !== null)
            .map((point) => (
              <circle
                key={`${point.row.fixture}-${model}`}
                cx={x(point.fixture.duration_s ?? 0)}
                cy={y(point.row.wer ?? 0)}
                r={3 + Math.min(4, point.fixture.content?.speakers ?? 1)}
                fill={MODEL_COLORS[modelIndex % MODEL_COLORS.length]}
                opacity={0.72}
              >
                <title>
                  {`${point.fixture.source.title ?? point.fixture.id} · ${model}: ${percent(
                    point.row.wer,
                  )} · ${Math.round(point.fixture.duration_s ?? 0)} s`}
                </title>
              </circle>
            )),
        )}
        <text
          x={margin.left + innerW / 2}
          y={height - 2}
          textAnchor="middle"
          className="accuracy-chart-axis-title"
        >
          {t("accuracy.insights.duration")}
        </text>
        <text
          x={12}
          y={margin.top + innerH / 2}
          transform={`rotate(-90 12 ${margin.top + innerH / 2})`}
          textAnchor="middle"
          className="accuracy-chart-axis-title"
        >
          <title>{t("accuracy.glossary.wer")}</title>
          {t("accuracy.insights.werAxis")}
        </text>
      </svg>
      <Legend models={models} />
    </div>
  );
}

function AccuracyLatencyChart({ summary }: { summary: EvalModelSummary[] }) {
  const { t } = useI18n();
  const scored = summary.filter(
    (row) => row.wer !== null && Number.isFinite(row.p95_ms) && row.fixtures > 0,
  );
  const width = 660;
  const height = 300;
  const margin = { top: 18, right: 18, bottom: 46, left: 52 };
  const innerW = width - margin.left - margin.right;
  const innerH = height - margin.top - margin.bottom;
  const maxLatency = Math.max(1000, ...scored.map((row) => row.p95_ms)) * 1.1;
  const maxWer = Math.min(0.6, Math.max(0.2, ...scored.map((row) => row.wer ?? 0)) * 1.15);
  const x = (value: number) => margin.left + (value / maxLatency) * innerW;
  const y = (value: number) => margin.top + innerH - (value / maxWer) * innerH;

  return (
    <div className="accuracy-chart">
      <svg viewBox={`0 0 ${width} ${height}`} role="img">
        {[0, 0.25, 0.5, 0.75, 1].map((ratio) => (
          <g key={ratio}>
            <line
              x1={margin.left}
              x2={margin.left + innerW}
              y1={margin.top + innerH * ratio}
              y2={margin.top + innerH * ratio}
              className="accuracy-chart-gridline"
            />
            <text
              x={margin.left - 8}
              y={margin.top + innerH * ratio + 4}
              textAnchor="end"
              className="accuracy-chart-axis"
            >
              {`${Math.round((1 - ratio) * maxWer * 100)}%`}
            </text>
          </g>
        ))}
        {[0, 0.25, 0.5, 0.75, 1].map((ratio) => (
          <text
            key={ratio}
            x={margin.left + innerW * ratio}
            y={height - 18}
            textAnchor="middle"
            className="accuracy-chart-axis"
          >
            {`${Math.round((maxLatency * ratio) / 100) / 10}s`}
          </text>
        ))}
        {scored.map((row, index) => (
          <g key={row.model}>
            <circle
              cx={x(row.p95_ms)}
              cy={y(row.wer ?? 0)}
              r={7}
              fill={MODEL_COLORS[index % MODEL_COLORS.length]}
              opacity={0.85}
            >
              <title>
                {`${row.model}: WER ${percent(row.wer)} · p95 ${Math.round(row.p95_ms)} ms`}
              </title>
            </circle>
            <text x={x(row.p95_ms) + 10} y={y(row.wer ?? 0) + 4} className="accuracy-chart-label">
              {row.model}
            </text>
          </g>
        ))}
        <text
          x={margin.left + innerW / 2}
          y={height - 2}
          textAnchor="middle"
          className="accuracy-chart-axis-title"
        >
          <title>{t("accuracy.glossary.p95")}</title>
          {t("accuracy.insights.latencyAxis")}
        </text>
        <text
          x={12}
          y={margin.top + innerH / 2}
          transform={`rotate(-90 12 ${margin.top + innerH / 2})`}
          textAnchor="middle"
          className="accuracy-chart-axis-title"
        >
          <title>{t("accuracy.glossary.wer")}</title>
          {t("accuracy.insights.werAxis")}
        </text>
      </svg>
      <Legend models={scored.map((row) => row.model)} />
    </div>
  );
}

function CompositionList({
  title,
  entries,
}: {
  title: string;
  entries: Array<{ label: string; count: number }>;
}) {
  const max = Math.max(1, ...entries.map((entry) => entry.count));
  return (
    <div className="accuracy-composition-list">
      <h4>{title}</h4>
      {entries.map((entry) => (
        <div key={entry.label} className="accuracy-composition-row">
          <span className="accuracy-composition-label" title={entry.label}>
            {entry.label}
          </span>
          <span className="accuracy-composition-track">
            <i style={{ width: `${(entry.count / max) * 100}%` }} />
          </span>
          <span className="accuracy-composition-count">{entry.count}</span>
        </div>
      ))}
    </div>
  );
}

export function AccuracyInsights({
  fixtures,
  rows,
  summary,
}: {
  fixtures: EvalFixture[];
  rows: EvalRow[];
  summary: EvalModelSummary[];
}) {
  const { t, lang } = useI18n();
  const [dimension, setDimension] = useState<Dimension>("language");
  const byId = useMemo(() => new Map(fixtures.map((fixture) => [fixture.id, fixture])), [fixtures]);
  const points = useMemo(
    () =>
      rows
        .map((row) => {
          const fixture = byId.get(row.fixture);
          return fixture ? { fixture, row } : null;
        })
        .filter((point): point is ScoredPoint => point !== null),
    [byId, rows],
  );
  const models = useMemo(() => [...new Set(rows.map((row) => row.model))], [rows]);

  const buckets = useMemo(() => {
    const map = new Map<string, Bucket>();
    for (const { fixture, row } of points) {
      const key = bucketKey(fixture, dimension);
      let bucket = map.get(key);
      if (!bucket) {
        bucket = {
          key,
          label: bucketLabel(key, dimension, t, lang),
          sort: bucketSort(key, dimension),
          clips: 0,
          models: {},
        };
        map.set(key, bucket);
      }
      const model = bucket.models[row.model] ?? {
        wer: null,
        p95: null,
        clips: 0,
        errors: 0,
        words: 0,
      };
      const words = row.reference_words || 0;
      if (row.wer !== null && words > 0) {
        model.errors += row.wer * words;
        model.words += words;
        model.wer = model.errors / model.words;
      }
      if (Number.isFinite(row.p95_ms)) {
        model.p95 = (model.p95 ?? 0) + row.p95_ms;
      }
      model.clips += 1;
      bucket.models[row.model] = model;
      bucket.clips += 1;
    }
    const list = [...map.values()].map((bucket) => {
      for (const value of Object.values(bucket.models)) {
        if (value.p95 !== null) value.p95 /= value.clips;
      }
      return bucket;
    });
    list.sort((a, b) => {
      if (dimension === "speakers" || dimension === "decade" || dimension === "duration") {
        return a.sort - b.sort;
      }
      if (dimension === "profile") return a.sort - b.sort;
      return b.clips - a.clips || a.label.localeCompare(b.label);
    });
    return list;
  }, [dimension, lang, points, t]);

  const composition = useMemo(() => {
    const languageCounts = new Map<string, { count: number; flag: string }>();
    const speakerCounts = new Map<string, number>();
    const kindCounts = new Map<string, number>();
    for (const fixture of fixtures) {
      const code = (fixture.language ?? "auto").split("-")[0];
      const current = languageCounts.get(code) ?? { count: 0, flag: languageFlag(fixture.language) };
      current.count += 1;
      languageCounts.set(code, current);
      const speakers = String(fixture.content?.speakers ?? 1);
      speakerCounts.set(speakers, (speakerCounts.get(speakers) ?? 0) + 1);
      const kind = fixture.content?.kind ?? "unknown";
      kindCounts.set(kind, (kindCounts.get(kind) ?? 0) + 1);
    }
    return {
      languages: [...languageCounts.entries()]
        .sort((a, b) => b[1].count - a[1].count)
        .map(([code, value]) => ({
          label: `${value.flag} ${languageName(code, lang)}`.trim(),
          count: value.count,
        })),
      speakers: [...speakerCounts.entries()]
        .sort((a, b) => Number(a[0]) - Number(b[0]))
        .map(([count, value]) => ({
          label: t(
            Number(count) === 1 ? "accuracy.card.speaker" : "accuracy.card.speakers",
            { count: Number(count) },
          ),
          count: value,
        })),
      kinds: [...kindCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10)
        .map(([kind, count]) => ({
          label: t(`accuracy.kind.${kind}` as TranslationKey) || kind,
          count,
        })),
    };
  }, [fixtures, lang, t]);

  const dimensionName = t(`accuracy.dim.${dimension}` as TranslationKey);

  return (
    <section className="panel accuracy-insights">
      <header className="panel-head accuracy-insights-head">
        <div>
          <h2>{t("accuracy.insights.title")}</h2>
          <p>
            {t("accuracy.insights.subtitle", {
              scored: points.length,
              models: models.length,
            })}
          </p>
        </div>
        <label className="accuracy-insight-control">
          <span>{t("accuracy.insights.dimension")}</span>
          <select
            value={dimension}
            onChange={(event) => setDimension(event.target.value as Dimension)}
          >
            {DIMENSIONS.map((value) => (
              <option key={value} value={value}>
                {t(`accuracy.dim.${value}` as TranslationKey)}
              </option>
            ))}
          </select>
        </label>
      </header>

      <div className="accuracy-composition">
        <ChartCard
          title={t("accuracy.insights.composition")}
          hint={t("accuracy.insights.compositionHint", { count: fixtures.length })}
        >
          <div className="accuracy-composition-grid">
            <CompositionList title={t("accuracy.insights.byLanguage")} entries={composition.languages} />
            <CompositionList title={t("accuracy.insights.bySpeakers")} entries={composition.speakers} />
            <CompositionList title={t("accuracy.insights.byKind")} entries={composition.kinds} />
          </div>
        </ChartCard>
      </div>

      {points.length ? (
        <div className="accuracy-chart-gridline">
          <ChartCard
            title={t("accuracy.insights.werBy", { dimension: dimensionName })}
            hint={t("accuracy.insights.werHint")}
          >
            <GroupedBarChart buckets={buckets} models={models} metric="wer" />
          </ChartCard>
          <ChartCard
            title={t("accuracy.insights.latencyBy", { dimension: dimensionName })}
            hint={t("accuracy.insights.latencyHint")}
          >
            <GroupedBarChart buckets={buckets} models={models} metric="p95" />
          </ChartCard>
          <ChartCard
            title={t("accuracy.insights.heatmap")}
            hint={t("accuracy.insights.heatmapHint", { dimension: dimensionName })}
          >
            <Heatmap buckets={buckets} models={models} dimensionLabel={dimensionName} />
          </ChartCard>
          <ChartCard title={t("accuracy.insights.scatter")} hint={t("accuracy.insights.scatterHint")}>
            <ScatterChart points={points} models={models} />
          </ChartCard>
          <ChartCard
            title={t("accuracy.insights.accuracyLatency")}
            hint={t("accuracy.insights.accuracyLatencyHint")}
          >
            <AccuracyLatencyChart summary={summary} />
          </ChartCard>
        </div>
      ) : (
        <div className="accuracy-insights-empty">
          <p>{t("accuracy.insights.noScores")}</p>
        </div>
      )}
    </section>
  );
}
