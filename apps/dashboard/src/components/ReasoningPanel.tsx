import { useEffect, useRef } from "react";
import { useI18n } from "../lib/i18n";
import type { ReasoningEntry } from "../lib/useSession";

export function ReasoningPanel({ entries }: { entries: ReasoningEntry[] }) {
  const { t } = useI18n();
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [entries.length]);

  return (
    <section className="panel reasoning-panel">
      <header className="panel-head">
        <div>
          <h2>{t("reasoning.title")}</h2>
          <p>{t("reasoning.subtitle")}</p>
        </div>
        <span className="badge badge-muted">{entries.length}</span>
      </header>
      <div className="panel-body reasoning-body">
        {entries.length === 0 ? (
          <div className="empty compact">
            <h3>{t("reasoning.empty.title")}</h3>
            <p>{t("reasoning.empty.body")}</p>
          </div>
        ) : (
          <ol className="reasoning-list">
            {entries.map((entry) => (
              <li
                key={entry.id}
                className={`reasoning-entry ${entry.status === "streaming" ? "is-streaming" : ""}`}
                data-testid="reasoning-entry"
              >
                <div className="entry-meta">
                  <span className="badge badge-accent">
                    {entry.engine}/{entry.model}
                  </span>
                  {entry.latency_ms != null ? (
                    <span className="muted">
                      {t("reasoning.latency", { ms: entry.latency_ms })}
                    </span>
                  ) : (
                    <span className="muted">{t("reasoning.streaming")}</span>
                  )}
                  {entry.pendingActions > 0 ? (
                    <span className="muted">
                      {t("reasoning.actions", { count: entry.pendingActions })}
                    </span>
                  ) : null}
                </div>
                <p className="entry-text">
                  {entry.text || "…"}
                  {entry.status === "streaming" ? <span className="caret" /> : null}
                </p>
              </li>
            ))}
          </ol>
        )}
        <div ref={endRef} />
      </div>
    </section>
  );
}
