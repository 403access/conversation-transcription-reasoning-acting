import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Link, useParams } from "react-router-dom";
import { AccuracyInsights } from "../components/AccuracyInsights";
import { EnsembleComparison } from "../components/EnsembleComparison";
import { ModelComparison } from "../components/ModelComparison";
import { ReasoningAccuracy } from "../components/ReasoningAccuracy";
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
  AsrEvalStatus,
  EvalFixture,
  EvalProfile,
  EvalRow,
} from "../lib/protocol";

const DEFAULT_MODELS = ["base", "small"];
const PROFILE_ORDER: EvalProfile[] = ["clean", "accented", "noisy"];
const ALL = "all";
const PAGE_SIZE = 12;

type AccuracyTab = "overview" | "content" | "analysis" | "ensemble";
type CatalogGroup = "none" | "profile" | "language" | "kind" | "decade" | "source";
const GROUP_ORDER: CatalogGroup[] = [
  "none",
  "profile",
  "language",
  "kind",
  "decade",
  "source",
];

function fixtureGroupKey(fixture: EvalFixture, groupBy: CatalogGroup): string {
  switch (groupBy) {
    case "profile":
      return fixture.profile;
    case "language":
      return languageBase(fixture.language) ?? "auto";
    case "kind":
      return fixture.content?.kind ?? "unknown";
    case "decade":
      return decadeOf(fixtureYear(fixture)) ?? "unknown";
    case "source":
      return sourceLabel(fixture);
    default:
      return "";
  }
}

function fixtureGroupSort(key: string, groupBy: CatalogGroup): number | string {
  if (groupBy === "profile") return PROFILE_ORDER.indexOf(key as EvalProfile);
  if (groupBy === "decade") return Number(key.slice(0, 4)) || 0;
  return key;
}

function pageItems(current: number, total: number): Array<number | "gap"> {
  if (total <= 7) return Array.from({ length: total }, (_, index) => index + 1);
  const visible = new Set([1, total, current - 1, current, current + 1]);
  const items: Array<number | "gap"> = [];
  let previous = 0;
  for (let page = 1; page <= total; page += 1) {
    if (!visible.has(page)) continue;
    if (previous && page - previous > 1) items.push("gap");
    items.push(page);
    previous = page;
  }
  return items;
}

type SortMode =
  | "yearDesc"
  | "yearAsc"
  | "longest"
  | "shortest"
  | "speakers"
  | "wer"
  | "title";

const SORT_ORDER: SortMode[] = [
  "yearDesc",
  "yearAsc",
  "longest",
  "shortest",
  "speakers",
  "wer",
  "title",
];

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

function kindLabel(kind: string | undefined, t: (key: TranslationKey) => string): string {
  if (!kind) return "—";
  return t(`accuracy.kind.${kind}` as TranslationKey) || kind;
}

function overlapLabel(
  overlap: string | undefined,
  t: (key: TranslationKey) => string,
): string {
  if (!overlap) return "—";
  return t(`accuracy.overlap.${overlap}` as TranslationKey) || overlap;
}

function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return "—";
  if (seconds < 60) return `${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)} s`;
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds % 60);
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

function fixtureYear(fixture: EvalFixture): number | null {
  if (fixture.content?.year) return fixture.content.year;
  if (fixture.source.year) return fixture.source.year;
  const published = fixture.source.published;
  if (published && /^\d{4}/.test(published)) return Number(published.slice(0, 4));
  return null;
}

function decadeOf(year: number | null): string | null {
  return year ? `${Math.floor(year / 10) * 10}s` : null;
}

function languageBase(code: string | null | undefined): string | null {
  return code ? code.split("-", 1)[0] : null;
}

function fixtureTitle(fixture: EvalFixture): string {
  return fixture.source.title ?? fixture.id;
}

function sourceLabel(fixture: EvalFixture): string {
  const platform = fixture.source.platform ?? "local";
  if (platform === "ami") return "AMI";
  if (platform === "youtube") return "YouTube";
  if (platform === "vimeo") return "Vimeo";
  return platform;
}

function bestRow(rows: EvalRow[]): EvalRow | null {
  const scored = rows.filter((row) => row.wer !== null && Number.isFinite(row.wer));
  if (!scored.length) return null;
  return scored.reduce((best, row) => (row.wer! < best.wer! ? row : best));
}

function speakerLabel(count: number | undefined, t: (key: TranslationKey, vars?: Record<string, string | number>) => string): string {
  if (!count) return "—";
  if (count === 1) return t("accuracy.card.speaker");
  return t("accuracy.card.speakers", { count });
}

