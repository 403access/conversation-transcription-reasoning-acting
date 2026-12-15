import { memo, useEffect, useRef, useState } from "react";
import { artifactTitle, formatDateTime } from "../lib/format";
import { useI18n, type TranslationKey } from "../lib/i18n";
import type { ActionRecord, Artifact } from "../lib/protocol";
import type { ReasoningEntry } from "../lib/useSession";
import { DetailTable, type DetailTableGroup } from "./DetailTable";
import { Icon } from "./Icon";
import { actionPayloadSummary, PayloadBlock, StructuredText } from "./PayloadView";

function actionSummary(action: ActionRecord): string {
  if (action.type === "note.add") return String(action.payload.text ?? "");
  if (action.type === "task.create") return String(action.payload.title ?? "");
  return actionPayloadSummary(action);
}

const STATUS_KEYS: Record<string, TranslationKey> = {
  executed: "action.status.executed",
  rejected: "action.status.rejected",
  proposed: "action.status.proposed",
  todo: "action.status.todo",
  doing: "action.status.doing",
  done: "action.status.done",
};

type SelectedDetail =
  | { kind: "action"; id: string }
  | { kind: "artifact"; id: string };

function ActionsPanelBase({
  actions,
  artifacts,
  reasoning = [],
}: {
  actions: ActionRecord[];
  artifacts: Artifact[];
  reasoning?: ReasoningEntry[];
}) {
  const { t, lang } = useI18n();
  const [selected, setSelected] = useState<SelectedDetail | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const statusLabel = (status: string) =>
    STATUS_KEYS[status] ? t(STATUS_KEYS[status]) : status;

  const selectedAction =
    selected?.kind === "action"
      ? actions.find((item) => item.id === selected.id) ?? null
      : null;
  const selectedArtifact =
    selected?.kind === "artifact"
      ? artifacts.find((item) => item.id === selected.id) ?? null
      : null;
  const linkedArtifacts = selectedAction
    ? artifacts.filter((item) => item.action_id === selectedAction.id)
    : [];
  const linkedAction = selectedArtifact?.action_id
    ? actions.find((item) => item.id === selectedArtifact.action_id) ?? null
    : null;
  const linkedReasoning =
    selectedAction?.reasoning_id
      ? reasoning.find((item) => item.id === selectedAction.reasoning_id) ?? null
      : null;
  const actionDetailGroups: DetailTableGroup[] = selectedAction
    ? [
        {
          label: t("actions.details.group.action"),
          rows: [
            {
              label: t("actions.details.type"),
              value: selectedAction.type,
            },
            {
              label: t("actions.details.created"),
              value: formatDateTime(selectedAction.created_at, lang),
            },
            ...(selectedAction.latency_ms != null
              ? [
                  {
                    label: t("actions.details.latency"),
                    value: `${selectedAction.latency_ms} ms`,
                  },
                ]
              : []),
          ],
        },
        {
          label: t("actions.details.group.links"),
          rows: [
            ...(selectedAction.reasoning_id
              ? [
                  {
                    label: t("actions.details.reasoningId"),
                    value: <code>{selectedAction.reasoning_id}</code>,
                  },
                ]
              : []),
            {
              label: t("actions.details.actionId"),
              value: <code>{selectedAction.id}</code>,
            },
          ],
        },
      ]
    : [];
  const artifactDetailGroups: DetailTableGroup[] = selectedArtifact
    ? [
        {
          label: t("actions.details.group.artifact"),
          rows: [
            {
              label: t("actions.details.kind"),
              value: selectedArtifact.kind,
            },
            {
              label: t("actions.details.created"),
              value: formatDateTime(selectedArtifact.created_at, lang),
            },
          ],
        },
        {
          label: t("actions.details.group.links"),
          rows: [
            ...(selectedArtifact.action_id
              ? [
                  {
                    label: t("actions.details.actionId"),
                    value: <code>{selectedArtifact.action_id}</code>,
                  },
                ]
              : []),
            {
              label: t("actions.details.artifactId"),
              value: <code>{selectedArtifact.id}</code>,
            },
          ],
        },
      ]
    : [];

  useEffect(() => {
    if (!selected) return;
    closeRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selected]);

  const openOnKey = (
    event: React.KeyboardEvent<HTMLLIElement>,
    next: SelectedDetail,
  ) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      setSelected(next);
    }
  };

  return (
    <>
      <section className="panel actions-panel">
        <header className="panel-head">
          <div>
            <h2>{t("actions.title")}</h2>
            <p>{t("actions.subtitle")}</p>
          </div>
          <span className="badge badge-muted">{actions.length}</span>
        </header>
        <div className="panel-body actions-body">
          <h3 className="subhead">{t("actions.heading")}</h3>
          {actions.length === 0 ? (
            <p className="muted small">{t("actions.empty")}</p>
          ) : (
            <ul className="action-list">
              {actions.map((action) => (
                <li
                  key={action.id}
                  role="button"
                  tabIndex={0}
                  aria-haspopup="dialog"
                  aria-label={t("actions.openDetails", {
                    label: action.type,
                  })}
                  className={`action-item action-${action.status}${
                    selected?.kind === "action" && selected.id === action.id
                      ? " is-selected"
                      : ""
                  }`}
                  data-testid="action-item"
                  onClick={() => setSelected({ kind: "action", id: action.id })}
                  onKeyDown={(event) =>
                    openOnKey(event, { kind: "action", id: action.id })
                  }
                >
                  <span className={`action-icon action-icon-${action.type.split(".")[0]}`}>
                    <Icon
                      name={action.type === "task.create" ? "task" : "note"}
                      size={15}
                    />
                  </span>
                  <div className="action-copy">
                    <div className="action-top">
                      <code>{action.type}</code>
                      <span className={`pill pill-${action.status}`}>
                        {statusLabel(action.status)}
                      </span>
                    </div>
                    <p>{actionSummary(action) || "—"}</p>
                    {action.latency_ms != null ? (
                      <span className="muted small action-timing">
                        {t("action.executedIn", { ms: action.latency_ms })}
                      </span>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}

          <h3 className="subhead">{t("artifacts.heading")}</h3>
          {artifacts.length === 0 ? (
            <p className="muted small">{t("artifacts.empty")}</p>
          ) : (
            <ul className="artifact-list">
              {artifacts.map((artifact) => (
                <li
                  key={artifact.id}
                  role="button"
                  tabIndex={0}
                  aria-haspopup="dialog"
                  aria-label={t("artifacts.openDetails", {
                    label: artifactTitle(artifact.kind, artifact.payload),
                  })}
                  className={`artifact-item${
                    selected?.kind === "artifact" &&
                    selected.id === artifact.id
                      ? " is-selected"
                      : ""
                  }`}
                  data-testid="artifact-item"
                  onClick={() =>
                    setSelected({ kind: "artifact", id: artifact.id })
                  }
                  onKeyDown={(event) =>
                    openOnKey(event, { kind: "artifact", id: artifact.id })
                  }
                >
                  <span className={`artifact-icon artifact-${artifact.kind}`}>
                    <Icon name={artifact.kind === "task" ? "task" : "note"} size={15} />
                  </span>
                  <div>
                    <p>{artifactTitle(artifact.kind, artifact.payload)}</p>
                    <span className="muted small">
                      {artifact.kind} · {formatDateTime(artifact.created_at, lang)}
                    </span>
                  </div>
                  {artifact.kind === "task" ? (
                    <span className="pill pill-todo">
                      {statusLabel(String(artifact.payload.status ?? "todo"))}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {selectedAction ? (
        <>
          <button
            type="button"
            className="session-details-backdrop"
            aria-hidden="true"
            tabIndex={-1}
            onClick={() => setSelected(null)}
          />
          <aside
            id="action-details-sidebar"
            className="session-details-sidebar"
            role="dialog"
            aria-modal="true"
            aria-labelledby="action-details-title"
            data-testid="action-detail-sidebar"
          >
            <header className="session-details-head">
              <div>
                <span className="eyebrow">{t("actions.details.actionEyebrow")}</span>
                <h2 id="action-details-title">{selectedAction.type}</h2>
              </div>
              <button
                ref={closeRef}
                type="button"
                className="icon-button"
                onClick={() => setSelected(null)}
                aria-label={t("actions.details.close")}
                title={t("actions.details.close")}
              >
                <Icon name="close" size={15} />
              </button>
            </header>
            <div className="session-details-body">
              <div className="session-details-row">
                <span className="session-details-label">
                  {t("actions.details.status")}
                </span>
                <span className={`pill pill-${selectedAction.status}`}>
                  {statusLabel(selectedAction.status)}
                </span>
              </div>
              <section className="processing-detail-section">
                <span className="eyebrow">{t("actions.details.payload")}</span>
                <PayloadBlock value={selectedAction.payload} />
              </section>
              {selectedAction.result !== null &&
              selectedAction.result !== undefined ? (
                <section className="processing-detail-section">
                  <span className="eyebrow">{t("actions.details.result")}</span>
                  <PayloadBlock value={selectedAction.result} />
                </section>
              ) : null}
              {linkedArtifacts.length ? (
                <section className="processing-detail-section">
                  <span className="eyebrow">{t("actions.details.artifacts")}</span>
                  <div className="action-detail-links">
                    {linkedArtifacts.map((artifact) => (
                      <button
                        key={artifact.id}
                        type="button"
                        className="action-detail-link"
                        onClick={() =>
                          setSelected({ kind: "artifact", id: artifact.id })
                        }
                      >
                        <Icon
                          name={artifact.kind === "task" ? "task" : "note"}
                          size={13}
                        />
                        <span>{artifactTitle(artifact.kind, artifact.payload)}</span>
                        <Icon name="chevron" size={12} />
                      </button>
                    ))}
                  </div>
                </section>
              ) : null}
              {linkedReasoning ? (
                <section className="processing-detail-section">
                  <span className="eyebrow">{t("actions.details.reasoning")}</span>
                  <div className="processing-detail-text">
                    <StructuredText text={linkedReasoning.text} />
                  </div>
                </section>
              ) : null}
              <DetailTable groups={actionDetailGroups} />
            </div>
          </aside>
        </>
      ) : null}

      {selectedArtifact ? (
        <>
          <button
            type="button"
            className="session-details-backdrop"
            aria-hidden="true"
            tabIndex={-1}
            onClick={() => setSelected(null)}
          />
          <aside
            id="action-details-sidebar"
            className="session-details-sidebar"
            role="dialog"
            aria-modal="true"
            aria-labelledby="action-details-title"
            data-testid="action-detail-sidebar"
          >
            <header className="session-details-head">
              <div>
                <span className="eyebrow">{t("actions.details.artifactEyebrow")}</span>
                <h2 id="action-details-title">
                  {artifactTitle(selectedArtifact.kind, selectedArtifact.payload)}
                </h2>
              </div>
              <button
                ref={closeRef}
                type="button"
                className="icon-button"
                onClick={() => setSelected(null)}
                aria-label={t("actions.details.close")}
                title={t("actions.details.close")}
              >
                <Icon name="close" size={15} />
              </button>
            </header>
            <div className="session-details-body">
              {selectedArtifact.kind === "task" ? (
                <div className="session-details-row">
                  <span className="session-details-label">
                    {t("actions.details.status")}
                  </span>
                  <span className="pill pill-todo">
                    {statusLabel(String(selectedArtifact.payload.status ?? "todo"))}
                  </span>
                </div>
              ) : null}
              <section className="processing-detail-section">
                <span className="eyebrow">{t("actions.details.payload")}</span>
                <PayloadBlock value={selectedArtifact.payload} />
              </section>
              {linkedAction ? (
                <section className="processing-detail-section">
                  <span className="eyebrow">{t("actions.details.action")}</span>
                  <div className="action-detail-links">
                    <button
                      type="button"
                      className="action-detail-link"
                      onClick={() =>
                        setSelected({ kind: "action", id: linkedAction.id })
                      }
                    >
                      <Icon
                        name={
                          linkedAction.type === "task.create" ? "task" : "note"
                        }
                        size={13}
                      />
                      <span>{linkedAction.type}</span>
                      <Icon name="chevron" size={12} />
                    </button>
                  </div>
                </section>
              ) : null}
              <DetailTable groups={artifactDetailGroups} />
            </div>
          </aside>
        </>
      ) : null}
    </>
  );
}

export const ActionsPanel = memo(ActionsPanelBase);
