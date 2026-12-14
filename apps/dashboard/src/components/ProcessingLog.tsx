import { memo, useEffect, useRef, useState } from "react";
import { formatClock } from "../lib/format";
import { useI18n, type TranslationKey } from "../lib/i18n";
import type { ActionRecord, Artifact, Utterance } from "../lib/protocol";
import type {
  ActivityEntry,
  ActivityKind,
  ReasoningEntry,
} from "../lib/useSession";
import { Icon } from "./Icon";
import { PayloadBlock, StructuredText } from "./PayloadView";

const KIND_KEYS: Record<ActivityKind, TranslationKey> = {
  asr: "processing.kind.asr",
  reasoning: "processing.kind.reasoning",
  tts: "processing.kind.tts",
  action: "processing.kind.action",
  system: "processing.kind.system",
};

const STATUS_KEYS: Record<ActivityEntry["status"], TranslationKey> = {
  running: "processing.status.running",
  done: "processing.status.done",
  error: "processing.status.error",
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

function formatTimestamp(at: number, lang: string): string {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(lang === "de" ? "de-DE" : "en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}


function ProcessingLogBase({
  activity,
  utterances = [],
  reasoning = [],
  actions = [],
  artifacts = [],
}: {
  activity: ActivityEntry[];
  utterances?: Utterance[];
  reasoning?: ReasoningEntry[];
  actions?: ActionRecord[];
  artifacts?: Artifact[];
}) {
  const { t, lang } = useI18n();
  const rows = [...activity].reverse();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const selected = selectedId
    ? activity.find((entry) => entry.id === selectedId) ?? null
    : null;
  const utterance =
    selected?.kind === "asr"
      ? utterances.find((item) => item.id === selected.id)
      : undefined;
  const reasoningEntry =
    selected?.kind === "reasoning"
      ? reasoning.find((item) => item.id === selected.id)
      : undefined;
  const action =
    selected?.kind === "action"
      ? actions.find((item) => item.id === selected.id)
      : undefined;
  const linkedActions = reasoningEntry
    ? actions.filter((item) => item.reasoning_id === reasoningEntry.id)
    : [];
  const linkedArtifacts = action
    ? artifacts.filter((item) => item.action_id === action.id)
    : [];

  useEffect(() => {
    if (!selectedId) return;
    closeRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelectedId(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedId]);

  return (
    <>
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
                  <li key={entry.id}>
                    <button
                      type="button"
                      className={`processing-item is-${entry.status}${
                        selectedId === entry.id ? " is-selected" : ""
                      }`}
                      data-testid="processing-item"
                      data-kind={entry.kind}
                      data-status={entry.status}
                      aria-haspopup="dialog"
                      aria-label={t("processing.openDetails", {
                        kind: t(KIND_KEYS[entry.kind]),
                        detail: entry.detail,
                      })}
                      title={t("processing.openHint")}
                      onClick={() => setSelectedId(entry.id)}
                    >
                      <span className="processing-time">
                        {formatTime(entry.at, lang)}
                      </span>
                      <span className={`processing-kind kind-${entry.kind}`}>
                        {t(KIND_KEYS[entry.kind])}
                      </span>
                      <span className="processing-detail" title={entry.detail}>
                        {entry.detail}
                      </span>
                      <span className="processing-metrics">
                        {entry.status === "running" ? (
                          <span className="processing-running">
                            {t("processing.running")}
                          </span>
                        ) : null}
                        {entry.status === "error" ? (
                          <span className="processing-error">
                            {t("processing.failed")}
                          </span>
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
                    </button>
                  </li>
                );
              })}
            </ol>
          )}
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
            id="processing-details-sidebar"
            className="session-details-sidebar processing-detail-sidebar"
            role="dialog"
            aria-modal="true"
            aria-labelledby="processing-details-title"
            data-testid="processing-detail-sidebar"
          >
            <header className="session-details-head">
              <div>
                <span className="eyebrow">{t("processing.details.eyebrow")}</span>
                <h2 id="processing-details-title">
                  {t(KIND_KEYS[selected.kind])}
                </h2>
              </div>
              <button
                ref={closeRef}
                type="button"
                className="icon-button"
                onClick={() => setSelectedId(null)}
                aria-label={t("processing.details.close")}
                title={t("processing.details.close")}
              >
                <Icon name="close" size={15} />
              </button>
            </header>
            <div className="session-details-body">
              <div className="session-details-row">
                <span className="session-details-label">
                  {t("processing.details.status")}
                </span>
                <span
                  className={`badge ${
                    selected.status === "error"
                      ? "badge-warn processing-status-error"
                      : selected.status === "running"
                        ? "badge-muted"
                        : "badge-accent"
                  }`}
                >
                  {t(STATUS_KEYS[selected.status])}
                </span>
              </div>

              {selected.kind === "asr" ? (
                <section className="processing-detail-section">
                  <span className="eyebrow">
                    {t("processing.details.transcript")}
                  </span>
                  <p className="processing-detail-text">
                    {utterance?.text ?? selected.detail}
                  </p>
                </section>
              ) : null}

              {selected.kind === "reasoning" ? (
                <>
                  <section className="processing-detail-section">
                    <span className="eyebrow">
                      {t("processing.details.reasoningResult")}
                    </span>
                    {reasoningEntry?.text ? (
                      <div className="processing-detail-text">
                        <StructuredText text={reasoningEntry.text} />
                      </div>
                    ) : (
                      <p className="processing-detail-text">
                        {t("processing.details.noResult")}
                      </p>
                    )}
                  </section>
                  {reasoningEntry?.prompt ? (
                    <section className="processing-detail-section">
                      <span className="eyebrow">
                        {t("processing.details.prompt")}
                      </span>
                      <p className="processing-detail-text">
                        {reasoningEntry.prompt}
                      </p>
                    </section>
                  ) : null}
                  {linkedActions.length ? (
                    <section className="processing-detail-section">
                      <span className="eyebrow">
                        {t("processing.details.linkedActions")}
                      </span>
                      <ul className="processing-related-list">
                        {linkedActions.map((item) => (
                          <li key={item.id} className="processing-related-item">
                            <code>{item.type}</code>
                            <span className="badge badge-muted">{item.status}</span>
                          </li>
                        ))}
                      </ul>
                    </section>
                  ) : null}
                </>
              ) : null}

              {selected.kind === "action" ? (
                <>
                  <section className="processing-detail-section">
                    <span className="eyebrow">
                      {t("processing.details.payload")}
                    </span>
                    <div className="processing-detail-text">
                      <PayloadBlock value={action?.payload ?? null} />
                    </div>
                  </section>
                  <section className="processing-detail-section">
                    <span className="eyebrow">
                      {t("processing.details.result")}
                    </span>
                    <div className="processing-detail-text">
                      <PayloadBlock value={action?.result ?? null} />
                    </div>
                  </section>
                  {linkedArtifacts.length ? (
                    <section className="processing-detail-section">
                      <span className="eyebrow">
                        {t("processing.details.artifacts")}
                      </span>
                      <ul className="processing-related-list">
                        {linkedArtifacts.map((artifact) => (
                          <li
                            key={artifact.id}
                            className="processing-related-item is-artifact"
                          >
                            <div className="processing-related-head">
                              <code>{artifact.kind}</code>
                              <span className="muted small">{artifact.id}</span>
                            </div>
                            <PayloadBlock value={artifact.payload} />
                          </li>
                        ))}
                      </ul>
                    </section>
                  ) : null}
                </>
              ) : null}

              {selected.kind === "tts" ? (
                <section className="processing-detail-section">
                  <span className="eyebrow">
                    {t("processing.details.spokenText")}
                  </span>
                  <p className="processing-detail-text">
                    {selected.text || t("processing.details.noResult")}
                  </p>
                </section>
              ) : null}

              {selected.kind === "system" ? (
                <section className="processing-detail-section">
                  <span className="eyebrow">
                    {t("processing.details.detail")}
                  </span>
                  <p className="processing-detail-text">{selected.detail}</p>
                </section>
              ) : null}

              <dl className="session-details-facts">
                <div>
                  <dt>{t("processing.details.kind")}</dt>
                  <dd>{t(KIND_KEYS[selected.kind])}</dd>
                </div>
                <div>
                  <dt>{t("processing.details.time")}</dt>
                  <dd>{formatTimestamp(selected.at, lang)}</dd>
                </div>
                {utterance ? (
                  <>
                    <div>
                      <dt>{t("processing.details.start")}</dt>
                      <dd>{formatClock(utterance.start_ms)}</dd>
                    </div>
                    <div>
                      <dt>{t("processing.details.end")}</dt>
                      <dd>{formatClock(utterance.end_ms)}</dd>
                    </div>
                    <div>
                      <dt>{t("processing.details.audioDuration")}</dt>
                      <dd>
                        {((utterance.end_ms - utterance.start_ms) / 1000).toFixed(1)} s
                      </dd>
                    </div>
                    <div>
                      <dt>{t("processing.details.words")}</dt>
                      <dd>
                        {utterance.text.split(/\s+/).filter(Boolean).length}
                      </dd>
                    </div>
                    {utterance.language ? (
                      <div>
                        <dt>{t("processing.details.language")}</dt>
                        <dd>{utterance.language}</dd>
                      </div>
                    ) : null}
                    {utterance.speaker ? (
                      <div>
                        <dt>{t("processing.details.speaker")}</dt>
                        <dd>{utterance.speaker}</dd>
                      </div>
                    ) : null}
                  </>
                ) : null}
                {reasoningEntry ? (
                  <>
                    <div>
                      <dt>{t("processing.details.engine")}</dt>
                      <dd>{reasoningEntry.engine}</dd>
                    </div>
                    <div>
                      <dt>{t("processing.details.model")}</dt>
                      <dd>{reasoningEntry.model}</dd>
                    </div>
                    {reasoningEntry.trigger ? (
                      <div>
                        <dt>{t("processing.details.trigger")}</dt>
                        <dd>{reasoningEntry.trigger}</dd>
                      </div>
                    ) : null}
                    <div>
                      <dt>{t("processing.details.pendingActions")}</dt>
                      <dd>{reasoningEntry.pendingActions}</dd>
                    </div>
                  </>
                ) : null}
                {action ? (
                  <>
                    <div>
                      <dt>{t("processing.details.actionType")}</dt>
                      <dd>{action.type}</dd>
                    </div>
                    <div>
                      <dt>{t("processing.details.actionStatus")}</dt>
                      <dd>{action.status}</dd>
                    </div>
                    {action.reasoning_id ? (
                      <div>
                        <dt>{t("processing.details.linkedReasoning")}</dt>
                        <dd>
                          <code>{action.reasoning_id}</code>
                        </dd>
                      </div>
                    ) : null}
                  </>
                ) : null}
                {selected.kind === "tts" ? (
                  <>
                    {selected.engine ? (
                      <div>
                        <dt>{t("processing.details.engine")}</dt>
                        <dd>{selected.engine}</dd>
                      </div>
                    ) : null}
                    {selected.model ? (
                      <div>
                        <dt>{t("processing.details.model")}</dt>
                        <dd>{selected.model}</dd>
                      </div>
                    ) : null}
                    {selected.voice ? (
                      <div>
                        <dt>{t("processing.details.voice")}</dt>
                        <dd>{selected.voice}</dd>
                      </div>
                    ) : null}
                    {selected.language ? (
                      <div>
                        <dt>{t("processing.details.language")}</dt>
                        <dd>{selected.language}</dd>
                      </div>
                    ) : null}
                    {selected.trigger ? (
                      <div>
                        <dt>{t("processing.details.trigger")}</dt>
                        <dd>{selected.trigger}</dd>
                      </div>
                    ) : null}
                    {selected.source ? (
                      <div>
                        <dt>{t("processing.details.source")}</dt>
                        <dd>{selected.source}</dd>
                      </div>
                    ) : null}
                    {selected.durationMs != null ? (
                      <div>
                        <dt>{t("processing.details.audioDuration")}</dt>
                        <dd>{formatDuration(selected.durationMs)}</dd>
                      </div>
                    ) : null}
                    {selected.chars != null ? (
                      <div>
                        <dt>{t("processing.details.chars")}</dt>
                        <dd>{selected.chars}</dd>
                      </div>
                    ) : null}
                    {selected.words != null ? (
                      <div>
                        <dt>{t("processing.details.words")}</dt>
                        <dd>{selected.words}</dd>
                      </div>
                    ) : null}
                    {selected.realtimeFactor != null ? (
                      <div>
                        <dt>{t("processing.details.realtimeFactor")}</dt>
                        <dd>{selected.realtimeFactor}×</dd>
                      </div>
                    ) : null}
                  </>
                ) : null}
                {selected.latencyMs != null ? (
                  <div>
                    <dt>{t("processing.details.duration")}</dt>
                    <dd>{formatDuration(selected.latencyMs)}</dd>
                  </div>
                ) : null}
                {selected.promptTokens != null ? (
                  <div>
                    <dt>{t("processing.details.promptTokens")}</dt>
                    <dd>{selected.promptTokens}</dd>
                  </div>
                ) : null}
                {selected.completionTokens != null ? (
                  <div>
                    <dt>{t("processing.details.completionTokens")}</dt>
                    <dd>{selected.completionTokens}</dd>
                  </div>
                ) : null}
                {selected.totalTokens != null ? (
                  <div>
                    <dt>{t("processing.details.totalTokens")}</dt>
                    <dd>{selected.totalTokens}</dd>
                  </div>
                ) : null}
                <div>
                  <dt>{t("processing.details.id")}</dt>
                  <dd>
                    <code>{selected.id}</code>
                  </dd>
                </div>
              </dl>
            </div>
          </aside>
        </>
      ) : null}
    </>
  );
}

export const ProcessingLog = memo(ProcessingLogBase);
