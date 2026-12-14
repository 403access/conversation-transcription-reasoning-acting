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

              <table className="processing-detail-table">
                <tbody>
                <tr>
                  <th scope="row">{t("processing.details.kind")}</th>
                  <td>{t(KIND_KEYS[selected.kind])}</td>
                </tr>
                <tr>
                  <th scope="row">{t("processing.details.time")}</th>
                  <td>{formatTimestamp(selected.at, lang)}</td>
                </tr>
                {utterance ? (
                  <>
                    <tr>
                      <th scope="row">{t("processing.details.start")}</th>
                      <td>{formatClock(utterance.start_ms)}</td>
                    </tr>
                    <tr>
                      <th scope="row">{t("processing.details.end")}</th>
                      <td>{formatClock(utterance.end_ms)}</td>
                    </tr>
                    <tr>
                      <th scope="row">{t("processing.details.audioDuration")}</th>
                      <td>
                        {((utterance.end_ms - utterance.start_ms) / 1000).toFixed(1)} s
                      </td>
                    </tr>
                    <tr>
                      <th scope="row">{t("processing.details.words")}</th>
                      <td>
                        {utterance.text.split(/\s+/).filter(Boolean).length}
                      </td>
                    </tr>
                    {utterance.language ? (
                      <tr>
                        <th scope="row">{t("processing.details.language")}</th>
                        <td>{utterance.language}</td>
                      </tr>
                    ) : null}
                    {utterance.speaker ? (
                      <tr>
                        <th scope="row">{t("processing.details.speaker")}</th>
                        <td>{utterance.speaker}</td>
                      </tr>
                    ) : null}
                  </>
                ) : null}
                {reasoningEntry ? (
                  <>
                    <tr>
                      <th scope="row">{t("processing.details.engine")}</th>
                      <td>{reasoningEntry.engine}</td>
                    </tr>
                    <tr>
                      <th scope="row">{t("processing.details.model")}</th>
                      <td>{reasoningEntry.model}</td>
                    </tr>
                    {reasoningEntry.trigger ? (
                      <tr>
                        <th scope="row">{t("processing.details.trigger")}</th>
                        <td>{reasoningEntry.trigger}</td>
                      </tr>
                    ) : null}
                    <tr>
                      <th scope="row">{t("processing.details.pendingActions")}</th>
                      <td>{reasoningEntry.pendingActions}</td>
                    </tr>
                  </>
                ) : null}
                {action ? (
                  <>
                    <tr>
                      <th scope="row">{t("processing.details.actionType")}</th>
                      <td>{action.type}</td>
                    </tr>
                    <tr>
                      <th scope="row">{t("processing.details.actionStatus")}</th>
                      <td>{action.status}</td>
                    </tr>
                    {action.reasoning_id ? (
                      <tr>
                        <th scope="row">{t("processing.details.linkedReasoning")}</th>
                        <td>
                          <code>{action.reasoning_id}</code>
                        </td>
                      </tr>
                    ) : null}
                  </>
                ) : null}
                {selected.kind === "tts" ? (
                  <>
                    {selected.engine ? (
                      <tr>
                        <th scope="row">{t("processing.details.engine")}</th>
                        <td>{selected.engine}</td>
                      </tr>
                    ) : null}
                    {selected.model ? (
                      <tr>
                        <th scope="row">{t("processing.details.model")}</th>
                        <td>{selected.model}</td>
                      </tr>
                    ) : null}
                    {selected.voice ? (
                      <tr>
                        <th scope="row">{t("processing.details.voice")}</th>
                        <td>{selected.voice}</td>
                      </tr>
                    ) : null}
                    {selected.language ? (
                      <tr>
                        <th scope="row">{t("processing.details.language")}</th>
                        <td>{selected.language}</td>
                      </tr>
                    ) : null}
                    {selected.trigger ? (
                      <tr>
                        <th scope="row">{t("processing.details.trigger")}</th>
                        <td>{selected.trigger}</td>
                      </tr>
                    ) : null}
                    {selected.source ? (
                      <tr>
                        <th scope="row">{t("processing.details.source")}</th>
                        <td>{selected.source}</td>
                      </tr>
                    ) : null}
                    {selected.durationMs != null ? (
                      <tr>
                        <th scope="row">{t("processing.details.audioDuration")}</th>
                        <td>{formatDuration(selected.durationMs)}</td>
                      </tr>
                    ) : null}
                    {selected.chars != null ? (
                      <tr>
                        <th scope="row">{t("processing.details.chars")}</th>
                        <td>{selected.chars}</td>
                      </tr>
                    ) : null}
                    {selected.words != null ? (
                      <tr>
                        <th scope="row">{t("processing.details.words")}</th>
                        <td>{selected.words}</td>
                      </tr>
                    ) : null}
                    {selected.realtimeFactor != null ? (
                      <tr>
                        <th scope="row">{t("processing.details.realtimeFactor")}</th>
                        <td>{selected.realtimeFactor}×</td>
                      </tr>
                    ) : null}
                  </>
                ) : null}
                {selected.latencyMs != null ? (
                  <tr>
                    <th scope="row">{t("processing.details.duration")}</th>
                    <td>{formatDuration(selected.latencyMs)}</td>
                  </tr>
                ) : null}
                {selected.promptTokens != null ? (
                  <tr>
                    <th scope="row">{t("processing.details.promptTokens")}</th>
                    <td>{selected.promptTokens}</td>
                  </tr>
                ) : null}
                {selected.completionTokens != null ? (
                  <tr>
                    <th scope="row">{t("processing.details.completionTokens")}</th>
                    <td>{selected.completionTokens}</td>
                  </tr>
                ) : null}
                {selected.totalTokens != null ? (
                  <tr>
                    <th scope="row">{t("processing.details.totalTokens")}</th>
                    <td>{selected.totalTokens}</td>
                  </tr>
                ) : null}
                <tr>
                  <th scope="row">{t("processing.details.id")}</th>
                  <td>
                    <code>{selected.id}</code>
                  </td>
                </tr>
              </tbody>
              </table>
            </div>
          </aside>
        </>
      ) : null}
    </>
  );
}

export const ProcessingLog = memo(ProcessingLogBase);