function FixtureCard({
  fixture,
  rows,
  selected,
  onSelect,
}: {
  fixture: EvalFixture;
  rows: EvalRow[];
  selected: boolean;
  onSelect: () => void;
}) {
  const { t, lang } = useI18n();
  const title = fixtureTitle(fixture);
  const year = fixtureYear(fixture);
  const kind = fixture.content?.kind;
  const best = bestRow(rows);
  const content = fixture.content ?? {};
  const speakers = content.speakers;

  return (
    <button
      type="button"
      className={`accuracy-card${selected ? " is-selected" : ""}`}
      onClick={onSelect}
      aria-pressed={selected}
      title={title}
      data-testid="fixture-card"
      data-fixture={fixture.id}
    >
      <span className="accuracy-card-media">
        <span className="accuracy-card-fallback" aria-hidden="true">
          <Icon name="wave" size={30} />
          <em>{year ?? "——"}</em>
        </span>
        {fixture.has_thumbnail ? (
          <img
            className="accuracy-card-thumb"
            src={api.fixtureThumbnailUrl(fixture.id)}
            alt=""
            loading="lazy"
            onError={(event) => {
              event.currentTarget.style.display = "none";
            }}
          />
        ) : null}
        <span className={`profile-pill profile-${fixture.profile} accuracy-card-pill`}>
          {t(profileKey(fixture.profile))}
        </span>
        <span className="accuracy-card-duration">{formatDuration(fixture.duration_s)}</span>
        {fixture.has_audio === false ? (
          <span className="accuracy-card-offline" title={t("accuracy.detail.noAudio")}>
            <Icon name="alert" size={12} />
          </span>
        ) : null}
      </span>

      <span className="accuracy-card-body">
        <span className="accuracy-card-title">{title}</span>
        <span className="accuracy-card-sub">
          {year ?? "—"} · {kindLabel(kind, t)} ·{" "}
          {fixture.language ? languageName(fixture.language, lang) : t("common.auto")}
        </span>
        <span className="accuracy-card-chips">
          <span>
            <Icon name="mic" size={12} />
            {speakerLabel(speakers, t)}
          </span>
          {content.accent ? (
            <span className="accuracy-card-chip-wide">
              <Icon name="globe" size={12} />
              {content.accent}
            </span>
          ) : null}
          <span>
            <Icon name="layers" size={12} />
            {sourceLabel(fixture)}
          </span>
        </span>
        <span className="accuracy-card-foot">
          <span className={`accuracy-card-wer ${best ? werTone(best.wer) : "is-empty"}`}>
            {best ? percent(best.wer) : t("accuracy.card.unscored")}
          </span>
          <span className="accuracy-card-foot-meta">
            {best ? `${best.model} · WER` : `${fixture.reference_words ?? 0} words`}
          </span>
          <span className="accuracy-card-open" aria-hidden="true">
            <Icon name="chevron" size={14} />
          </span>
        </span>
      </span>
    </button>
  );
}

