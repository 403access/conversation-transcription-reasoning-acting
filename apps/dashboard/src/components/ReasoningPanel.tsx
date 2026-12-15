import { Fragment, memo, useEffect, useRef, useState } from "react";
import { formatDateTime } from "../lib/format";
import { useI18n } from "../lib/i18n";
import type { ActionRecord } from "../lib/protocol";
import type { ReasoningEntry, SpeechView } from "../lib/useSession";
import { DetailTable, type DetailTableGroup } from "./DetailTable";
import { Icon } from "./Icon";
import { actionPayloadSummary, StructuredText } from "./PayloadView";

const ACTION_STATUS_KEYS: Record<string, string> = {
  executed: "action.status.executed",
  rejected: "action.status.rejected",
  proposed: "action.status.proposed",
  todo: "action.status.todo",
  doing: "action.status.doing",
  done: "action.status.done",
};

function formatElapsed(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  if (totalSeconds < 1) return "<1 s";
  if (totalSeconds < 60) return `${totalSeconds} s`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) return seconds ? `${minutes} min ${seconds} s` : `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remMinutes = minutes % 60;
  if (hours < 24) {
    return remMinutes ? `${hours} h ${remMinutes} min` : `${hours} h`;
  }
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours ? `${days} d ${remHours} h` : `${days} d`;
}

function ReasoningPanelBase({
  entries,
  speech,
  onSpeak,
  onStop,
  actions = [],
}: {
  entries: ReasoningEntry[];
  speech: SpeechView;
  onSpeak: (reasoningId: string, text: string) => void;
  onStop: () => void;
  actions?: ActionRecord[];
}) {
  const { t, lang } = useI18n();
  const endRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = selectedId
    ? entries.find((entry) => entry.id === selectedId) ?? null
    : null;
  const linkedActions = selected
    ? actions.filter((action) => action.reasoning_id === selected.id)
    : [];
  const selectedTokensPerSecond =
    selected &&
    selected.completionTokens != null &&
    selected.latency_ms
      ? (selected.completionTokens / (selected.latency_ms / 1000)).toFixed(1)
      : null;
  const selectedTtsLatency =
    selected && speech.trigger === selected.id ? speech.latencyMs : null;
  const reasoningDetailGroups: DetailTableGroup[] = selected
    ? [
        {
          label: t("reasoning.details.group.model"),
          rows: [
            {
              label: t("reasoning.details.engine"),
              value: selected.engine,
            },
            {
              label: t("reasoning.details.model"),
              value: selected.model,
            },
            ...(selected.trigger
              ? [
                  {
                    label: t("reasoning.details.trigger"),
                    value: selected.trigger,
                  },
                ]
              : []),
            {
              label: t("reasoning.details.pendingActions"),
              value: selected.pendingActions,
            },
          ],
        },
        {
          label: t("reasoning.details.group.performance"),
          rows: [
            ...(selected.latency_ms != null
              ? [
                  {
                    label: t("reasoning.details.duration"),
                    value: `${selected.latency_ms} ms`,
                  },
                ]
              : []),
            ...(selectedTokensPerSecond
              ? [
                  {
                    label: t("reasoning.details.throughput"),
                    value: `${selectedTokensPerSecond} tok/s`,
                  },
                ]
              : []),
            ...(selectedTtsLatency != null
              ? [
                  {
                    label: t("reasoning.details.ttsLatency"),
                    value: `${selectedTtsLatency} ms`,
                  },
                ]
              : []),
          ],
        },
        {
          label: t("reasoning.details.group.tokens"),
          rows: [
            ...(selected.promptTokens != null
              ? [
                  {
                    label: t("reasoning.details.promptTokens"),
                    value: selected.promptTokens,
                  },
                ]
              : []),
            ...(selected.completionTokens != null
              ? [
                  {
                    label: t("reasoning.details.completionTokens"),
                    value: selected.completionTokens,
                  },
                ]
              : []),
            ...(selected.totalTokens != null
              ? [
                  {
                    label: t("reasoning.details.totalTokens"),
                    value: selected.totalTokens,
                  },
                ]
              : []),
          ],
        },
        {
          label: t("reasoning.details.group.metadata"),
          rows: [
            ...(selected.createdAt
              ? [
                  {
                    label: t("reasoning.details.created"),
                    value: formatDateTime(selected.createdAt, lang),
                  },
                ]
              : []),
            {
              label: t("reasoning.details.id"),
              value: <code>{selected.id}</code>,
            },
          ],
        },
      ]
    : [];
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

  useEffect(() => {
    if (!selectedId) return;
    closeRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelectedId(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedId]);

  const openDetails = (entry: ReasoningEntry) => setSelectedId(entry.id);

  return (
    <>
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
              {entries.map((entry, index) => {
                const speaking = speech.trigger === entry.id && speechActive;
                const previous = index > 0 ? entries[index - 1] : null;
                const elapsedMs =
                  previous?.createdAt && entry.createdAt
                    ? Date.parse(entry.createdAt) - Date.parse(previous.createdAt)
                    : NaN;
                const elapsed = Number.isFinite(elapsedMs)
                  ? formatElapsed(elapsedMs)
                  : null;
                return (
                  <Fragment key={entry.id}>
                  {elapsed ? (
                    <li
                      className="reasoning-elapsed"
                      role="separator"
                      aria-label={t("reasoning.elapsed", { duration: elapsed })}
                    >
                      <span>{t("reasoning.elapsed", { duration: elapsed })}</span>
                    </li>
                  ) : null}
                  <li
                    role="button"
                    tabIndex={0}
                    aria-haspopup="dialog"
                    aria-label={t("reasoning.openDetails", {
                      model: `${entry.engine}/${entry.model}`,
                    })}
                    className={`reasoning-entry ${entry.status === "streaming" ? "is-streaming" : ""} ${speaking ? "is-speaking" : ""} ${
                      selectedId === entry.id ? "is-selected" : ""
                    }`.trim()}
                    data-testid="reasoning-entry"
                    onClick={() => openDetails(entry)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        openDetails(entry);
                      }
                    }}
                  >
                    <div className="entry-meta entry-actions">
                      {entry.createdAt ? (
                        <span
                          className="entry-time"
                          data-testid="reasoning-time"
                        >
                          {formatDateTime(entry.createdAt, lang)}
                        </span>
                      ) : null}
                      <button
                        type="button"
                        className={`icon-button tiny ${speaking ? "is-speaking" : ""}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          onSpeak(entry.id, entry.text);
                        }}
                        onKeyDown={(event) => event.stopPropagation()}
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
                  </Fragment>
                );
              })}
            </ol>
          )}
          <div ref={endRef} />
        </div>
      </section>

      {selected ? (
        <>
          <button
            type="button"
            className="session-details-backdrop"
            aria-hidden="true"
            tabIndex={-1}
            onClick={() => setSelectedId(null)}
          />
          <aside
            id="reasoning-details-sidebar"
            className="session-details-sidebar"
            role="dialog"
            aria-modal="true"
            aria-labelledby="reasoning-details-title"
            data-testid="reasoning-detail-sidebar"
          >
            <header className="session-details-head">
              <div>
                <span className="eyebrow">{t("reasoning.details.eyebrow")}</span>
                <h2 id="reasoning-details-title">
                  {selected.engine}/{selected.model}
                </h2>
              </div>
              <button
                ref={closeRef}
                type="button"
                className="icon-button"
                onClick={() => setSelectedId(null)}
                aria-label={t("reasoning.details.close")}
                title={t("reasoning.details.close")}
              >
                <Icon name="close" size={15} />
              </button>
            </header>
            <div className="session-details-body">
              <div className="session-details-row">
                <span className="session-details-label">
                  {t("reasoning.details.status")}
                </span>
                <span
                  className={`badge ${
                    selected.status === "streaming"
                      ? "badge-warn"
                      : "badge-accent"
                  }`}
                >
                  {selected.status === "streaming"
                    ? t("reasoning.details.streaming")
                    : t("reasoning.details.done")}
                </span>
              </div>
              <section className="processing-detail-section">
                <span className="eyebrow">{t("reasoning.details.result")}</span>
                <div className="processing-detail-text">
                  {selected.text ? (
                    <StructuredText text={selected.text} />
                  ) : (
                    t("reasoning.details.noResult")
                  )}
                </div>
              </section>
              {selected.systemPrompt ? (
                <section className="processing-detail-section">
                  <span className="eyebrow">
                    {t("reasoning.details.systemPrompt")}
                  </span>
                  <div className="processing-detail-text">
                    {selected.systemPrompt}
                  </div>
                </section>
              ) : null}
              {selected.input ? (
                <section className="processing-detail-section">
                  <span className="eyebrow">{t("reasoning.details.input")}</span>
                  <div className="processing-detail-text">{selected.input}</div>
                </section>
              ) : null}
              {selected.prompt ? (
                <section className="processing-detail-section">
                  <span className="eyebrow">{t("reasoning.details.prompt")}</span>
                  <p className="processing-detail-text">{selected.prompt}</p>
                </section>
              ) : null}
              {linkedActions.length ? (
                <section className="processing-detail-section">
                  <span className="eyebrow">
                    {t("reasoning.details.linkedActions")}
                  </span>
                  <ul className="processing-related-list">
                    {linkedActions.map((action) => (
                      <li key={action.id} className="processing-related-item">
                        <div className="reasoning-linked-action">
                          <code>{action.type}</code>
                          {actionPayloadSummary(action) ? (
                            <span>{actionPayloadSummary(action)}</span>
                          ) : null}
                        </div>
                        <span className={`pill pill-${action.status}`}>
                          {ACTION_STATUS_KEYS[action.status]
                            ? t(
                                ACTION_STATUS_KEYS[action.status] as
                                  | "action.status.executed"
                                  | "action.status.rejected"
                                  | "action.status.proposed"
                                  | "action.status.todo"
                                  | "action.status.doing"
                                  | "action.status.done",
                              )
                            : action.status}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
              <DetailTable groups={reasoningDetailGroups} />
            </div>
          </aside>
        </>
      ) : null}
    </>
  );
}

export const ReasoningPanel = memo(ReasoningPanelBase);
