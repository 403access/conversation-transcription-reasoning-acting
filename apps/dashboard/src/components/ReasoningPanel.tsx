import { memo, useEffect, useRef } from "react";
import { useI18n } from "../lib/i18n";
import type { ReasoningEntry, SpeechView } from "../lib/useSession";
import { Icon } from "./Icon";
import { StructuredText } from "./PayloadView";

function ReasoningPanelBase({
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
  const speechTiming =
    speech.latencyMs != null
      ? speech.latencyMs < 1000
        ? `${speech.latencyMs} ms`
        : `${(speech.latencyMs / 1000).toFixed(1)} s`
      : null;
  const speechLabel =
    speech.status === "synthesizing"
      ? t("common.synthesizing")
      : speechTiming
        ? `${t("common.speaking")} · ${speechTiming}`
        : t("common.speaking");
  const speechTitle = [
    speech.text,
    speechTiming ? t("reasoning.tts", { ms: speech.latencyMs ?? 0 }) : null,
    speech.durationMs != null
      ? t("reasoning.audioLength", { seconds: (speech.durationMs / 1000).toFixed(1) })
      : null,
    speech.chars != null ? t("reasoning.chars", { count: speech.chars }) : null,
  ]
    .filter(Boolean)
    .join(" · ");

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
              data-latency={speech.latencyMs ?? ""}
              data-duration={speech.durationMs ?? ""}
              title={speechTitle}
            >
              <span className="speech-dot" />
              {speechLabel}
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
              const tokensPerSecond =
                entry.completionTokens != null && entry.latency_ms
                  ? (entry.completionTokens / (entry.latency_ms / 1000)).toFixed(1)
                  : null;
              const tokenBreakdown =
                entry.promptTokens != null || entry.completionTokens != null
                  ? t("reasoning.tokenBreakdown", {
                      prompt: entry.promptTokens ?? 0,
                      completion: entry.completionTokens ?? 0,
                    })
                  : undefined;
              const ttsLatency =
                speech.trigger === entry.id && speech.latencyMs != null
                  ? speech.latencyMs
                  : null;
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
                    {entry.totalTokens != null ? (
                      <span className="muted" title={tokenBreakdown}>
                        {t("reasoning.tokens", { count: entry.totalTokens })}
                      </span>
                    ) : null}
                    {tokensPerSecond ? (
                      <span className="muted">
                        {t("reasoning.tps", { value: tokensPerSecond })}
                      </span>
                    ) : null}
                    {ttsLatency != null ? (
                      <span className="muted">
                        {t("reasoning.tts", { ms: ttsLatency })}
                      </span>
                    ) : null}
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
                  <div className="entry-text">
                    {entry.text ? <StructuredText text={entry.text} /> : "…"}
                    {entry.status === "streaming" ? <span className="caret" /> : null}
                  </div>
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

export const ReasoningPanel = memo(ReasoningPanelBase);