function Fact({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="accuracy-fact">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function FixtureDetail({
  fixture,
  rows,
  onClose,
}: {
  fixture: EvalFixture;
  rows: EvalRow[];
  onClose: () => void;
}) {
  const { t, lang } = useI18n();
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const title = fixtureTitle(fixture);
  const year = fixtureYear(fixture);
  const content = fixture.content ?? {};
  const source = fixture.source;
  const best = bestRow(rows);
  const reference =
    fixture.reference || rows.find((row) => row.reference)?.reference || "";

  useEffect(() => {
    closeRef.current?.focus({ preventScroll: true });
  }, [fixture.id]);

  return (
    <aside
      className="accuracy-detail"
      role="complementary"
      aria-label={`${t("accuracy.detail.eyebrow")}: ${title}`}
      data-testid="fixture-detail"
    >
      <header className="accuracy-detail-head">
        <div>
          <span className="eyebrow">{t("accuracy.detail.eyebrow")}</span>
          <span className={`profile-pill profile-${fixture.profile}`}>
            {t(profileKey(fixture.profile))}
          </span>
        </div>
        <button
          ref={closeRef}
          type="button"
          className="accuracy-detail-close"
          onClick={onClose}
          aria-label={t("accuracy.detail.close")}
          title={t("accuracy.detail.close")}
        >
          <Icon name="close" size={16} />
        </button>
      </header>

      <div className="accuracy-detail-media">
        <span className="accuracy-detail-fallback" aria-hidden="true">
          <Icon name="wave" size={34} />
        </span>
        {fixture.has_thumbnail ? (
          <img
            src={api.fixtureThumbnailUrl(fixture.id)}
            alt=""
            onError={(event) => {
              event.currentTarget.style.display = "none";
            }}
          />
        ) : null}
        <span className="accuracy-detail-duration">{formatDuration(fixture.duration_s)}</span>
        <span className="accuracy-detail-source-pill">{sourceLabel(fixture)}</span>
      </div>

      <h2 className="accuracy-detail-title">{title}</h2>
      <p className="accuracy-detail-sub">
        {year ?? "—"} · {kindLabel(content.kind, t)} ·{" "}
        {fixture.language ? languageName(fixture.language, lang) : t("common.auto")}
      </p>

      {fixture.notes ? <p className="accuracy-detail-notes">{fixture.notes}</p> : null}

      {fixture.has_audio !== false ? (
        <div className="accuracy-detail-audio">
          <span className="eyebrow">{t("accuracy.detail.audio")}</span>
          <audio
            controls
            preload="metadata"
            src={api.fixtureAudioUrl(fixture.id)}
            aria-label={`${title} ${t("accuracy.audio")}`}
          />
        </div>
      ) : (
        <p className="accuracy-detail-missing">
          <Icon name="alert" size={14} />
          {t("accuracy.detail.noAudio")}
        </p>
      )}

      <section className="accuracy-detail-section">
        <h3>{t("accuracy.detail.overview")}</h3>
        <dl className="accuracy-facts">
          <Fact label={t("accuracy.detail.fields.duration")}>
            {formatDuration(fixture.duration_s)}
          </Fact>
          <Fact label={t("accuracy.detail.fields.year")}>{year ?? "—"}</Fact>
          {content.speakers ? (
            <Fact label={t("accuracy.detail.fields.speakers")}>
              {speakerLabel(content.speakers, t)}
            </Fact>
          ) : null}
          <Fact label={t("accuracy.detail.fields.language")}>
            {fixture.language
              ? `${languageFlag(fixture.language)} ${languageName(fixture.language, lang)}`
              : t("common.auto")}
          </Fact>
          <Fact label={t("accuracy.detail.fields.profile")}>
            {t(profileKey(fixture.profile))}
          </Fact>
          <Fact label={t("accuracy.detail.fields.kind")}>{kindLabel(content.kind, t)}</Fact>
          {content.accent ? (
            <Fact label={t("accuracy.detail.fields.accent")}>{content.accent}</Fact>
          ) : null}
          {content.mic ? (
            <Fact label={t("accuracy.detail.fields.mic")}>{content.mic}</Fact>
          ) : null}
          {content.environment ? (
            <Fact label={t("accuracy.detail.fields.environment")}>{content.environment}</Fact>
          ) : null}
          {content.overlap ? (
            <Fact label={t("accuracy.detail.fields.overlap")}>
              {overlapLabel(content.overlap, t)}
            </Fact>
          ) : null}
          {typeof content.music === "boolean" ? (
            <Fact label={t("accuracy.detail.fields.music")}>
              {content.music ? t("accuracy.media.music") : t("accuracy.media.noMusic")}
            </Fact>
          ) : null}
          {typeof content.speech_to_floor_db === "number" ? (
            <Fact label={t("accuracy.detail.fields.speechToFloor")}>
              {content.speech_to_floor_db} dB
            </Fact>
          ) : null}
          {content.topic ? (
            <Fact label={t("accuracy.detail.fields.topic")}>{content.topic}</Fact>
          ) : null}
        </dl>
        {content.speaker_notes ? (
          <p className="accuracy-detail-aside">
            <span className="eyebrow">{t("accuracy.detail.speakerNotes")}</span>
            {content.speaker_notes}
          </p>
        ) : null}
      </section>

      <section className="accuracy-detail-section">
        <h3>{t("accuracy.detail.source")}</h3>
        <dl className="accuracy-facts">
          <Fact label={t("accuracy.detail.fields.platform")}>
            {sourceLabel(fixture)}
          </Fact>
          {source.creator ? (
            <Fact label={t("accuracy.detail.fields.creator")}>{source.creator}</Fact>
          ) : null}
          {source.published ? (
            <Fact label={t("accuracy.detail.fields.published")}>{source.published}</Fact>
          ) : null}
          {source.license ? (
            <Fact label={t("accuracy.detail.fields.license")}>{source.license}</Fact>
          ) : null}
          {source.captions ? (
            <Fact label={t("accuracy.detail.fields.captions")}>{source.captions}</Fact>
          ) : null}
          {source.transcript ? (
            <Fact label={t("accuracy.detail.fields.transcript")}>{source.transcript}</Fact>
          ) : null}
          {source.corpus ? (
            <Fact label={t("accuracy.detail.fields.corpus")}>{source.corpus}</Fact>
          ) : null}
          {source.meeting ? (
            <Fact label={t("accuracy.detail.fields.meeting")}>{source.meeting}</Fact>
          ) : null}
          {source.channel ? (
            <Fact label={t("accuracy.detail.fields.channel")}>{source.channel}</Fact>
          ) : null}
        </dl>
        {source.url ? (
          <a
            className="button ghost tiny accuracy-detail-link"
            href={source.url}
            target="_blank"
            rel="noreferrer"
          >
            <Icon name="external" size={13} />
            {t("accuracy.detail.openSource")}
          </a>
        ) : null}
      </section>

      <section className="accuracy-detail-section">
        <div className="accuracy-detail-section-head">
          <h3>{t("accuracy.detail.scores")}</h3>
          {best ? (
            <span className="badge badge-accent">
              {best.model} · {t("accuracy.detail.best")}
            </span>
          ) : null}
        </div>
        {rows.length ? (
          <div className="accuracy-detail-scores">
            {rows.map((row) => (
              <div
                key={`${row.fixture}-${row.model}`}
                className={`accuracy-detail-score${row.model === best?.model ? " is-best" : ""}${
                  row.error ? " is-error" : ""
                }`}
              >
                <div className="accuracy-detail-score-model">
                  <strong>{row.model}</strong>
                  <span className="muted">{row.engine}</span>
                </div>
                <div className="accuracy-detail-score-number">
                  <strong
                    className={row.error ? "is-error" : werTone(row.wer)}
                    title={t("accuracy.glossary.wer")}
                  >
                    {percent(row.wer)}
                  </strong>
                  <span className="muted" title={t("accuracy.glossary.p95")}>
                    {Math.round(row.p95_ms)} ms ·{" "}
                    {row.realtime_factor ? `${row.realtime_factor.toFixed(1)}×` : "—"}
                  </span>
                </div>
                <div className="accuracy-detail-score-meta">
                  <span>
                    {t("accuracy.detail.metrics.words")}: {row.words}/{row.reference_words}
                  </span>
                  <span>
                    {t("accuracy.detail.metrics.segments")}: {row.segments}
                  </span>
                  <span>
                    <abbr title={t("accuracy.glossary.rtf")}>
                      {t("accuracy.detail.metrics.rtf")}
                    </abbr>
                    : {row.realtime_factor ? `${row.realtime_factor.toFixed(1)}×` : "—"}
                  </span>
                </div>
                {row.error ? (
                  <p className="is-error">
                    {t("accuracy.detail.metrics.error")}: {row.error}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        ) : (
          <p className="muted small accuracy-detail-empty">{t("accuracy.detail.noScores")}</p>
        )}
      </section>

      <section className="accuracy-detail-section">
        <h3>{t("accuracy.detail.transcripts")}</h3>
        <div className="accuracy-detail-reference">
          <span className="eyebrow">{t("accuracy.detail.reference")}</span>
          <p>{reference || t("accuracy.detail.noReference")}</p>
          <span className="muted small">
            {t("accuracy.detail.referenceWords", {
              count: fixture.reference_words ?? reference.split(/\s+/).filter(Boolean).length,
            })}{" "}
            ·{" "}
            {source.captions ??
              source.transcript ??
              t("accuracy.detail.referenceSource")}
          </span>
        </div>
        {rows.map((row) => (
          <details
            key={`transcript-${row.model}`}
            className="accuracy-detail-transcript"
            open={rows.length === 1}
          >
            <summary>
              <span>{t("accuracy.detail.transcriptModel", { model: row.model })}</span>
              <span className={`accuracy-detail-transcript-wer ${werTone(row.wer)}`}>
                {t("accuracy.detail.transcriptWER", { value: percent(row.wer) })}
              </span>
            </summary>
            <p className={row.error ? "is-error" : undefined}>
              {row.error || row.transcript || t("accuracy.detail.noTranscript")}
            </p>
          </details>
        ))}
      </section>
    </aside>
  );
}

function FilterSelect({
  id,
  label,
  value,
  onChange,
  children,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <label className="accuracy-filter" htmlFor={id}>
      <span>{label}</span>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)}>
        {children}
      </select>
    </label>
  );
}

export function AccuracyPage() {
  const { t, lang } = useI18n();
  const [fixtures, setFixtures] = useState<EvalFixture[]>([]);
  const [result, setResult] = useState<AsrEvalResult | null>(null);
  const [liveRows, setLiveRows] = useState<EvalRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [available, setAvailable] = useState<string[]>([]);
  const [installed, setInstalled] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [modelProgress, setModelProgress] = useState<
    Record<string, { done: number; total: number }>
  >({});
  const [logs, setLogs] = useState<EvalLogEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [evalStatus, setEvalStatus] = useState<AsrEvalStatus>({ running: false });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [profile, setProfile] = useState<string>(ALL);
  const [kind, setKind] = useState<string>(ALL);
  const [language, setLanguage] = useState<string>(ALL);
  const [speakers, setSpeakers] = useState<string>(ALL);
  const [decade, setDecade] = useState<string>(ALL);
  const [source, setSource] = useState<string>(ALL);
  const [groupBy, setGroupBy] = useState<CatalogGroup>("none");
  const [sort, setSort] = useState<SortMode>("yearDesc");
  const [page, setPage] = useState(1);
  const params = useParams<{ asrTab?: string; reasoningTab?: string }>();
  const mode: "asr" | "reasoning" =
    params.reasoningTab !== undefined ? "reasoning" : "asr";
  const tab: AccuracyTab = (
    ["overview", "content", "analysis", "ensemble"] as AccuracyTab[]
  ).includes(
    params.asrTab as AccuracyTab,
  )
    ? (params.asrTab as AccuracyTab)
    : "overview";
  const reasoningTab: "models" | "scenarios" =
    params.reasoningTab === "scenarios" ? "scenarios" : "models";
  const abortRef = useRef<AbortController | null>(null);
  const logSeq = useRef(0);
  const lastAutoKey = useRef("");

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
        setLoading(false);
        const choices = models.asr_eval_models ?? models.asr_models ?? [];
        const installedChoices = (models.asr_installed ?? []).filter((model) =>
          choices.includes(model),
        );
        setAvailable(choices);
        setInstalled(installedChoices);
        setSelected((current) => {
          const usable = current.filter((model) => choices.includes(model));
          if (usable.length) return usable;
          if (installedChoices.length) return installedChoices;
          const fallback = DEFAULT_MODELS.filter((model) => choices.includes(model));
          return fallback.length ? fallback : choices.slice(0, 2);
        });
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setLoading(false);
          setError(err instanceof Error ? err.message : t("accuracy.failed"));
        }
      });
    return () => {
      cancelled = true;
      abortRef.current?.abort();
    };
  }, [t]);

  useEffect(() => {
    let cancelled = false;
    let previous: AsrEvalStatus | null = null;
    const refreshResult = () =>
      api
        .asrEval()
        .then((stored) => {
          if (cancelled || !stored) return;
          setResult((current) => {
            if (
              current &&
              current.generated_at === stored.generated_at &&
              current.rows.length === stored.rows.length &&
              current.models.length === stored.models.length
            ) {
              return current;
            }
            return stored;
          });
        })
        .catch(() => undefined);
    const load = () =>
      api
        .asrEvalStatus()
        .then((status) => {
          if (cancelled) return;
          setEvalStatus(status);
          if (previous) {
            const completedChanged =
              (previous.completed ?? []).join("|") !== (status.completed ?? []).join("|");
            if (completedChanged || (previous.running && !status.running)) {
              void refreshResult();
            }
          }
          previous = status;
        })
        .catch(() => undefined);
    void load();
    const timer = window.setInterval(load, 5000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelectedId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedId]);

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
    setLiveRows([]);
    setProgress({ done: 0, total: fixtures.length });
    setModelProgress(
      Object.fromEntries(selected.map((model) => [model, { done: 0, total: fixtures.length }])),
    );
    try {
      await api.runAsrEval(
        selected,
        (event) => {
          if (event.type === "start") {
            setLiveRows([]);
            setProgress({ done: 0, total: event.fixtures.length });
            setModelProgress(
              Object.fromEntries(
                event.models.map((model) => [model, { done: 0, total: event.fixtures.length }]),
              ),
            );
            appendLog({
              kind: "start",
              models: event.models,
              clips: event.fixtures.length,
            });
          } else if (event.type === "fixture") {
            setLiveRows((current) => [...current, ...event.rows]);
            setProgress({ done: event.index, total: event.total });
            setModelProgress((current) => {
              const next = { ...current };
              for (const row of event.rows) {
                next[row.model] = { done: event.index, total: event.total };
              }
              return next;
            });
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
            setLiveRows([]);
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

  const bestWerByFixture = useMemo(() => {
    const map = new Map<string, number>();
    for (const [fixtureId, rows] of rowsByFixture) {
      const best = bestRow(rows);
      if (best?.wer !== null && best?.wer !== undefined) map.set(fixtureId, best.wer);
    }
    return map;
  }, [rowsByFixture]);

  const decadeOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const fixture of ordered) {
      const label = decadeOf(fixtureYear(fixture));
      if (label) counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => Number(a[0].slice(0, 4)) - Number(b[0].slice(0, 4)));
  }, [ordered]);

  const kindOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const fixture of ordered) {
      const value = fixture.content?.kind;
      if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) =>
      kindLabel(a[0], t).localeCompare(kindLabel(b[0], t), undefined, { sensitivity: "base" }),
    );
  }, [ordered, t]);

  const languageOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const fixture of ordered) {
      const base = languageBase(fixture.language);
      if (base) counts.set(base, (counts.get(base) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) =>
      languageName(a[0], lang).localeCompare(languageName(b[0], lang)),
    );
  }, [ordered, lang]);

  const speakerOptions = useMemo(() => {
    const counts = new Map<number, number>();
    for (const fixture of ordered) {
      const count = fixture.content?.speakers;
      if (count) counts.set(count, (counts.get(count) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => a[0] - b[0]);
  }, [ordered]);

  const sourceOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const fixture of ordered) {
      const label = sourceLabel(fixture);
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [ordered]);

  const groupLabel = (key: string): string => {
    if (groupBy === "profile") return t(profileKey(key as EvalProfile)) || key;
    if (groupBy === "language") {
      return key === "auto"
        ? t("common.auto")
        : `${languageFlag(key)} ${languageName(key, lang)}`;
    }
    if (groupBy === "kind") return kindLabel(key, t) || key;
    return key;
  };

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return ordered.filter((fixture) => {
      if (profile !== ALL && fixture.profile !== profile) return false;
      if (kind !== ALL && (fixture.content?.kind ?? "") !== kind) return false;
      if (language !== ALL && languageBase(fixture.language) !== language) return false;
      if (decade !== ALL && decadeOf(fixtureYear(fixture)) !== decade) return false;
      if (speakers !== ALL && String(fixture.content?.speakers ?? "") !== speakers) return false;
      if (source !== ALL && sourceLabel(fixture) !== source) return false;
      if (!needle) return true;
      const haystack = [
        fixtureTitle(fixture),
        fixture.id,
        fixture.notes,
        fixture.source.title,
        fixture.source.creator,
        fixture.source.license,
        fixture.source.captions,
        fixture.content?.topic,
        fixture.content?.accent,
        fixture.content?.kind,
        fixture.content?.environment,
        fixture.content?.mic,
        fixture.language,
        fixture.language ? languageName(fixture.language, lang) : null,
        fixture.content?.kind ? kindLabel(fixture.content.kind, t) : null,
        String(fixtureYear(fixture) ?? ""),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [decade, kind, lang, language, ordered, profile, query, source, speakers, t]);

  function sortFixtures(a: EvalFixture, b: EvalFixture): number {
    const yearA = fixtureYear(a) ?? 0;
    const yearB = fixtureYear(b) ?? 0;
    const durationA = a.duration_s ?? 0;
    const durationB = b.duration_s ?? 0;
    const speakersA = a.content?.speakers ?? 0;
    const speakersB = b.content?.speakers ?? 0;
    if (sort === "yearDesc") return yearB - yearA || fixtureTitle(a).localeCompare(fixtureTitle(b));
    if (sort === "yearAsc") return yearA - yearB || fixtureTitle(a).localeCompare(fixtureTitle(b));
    if (sort === "longest") return durationB - durationA;
    if (sort === "shortest") return durationA - durationB;
    if (sort === "speakers") return speakersB - speakersA || yearA - yearB;
    if (sort === "wer") {
      const werA = bestWerByFixture.get(a.id) ?? Number.POSITIVE_INFINITY;
      const werB = bestWerByFixture.get(b.id) ?? Number.POSITIVE_INFINITY;
      if (werA !== werB) return werA - werB;
      return fixtureTitle(a).localeCompare(fixtureTitle(b));
    }
    return fixtureTitle(a).localeCompare(fixtureTitle(b), undefined, { sensitivity: "base" });
  }

  const groupEntries = useMemo(() => {
    if (groupBy === "none") return [];
    const counts = new Map<string, number>();
    for (const fixture of filtered) {
      const key = fixtureGroupKey(fixture, groupBy);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...counts.entries()]
      .map(([key, count]) => ({ key, count, label: groupLabel(key) }))
      .sort((a, b) => {
        const sortA = fixtureGroupSort(a.key, groupBy);
        const sortB = fixtureGroupSort(b.key, groupBy);
        if (typeof sortA === "number" && typeof sortB === "number") return sortA - sortB;
        return String(sortA).localeCompare(String(sortB), undefined, { sensitivity: "base" });
      });
  }, [filtered, groupBy, lang, t]);

  const sorted = useMemo(() => {
    const orderedList = [...filtered].sort(sortFixtures);
    if (groupBy === "none") return orderedList;
    const grouped = new Map<string, EvalFixture[]>();
    for (const fixture of orderedList) {
      const key = fixtureGroupKey(fixture, groupBy);
      const bucket = grouped.get(key) ?? [];
      bucket.push(fixture);
      grouped.set(key, bucket);
    }
    return groupEntries.flatMap((entry) => grouped.get(entry.key) ?? []);
  }, [bestWerByFixture, filtered, groupBy, groupEntries, sort]);

  const pageCount = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const paged = useMemo(
    () => sorted.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE),
    [currentPage, sorted],
  );
  const pages = useMemo(() => pageItems(currentPage, pageCount), [currentPage, pageCount]);

  useEffect(() => {
    if (tab !== "content") {
      lastAutoKey.current = "";
      return;
    }
    if (!paged.length) return;
    const key = paged.map((fixture) => fixture.id).join("|");
    if (lastAutoKey.current === key) return;
    lastAutoKey.current = key;
    if (!selectedId || !paged.some((fixture) => fixture.id === selectedId)) {
      setSelectedId(paged[0].id);
    }
  }, [paged, selectedId, tab]);

  // A new query starts at the first page; data changes clamp a stale page.
  useEffect(() => {
    setPage(1);
  }, [query, profile, kind, language, speakers, decade, source, groupBy, sort]);

  useEffect(() => {
    if (page > pageCount) setPage(pageCount);
  }, [page, pageCount]);


  const selectedFixture = selectedId ? fixturesById.get(selectedId) ?? null : null;
  const selectedRows = selectedFixture ? rowsByFixture.get(selectedFixture.id) ?? [] : [];

  const stats = useMemo(() => {
    const seconds = ordered.reduce((sum, fixture) => sum + (fixture.duration_s ?? 0), 0);
    const languages = new Set(
      ordered.map((fixture) => languageBase(fixture.language)).filter(Boolean),
    );
    const sources = new Set(
      ordered.map(
        (fixture) => fixture.source.creator ?? fixture.source.corpus ?? sourceLabel(fixture),
      ),
    );
    const speakerCounts = ordered
      .map((fixture) => fixture.content?.speakers)
      .filter((value): value is number => typeof value === "number");
    const minSpeakers = speakerCounts.length ? Math.min(...speakerCounts) : 0;
    const maxSpeakers = speakerCounts.length ? Math.max(...speakerCounts) : 0;
    return {
      clips: ordered.length,
      minutes: Math.round(seconds / 60),
      languages: languages.size,
      sources: sources.size,
      decades: decadeOptions.length,
      speakers: minSpeakers && maxSpeakers ? `${minSpeakers}–${maxSpeakers}` : "—",
    };
  }, [decadeOptions.length, ordered]);

  const filtersActive =
    query.trim() !== "" ||
    profile !== ALL ||
    kind !== ALL ||
    language !== ALL ||
    speakers !== ALL ||
    decade !== ALL ||
    source !== ALL;

  const clearFilters = () => {
    setQuery("");
    setProfile(ALL);
    setKind(ALL);
    setLanguage(ALL);
    setSpeakers(ALL);
    setDecade(ALL);
    setSource(ALL);
  };

  return (
    <div
      className={`page accuracy-page accuracy-tab-${tab} accuracy-mode-${mode}${
        selectedFixture ? " has-detail" : ""
      }`}
    >
      <nav className="accuracy-modes" aria-label={t("accuracy.modes.label")}>
        <Link
          to="/accuracy/asr/overview"
          className={`accuracy-mode-button${mode === "asr" ? " is-active" : ""}`}
          aria-current={mode === "asr" ? "page" : undefined}
        >
          <Icon name="wave" size={14} />
          {t("accuracy.mode.asr")}
        </Link>
        <Link
          to="/accuracy/reasoning/models"
          className={`accuracy-mode-button${mode === "reasoning" ? " is-active" : ""}`}
          aria-current={mode === "reasoning" ? "page" : undefined}
        >
          <Icon name="sparkles" size={14} />
          {t("accuracy.mode.reasoning")}
        </Link>
      </nav>

      {mode === "reasoning" ? (
        <ReasoningAccuracy tab={reasoningTab} />
      ) : (
        <>
      {error ? (
        <div className="banner banner-error">
          <Icon name="alert" />
          <div>
            <strong>{t("accuracy.failed")}</strong>
            <span>{error}</span>
          </div>
        </div>
      ) : null}

      <nav className="accuracy-tabs" role="tablist" aria-label={t("accuracy.tabs.label")}>
        <Link
          role="tab"
          to="/accuracy/asr/overview"
          id="accuracy-tab-overview"
          aria-selected={tab === "overview"}
          className={`accuracy-tab${tab === "overview" ? " is-active" : ""}`}
        >
          {t("accuracy.tabs.overview")}
          <span className="accuracy-tab-count">{result?.fixtures.length ?? 0}</span>
        </Link>
        <Link
          role="tab"
          to="/accuracy/asr/content"
          id="accuracy-tab-content"
          aria-selected={tab === "content"}
          aria-controls="accuracy-content"
          className={`accuracy-tab${tab === "content" ? " is-active" : ""}`}
        >
          {t("accuracy.tabs.content")}
          <span className="accuracy-tab-count">{ordered.length}</span>
        </Link>
        <Link
          role="tab"
          to="/accuracy/asr/analysis"
          id="accuracy-tab-analysis"
          aria-selected={tab === "analysis"}
          aria-controls="accuracy-analysis"
          className={`accuracy-tab${tab === "analysis" ? " is-active" : ""}`}
        >
          {t("accuracy.tabs.analysis")}
          <span className="accuracy-tab-count">{result?.models.length ?? 0}</span>
        </Link>
        <Link
          role="tab"
          to="/accuracy/asr/ensemble"
          id="accuracy-tab-ensemble"
          aria-selected={tab === "ensemble"}
          aria-controls="accuracy-ensemble"
          className={`accuracy-tab${tab === "ensemble" ? " is-active" : ""}`}
        >
          {t("accuracy.tabs.ensemble")}
          <span className="accuracy-tab-count">ROVER</span>
        </Link>
      </nav>

      <div
        id="accuracy-analysis"
        role="tabpanel"
        aria-labelledby="accuracy-tab-analysis"
        className={`accuracy-layout accuracy-tab-${tab}`}
      >
        <div className="accuracy-main">
          <div className="accuracy-overview-only">
      <header className="page-head">
        <div>
          <span className="eyebrow">{t("accuracy.eyebrow")}</span>
          <h1>{t("accuracy.title")}</h1>
          <p className="lede">
            {loading
              ? t("accuracy.lede.loading")
              : t("accuracy.lede", {
                  count: stats.clips,
                  languages: stats.languages,
                })}
          </p>
        </div>
      </header>
          {result ? (
            <p className="accuracy-meta muted small" data-testid="eval-meta">
              {t("accuracy.lastRun", {
                when: formatDateTime(result.generated_at, lang),
                host: result.host.machine ?? result.host.platform ?? "local",
              })}
            </p>
          ) : loading ? (
            <section className="panel accuracy-loading" data-testid="eval-loading">
              <span className="accuracy-spinner" aria-hidden="true" />
              <div>
                <h2>{t("accuracy.loading.title")}</h2>
                <p>{t("accuracy.loading.body")}</p>
              </div>
            </section>
          ) : (
            <section className="panel empty" data-testid="eval-empty">
              <Icon name="gauge" size={22} />
              <div>
                <h2>{t("accuracy.empty.title")}</h2>
                <p>{t("accuracy.empty.body")}</p>
              </div>
            </section>
          )}

          {loading ? null : (
            <ModelComparison
              available={available}
              installed={installed}
              summary={result?.summary ?? []}
              resultRows={result?.rows ?? []}
              liveRows={liveRows}
              fixturesById={fixturesById}
              selected={selected}
              onToggleSelected={toggleModel}
              onSelectInstalled={() => setSelected(installed)}
              onClear={() => setSelected([])}
              running={running}
              progress={progress}
              modelProgress={modelProgress}
              onRun={() => void run()}
              best={bestModel}
              scoredClips={result?.fixtures.length ?? 0}
              totalClips={ordered.length}
              externalStatus={evalStatus}
            />
          )}
          </div>

          <div className="accuracy-analysis-only">
            <AccuracyInsights
              fixtures={fixtures}
              rows={result?.rows ?? []}
              summary={result?.summary ?? []}
            />
          </div>

          <div
            id="accuracy-ensemble"
            role="tabpanel"
            aria-labelledby="accuracy-tab-ensemble"
            className="accuracy-ensemble-only"
          >
            <EnsembleComparison result={result} fixturesById={fixturesById} active={tab === "ensemble"} />
          </div>

      <div
        id="accuracy-content"
        role="tabpanel"
        aria-labelledby="accuracy-tab-content"
        className="accuracy-content-only"
      >
      <section className="panel accuracy-catalog">
        <header className="panel-head accuracy-catalog-head">
          <div>
            <h2>{t("accuracy.catalog.title")}</h2>
            <p>
              {t("accuracy.catalog.subtitle", {
                count: stats.clips,
                minutes: stats.minutes,
                decades: stats.decades,
                languages: stats.languages,
                sources: stats.sources,
              })}
            </p>
          </div>
          <div className="accuracy-stats">
            <div>
              <span>{stats.clips}</span>
              <em>{t("accuracy.stats.clips")}</em>
            </div>
            <div>
              <span>{stats.minutes}</span>
              <em>{t("accuracy.stats.minutes")}</em>
            </div>
            <div>
              <span>{stats.languages}</span>
              <em>{t("accuracy.stats.languages")}</em>
            </div>
            <div>
              <span>{stats.speakers}</span>
              <em>{t("accuracy.stats.speakers")}</em>
            </div>
            <div>
              <span>{stats.decades}</span>
              <em>{t("accuracy.stats.decades")}</em>
            </div>
            <div>
              <span>{stats.sources}</span>
              <em>{t("accuracy.stats.sources")}</em>
            </div>
          </div>
        </header>

        <div className="accuracy-decades" role="group" aria-label={t("accuracy.filters.decade")}>
          <button
            type="button"
            className={`accuracy-decade${decade === ALL ? " is-active" : ""}`}
            onClick={() => setDecade(ALL)}
          >
            {t("accuracy.filters.allDecades")}
            <span>{ordered.length}</span>
          </button>
          {decadeOptions.map(([label, count]) => (
            <button
              key={label}
              type="button"
              className={`accuracy-decade${decade === label ? " is-active" : ""}`}
              onClick={() => setDecade(decade === label ? ALL : label)}
            >
              {label}
              <span>{count}</span>
            </button>
          ))}
        </div>

        <div className="accuracy-controls">
          <label className="accuracy-search" htmlFor="accuracy-search">
            <Icon name="search" size={15} />
            <input
              id="accuracy-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("accuracy.filters.searchPlaceholder")}
              aria-label={t("accuracy.filters.search")}
            />
          </label>

          <div className="accuracy-profile-filter" role="group" aria-label={t("accuracy.filters.profile")}>
            <button
              type="button"
              className={`accuracy-profile-chip${profile === ALL ? " is-active" : ""}`}
              onClick={() => setProfile(ALL)}
            >
              {t("accuracy.filters.all")}
            </button>
            {PROFILE_ORDER.map((value) => {
              const count = ordered.filter((fixture) => fixture.profile === value).length;
              return (
                <button
                  key={value}
                  type="button"
                  className={`accuracy-profile-chip profile-${value}${
                    profile === value ? " is-active" : ""
                  }`}
                  onClick={() => setProfile(profile === value ? ALL : value)}
                >
                  {t(profileKey(value))}
                  <span>{count}</span>
                </button>
              );
            })}
          </div>

          <FilterSelect
            id="accuracy-filter-kind"
            label={t("accuracy.filters.kind")}
            value={kind}
            onChange={setKind}
          >
            <option value={ALL}>{t("accuracy.filters.allKinds")}</option>
            {kindOptions.map(([value, count]) => (
              <option key={value} value={value}>
                {kindLabel(value, t)} ({count})
              </option>
            ))}
          </FilterSelect>

          <FilterSelect
            id="accuracy-filter-language"
            label={t("accuracy.filters.language")}
            value={language}
            onChange={setLanguage}
          >
            <option value={ALL}>{t("accuracy.filters.allLanguages")}</option>
            {languageOptions.map(([value, count]) => (
              <option key={value} value={value}>
                {languageFlag(value)} {languageName(value, lang)} ({count})
              </option>
            ))}
          </FilterSelect>

          <FilterSelect
            id="accuracy-filter-speakers"
            label={t("accuracy.filters.speakers")}
            value={speakers}
            onChange={setSpeakers}
          >
            <option value={ALL}>{t("accuracy.filters.allSpeakers")}</option>
            {speakerOptions.map(([value, count]) => (
              <option key={value} value={String(value)}>
                {speakerLabel(value, t)} ({count})
              </option>
            ))}
          </FilterSelect>

          <FilterSelect
            id="accuracy-filter-source"
            label={t("accuracy.filters.source")}
            value={source}
            onChange={setSource}
          >
            <option value={ALL}>{t("accuracy.filters.allSources")}</option>
            {sourceOptions.map(([value, count]) => (
              <option key={value} value={value}>
                {value} ({count})
              </option>
            ))}
          </FilterSelect>

          <FilterSelect
            id="accuracy-filter-sort"
            label={t("accuracy.filters.sort")}
            value={sort}
            onChange={(value) => setSort(value as SortMode)}
          >
            {SORT_ORDER.map((value) => (
              <option key={value} value={value}>
                {t(`accuracy.sort.${value}` as TranslationKey)}
              </option>
            ))}
          </FilterSelect>

          <FilterSelect
            id="accuracy-filter-group"
            label={t("accuracy.filters.group")}
            value={groupBy}
            onChange={(value) => setGroupBy(value as CatalogGroup)}
          >
            {GROUP_ORDER.map((value) => (
              <option key={value} value={value}>
                {t(`accuracy.group.${value}` as TranslationKey)}
              </option>
            ))}
          </FilterSelect>

          {filtersActive ? (
            <button type="button" className="button ghost tiny" onClick={clearFilters}>
              <Icon name="close" size={12} />
              {t("accuracy.filters.clear")}
            </button>
          ) : null}
        </div>

        <div className={`accuracy-stage${selectedFixture ? " is-open" : ""}`}>
          <div className="accuracy-stage-main">
            <div className="accuracy-results">
              <span className="muted small">
                {t("accuracy.filters.result", {
                  shown: sorted.length,
                  total: ordered.length,
                })}
              </span>
              <span className="muted small">
                {t("accuracy.filters.decade")}: {decade === ALL ? t("accuracy.filters.all") : decade}
              </span>
            </div>
            {sorted.length ? (
              <>
                <div className="accuracy-grid">
                  {paged.map((fixture, index) => {
                    const groupKey =
                      groupBy === "none" ? null : fixtureGroupKey(fixture, groupBy);
                    const previousKey =
                      index > 0 && groupBy !== "none"
                        ? fixtureGroupKey(paged[index - 1], groupBy)
                        : null;
                    const showGroupHeader = Boolean(groupKey && groupKey !== previousKey);
                    const groupEntry = groupKey
                      ? groupEntries.find((entry) => entry.key === groupKey)
                      : null;
                    return (
                      <Fragment key={fixture.id}>
                        {showGroupHeader && groupEntry ? (
                          <div className="accuracy-group-head">
                            <span>{groupEntry.label}</span>
                            <em>{groupEntry.count}</em>
                          </div>
                        ) : null}
                        <FixtureCard
                          fixture={fixturesById.get(fixture.id) ?? fixture}
                          rows={rowsByFixture.get(fixture.id) ?? []}
                          selected={selectedId === fixture.id}
                          onSelect={() => setSelectedId(fixture.id)}
                        />
                      </Fragment>
                    );
                  })}
                </div>
                {pageCount > 1 ? (
                  <nav
                    className="accuracy-pagination"
                    aria-label={t("accuracy.pagination.label")}
                  >
                    <button
                      type="button"
                      className="accuracy-page-button"
                      onClick={() => setPage(currentPage - 1)}
                      disabled={currentPage === 1}
                    >
                      <Icon name="chevron" size={14} className="accuracy-page-chevron is-back" />
                      {t("accuracy.pagination.previous")}
                    </button>
                    <div className="accuracy-page-numbers">
                      {pages.map((item, index) =>
                        item === "gap" ? (
                          <span key={`gap-${index}`} className="accuracy-page-gap">
                            …
                          </span>
                        ) : (
                          <button
                            key={item}
                            type="button"
                            className={`accuracy-page-button accuracy-page-number${
                              item === currentPage ? " is-active" : ""
                            }`}
                            aria-current={item === currentPage ? "page" : undefined}
                            aria-label={t("accuracy.pagination.page", { page: item })}
                            onClick={() => setPage(item)}
                          >
                            {item}
                          </button>
                        ),
                      )}
                    </div>
                    <button
                      type="button"
                      className="accuracy-page-button"
                      onClick={() => setPage(currentPage + 1)}
                      disabled={currentPage === pageCount}
                    >
                      {t("accuracy.pagination.next")}
                      <Icon name="chevron" size={14} className="accuracy-page-chevron" />
                    </button>
                  </nav>
                ) : null}
              </>
            ) : (
              <div className="accuracy-grid-empty">
                <Icon name="search" size={22} />
                <p>{t("accuracy.filters.empty")}</p>
                <button type="button" className="button ghost tiny" onClick={clearFilters}>
                  {t("accuracy.filters.clear")}
                </button>
              </div>
            )}
          </div>
          {selectedFixture ? (
            <FixtureDetail
              key={selectedFixture.id}
              fixture={selectedFixture}
              rows={selectedRows}
              onClose={() => setSelectedId(null)}
            />
          ) : null}
        </div>
      </section>
      </div>
        </div>
        <aside className="accuracy-rail accuracy-analysis-only">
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
        </aside>
      </div>
        </>
      )}
    </div>
  );
}
