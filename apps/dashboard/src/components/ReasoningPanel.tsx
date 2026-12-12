import { useEffect, useRef } from "react";
import type { ReasoningEntry } from "../lib/useSession";

export function ReasoningPanel({ entries }: { entries: ReasoningEntry[] }) {
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [entries.length]);

  return (
    <section className="panel reasoning-panel">
      <header className="panel-head">
        <div>
          <h2>Reasoning</h2>
          <p>Local model reflections on the recent context</p>
        </div>
        <span className="badge badge-muted">{entries.length}</span>
      </header>
      <div className="panel-body reasoning-body">
        {entries.length === 0 ? (
          <div className="empty compact">
            <h3>No reasoning yet</h3>
            <p>
              Once an utterance lands, CTRA debounces the stream and asks the local model what
              matters. You can also press “Reason now”.
            </p>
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
                    <span className="muted">{entry.latency_ms}ms</span>
                  ) : (
                    <span className="muted">streaming…</span>
                  )}
                  {entry.pendingActions > 0 ? (
                    <span className="muted">{entry.pendingActions} actions</span>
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
