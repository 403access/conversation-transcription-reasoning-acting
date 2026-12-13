import { useEffect, useRef } from "react";
import { useI18n } from "../lib/i18n";
import type { EvalFixture } from "../lib/protocol";

export type EvalLogPayload =
  | { kind: "start"; models: string[]; clips: number }
  | {
      kind: "fixture";
      fixtureId: string;
      model: string;
      index: number;
      total: number;
      wer: number | null;
      p95Ms: number;
      rtf: number | null;
      segments: number;
      words: number;
      error: string | null;
    }
  | { kind: "done"; models: number; clips: number; rows: number }
  | { kind: "error"; detail: string };

export type EvalLogEntry = EvalLogPayload & { id: number; at: number };

function formatTime(at: number, lang: string): string {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return "--:--:--";
  return date.toLocaleTimeString(lang === "de" ? "de-DE" : "en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function percent(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return `${(value * 100).toFixed(1)}%`;
}

function isError(entry: EvalLogEntry): boolean {
  return entry.kind === "error" || (entry.kind === "fixture" && Boolean(entry.error));
}

function EntryBody({
  entry,
  fixtures,
}: {
  entry: EvalLogEntry;
  fixtures: Map<string, EvalFixture>;
}) {
  const { t } = useI18n();

  if (entry.kind === "start") {
    return (
      <p className="accuracy-log-message">
        {t("accuracy.log.start", {
          models: entry.models.join(", "),
          clips: entry.clips,
        })}
      </p>
    );
  }

  if (entry.kind === "done") {
    return (
      <p className="accuracy-log-message">
        {t("accuracy.log.done", {
          models: entry.models,
          clips: entry.clips,
          rows: entry.rows,
        })}
      </p>
    );
  }

  if (entry.kind === "error") {
    return (
      <>
        <p className="accuracy-log-message">{t("accuracy.log.error")}</p>
        <p className="accuracy-log-detail">{entry.detail}</p>
      </>
    );
  }

  const fixture = fixtures.get(entry.fixtureId);
  const title = fixture?.source.title ?? fixture?.id ?? t("accuracy.log.unknownFixture");
  return (
    <>
      <p className="accuracy-log-message">
        {t("accuracy.log.fixture", {
          model: entry.model,
          fixture: title,
          index: entry.index,
          total: entry.total,
        })}
      </p>
      <div className="accuracy-log-metrics">
        <span>{t("accuracy.log.metric.wer", { value: percent(entry.wer) })}</span>
        <span>{t("accuracy.log.metric.p95", { value: Math.round(entry.p95Ms) })}</span>
        {entry.rtf !== null ? (
          <span>{t("accuracy.log.metric.rtf", { value: entry.rtf.toFixed(1) })}</span>
        ) : null}
        <span>{t("accuracy.log.metric.segments", { count: entry.segments })}</span>
        <span>{t("accuracy.log.metric.words", { count: entry.words })}</span>
      </div>
      {entry.error ? <p className="accuracy-log-detail">{entry.error}</p> : null}
    </>
  );
}

export function EvalRunLog({
  entries,
  fixtures,
  running,
}: {
  entries: EvalLogEntry[];
  fixtures: Map<string, EvalFixture>;
  running: boolean;
}) {
  const { t, lang } = useI18n();
  const bodyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const body = bodyRef.current;
    if (body) body.scrollTop = body.scrollHeight;
  }, [entries.length, running]);

  return (
    <section className="panel accuracy-log-panel" data-testid="eval-log">
      <header className="panel-head">
        <div>
          <h2>{t("accuracy.log.title")}</h2>
          <p>{t("accuracy.log.subtitle")}</p>
        </div>
        <span className={`badge ${running ? "badge-accent" : "badge-muted"}`}>
          {running ? t("accuracy.log.live") : entries.length}
        </span>
      </header>
      <div
        className="accuracy-log-body"
        ref={bodyRef}
        role="log"
        aria-live="polite"
        aria-busy={running}
      >
        {entries.length === 0 ? (
          <p className="accuracy-log-empty muted small">
            {running ? t("accuracy.log.waiting") : t("accuracy.log.empty")}
          </p>
        ) : (
          <ol className="accuracy-log-list">
            {entries.map((entry) => {
              const error = isError(entry);
              return (
                <li
                  key={entry.id}
                  className={`accuracy-log-item kind-${entry.kind}${error ? " is-error" : ""}`}
                  data-testid="eval-log-item"
                  data-kind={entry.kind}
                  data-status={error ? "error" : "ok"}
                >
                  <span className="accuracy-log-time">{formatTime(entry.at, lang)}</span>
                  <span className={`accuracy-log-kind kind-${entry.kind}`}>
                    {t(`accuracy.log.kind.${entry.kind}`)}
                  </span>
                  <div className="accuracy-log-main">
                    <EntryBody entry={entry} fixtures={fixtures} />
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
}
