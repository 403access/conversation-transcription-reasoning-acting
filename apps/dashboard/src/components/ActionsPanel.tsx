import { memo } from "react";
import { artifactTitle, formatDateTime } from "../lib/format";
import { useI18n, type TranslationKey } from "../lib/i18n";
import type { ActionRecord, Artifact } from "../lib/protocol";
import { Icon } from "./Icon";
import { actionPayloadSummary } from "./PayloadView";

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

function ActionsPanelBase({
  actions,
  artifacts,
}: {
  actions: ActionRecord[];
  artifacts: Artifact[];
}) {
  const { t, lang } = useI18n();
  const statusLabel = (status: string) =>
    STATUS_KEYS[status] ? t(STATUS_KEYS[status]) : status;

  return (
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
                className={`action-item action-${action.status}`}
                data-testid="action-item"
              >
                <span className={`action-icon action-icon-${action.type.split(".")[0]}`}>
                  <Icon name={action.type === "task.create" ? "task" : "note"} size={15} />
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
              <li key={artifact.id} className="artifact-item" data-testid="artifact-item">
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
  );
}

export const ActionsPanel = memo(ActionsPanelBase);
