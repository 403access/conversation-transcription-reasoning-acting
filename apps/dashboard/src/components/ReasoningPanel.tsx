import { useEffect, useRef } from "react";
import { useI18n } from "../lib/i18n";
import type { ReasoningEntry, SpeechView } from "../lib/useSession";
import { Icon } from "./Icon";

export function ReasoningPanel({
  entries,
  speech,
  onSpeak,
  onStop,
}: {
  entries: ReasoningEntry[];
  speech: SpeechView;
  onSpeak: (reasoningId: string, text: string) => void;
  onStop: () => void;
}) {
  const { t } = useI18n();
  const endRef = useRef<HTMLDivElement>(null);
  const speechActive = speech.status === "synthesizing" || speech.status === "playing";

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
        <div className="reasoning-tools">
          {speechActive ? (
            <span
              className={`speech-indicator speech-${speech.status}`}
              data-testid="speech-indicator"
              data-status={speech.status}
              data-text={speech.text}
              data-language={speech.language ?? ""}
              data-engine={speech.engine}
              title={speech.text}
            >
              <span className="speech-dot" />
              {speech.status === "synthesizing"
                ? t("common.synthesizing")
                : t("common.speaking")}
            </span>
          ) : null}
          {speech.status === "playing" ? (
            <button
              type="button"
              className="icon-button tiny"
              onClick={onStop}
              aria-label={t("reasoning.stop")}
              title={t("reasoning.stop")}
              data-testid="stop-speech"
            >
              <Icon name="stop" size={12} />
            </button>
          ) : null}
          <span className="badge badge-muted">{entries.length}</span>
        </div>
      </header>
      <div className="panel-body reasoning-body">
        {entries.length === 0 ? (
          <div className="empty compact">
            <h3>{t("reasoning.empty.title")}</h3>
            <p>{t("reasoning.empty.body")}</p>
          </div>
        ) : (
          <ol className="reasoning-list">
            {entries.map((entry) => {
              const speaking = speech.trigger === entry.id && speechActive;
              return (
                <li
                  key={entry.id}
                  className={`reasoning-entry ${entry.status === "streaming" ? "is-streaming" : ""} ${speaking ? "is-speaking" : ""}`.trim()}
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
                    <button
                      type="button"
                      className={`icon-button tiny ${speaking ? "is-speaking" : ""}`}
                      onClick={() => onSpeak(entry.id, entry.text)}
                      disabled={entry.status === "streaming"}
                      aria-label={t("reasoning.speak")}
                      title={t("reasoning.speak")}
                      data-testid="speak-reasoning"
                    >
                      <Icon name="volume" size={13} />
                    </button>
                  </div>
                  <p className="entry-text">
                    {entry.text || "…"}
                    {entry.status === "streaming" ? <span className="caret" /> : null}
                  </p>
                </li>
              );
            })}
          </ol>
        )}
        <div ref={endRef} />
      </div>
    </section>
  );
}
