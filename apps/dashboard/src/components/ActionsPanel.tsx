import { artifactTitle, formatDateTime } from "../lib/format";
import type { ActionRecord, Artifact } from "../lib/protocol";
import { Icon } from "./Icon";

function actionSummary(action: ActionRecord): string {
  if (action.type === "note.add") return String(action.payload.text ?? "");
  if (action.type === "task.create") return String(action.payload.title ?? "");
  return JSON.stringify(action.payload);
}

export function ActionsPanel({
  actions,
  artifacts,
}: {
  actions: ActionRecord[];
  artifacts: Artifact[];
}) {
  return (
    <section className="panel actions-panel">
      <header className="panel-head">
        <div>
          <h2>Actions & artifacts</h2>
          <p>Executed locally in the session store</p>
        </div>
        <span className="badge badge-muted">{actions.length}</span>
      </header>
      <div className="panel-body actions-body">
        <h3 className="subhead">Actions</h3>
        {actions.length === 0 ? (
          <p className="muted small">No actions proposed yet.</p>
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
                    <span className={`pill pill-${action.status}`}>{action.status}</span>
                  </div>
                  <p>{actionSummary(action) || "—"}</p>
                </div>
              </li>
            ))}
          </ul>
        )}

        <h3 className="subhead">Artifacts</h3>
        {artifacts.length === 0 ? (
          <p className="muted small">Notes and tasks created by actions appear here.</p>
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
                    {artifact.kind} · {formatDateTime(artifact.created_at)}
                  </span>
                </div>
                {artifact.kind === "task" ? (
                  <span className="pill pill-todo">{String(artifact.payload.status ?? "todo")}</span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
