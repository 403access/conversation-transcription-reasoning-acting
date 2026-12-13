import { memo } from "react";
import { useI18n, type TranslationKey } from "../lib/i18n";
import type { ActivityEntry, ActivityKind } from "../lib/useSession";

const KIND_KEYS: Record<ActivityKind, TranslationKey> = {
  asr: "processing.kind.asr",
  reasoning: "processing.kind.reasoning",
  tts: "processing.kind.tts",
  action: "processing.kind.action",
  system: "processing.kind.system",
};

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

function formatTime(at: number, lang: string): string {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleTimeString(lang === "de" ? "de-DE" : "en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function ProcessingLogBase({ activity }: { activity: ActivityEntry[] }) {
  const { t, lang } = useI18n();
  const rows = [...activity].reverse();

  return (
    <section className="panel processing-panel">
      <header className="panel-head">
        <div>
          <h2>{t("processing.title")}</h2>
          <p>{t("processing.subtitle")}</p>
        </div>
        <span className="badge badge-muted">{activity.length}</span>
      </header>
      <div className="panel-body processing-body">
        {rows.length === 0 ? (
          <p className="muted small">{t("processing.empty")}</p>
        ) : (
          <ol className="processing-list">
            {rows.map((entry) => {
              const tokensTitle =
                entry.promptTokens != null || entry.completionTokens != null
                  ? t("reasoning.tokenBreakdown", {
                      prompt: entry.promptTokens ?? 0,
                      completion: entry.completionTokens ?? 0,
                    })
                  : undefined;
              return (
                <li
                  key={entry.id}
                  className={`processing-item is-${entry.status}`}
                  data-testid="processing-item"
                  data-kind={entry.kind}
                  data-status={entry.status}
                >
                  <span className="processing-time">{formatTime(entry.at, lang)}</span>
                  <span className={`processing-kind kind-${entry.kind}`}>
                    {t(KIND_KEYS[entry.kind])}
                  </span>
                  <span className="processing-detail" title={entry.detail}>
                    {entry.detail}
                  </span>
                  <span className="processing-metrics">
                    {entry.status === "running" ? (
                      <span className="processing-running">{t("processing.running")}</span>
                    ) : null}
                    {entry.status === "error" ? (
                      <span className="processing-error">{t("processing.failed")}</span>
                    ) : null}
                    {entry.latencyMs != null ? (
                      <span title={t("processing.latencyHint")}>
                        {formatDuration(entry.latencyMs)}
                      </span>
                    ) : null}
                    {entry.totalTokens != null ? (
                      <span title={tokensTitle}>
                        {t("processing.tokens", { count: entry.totalTokens })}
                      </span>
                    ) : null}
                  </span>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
}

export const ProcessingLog = memo(ProcessingLogBase);
