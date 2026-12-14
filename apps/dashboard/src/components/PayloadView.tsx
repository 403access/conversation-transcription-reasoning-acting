import { useState, type ReactNode } from "react";
import { useI18n } from "../lib/i18n";

type ActionLike = {
  type: string;
  payload?: unknown;
};

function highlightJson(code: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const token =
    /("(?:\\.|[^"\\])*")(\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|[{}[\],]/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = token.exec(code)) !== null) {
    if (match.index > last) {
      nodes.push(code.slice(last, match.index));
    }
    const [full, quoted, colonGroup] = match;
    if (quoted !== undefined) {
      if (colonGroup !== undefined) {
        nodes.push(
          <span className="json-key" key={key++}>
            {quoted}
          </span>,
        );
        const colonIndex = colonGroup.indexOf(":");
        const spaces = colonGroup.slice(0, colonIndex);
        if (spaces) nodes.push(spaces);
        nodes.push(
          <span className="json-punct" key={key++}>
            :
          </span>,
        );
      } else {
        nodes.push(
          <span className="json-string" key={key++}>
            {quoted}
          </span>,
        );
      }
    } else if (full === "true" || full === "false") {
      nodes.push(
        <span className="json-boolean" key={key++}>
          {full}
        </span>,
      );
    } else if (full === "null") {
      nodes.push(
        <span className="json-null" key={key++}>
          {full}
        </span>,
      );
    } else if (/^-?\d/.test(full)) {
      nodes.push(
        <span className="json-number" key={key++}>
          {full}
        </span>,
      );
    } else {
      nodes.push(
        <span className="json-punct" key={key++}>
          {full}
        </span>,
      );
    }
    last = token.lastIndex;
  }
  if (last < code.length) nodes.push(code.slice(last));
  return nodes;
}

function JsonCode({ code, className }: { code: string; className?: string }) {
  return (
    <pre className={`payload-json${className ? ` ${className}` : ""}`}>
      {highlightJson(code)}
    </pre>
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function isActionLikeList(value: unknown): value is ActionLike[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every(
      (item) => isRecord(item) && typeof item.type === "string",
    )
  );
}

function renderFieldValue(value: unknown): ReactNode {
  if (value === null || value === undefined) {
    return <span className="payload-empty">—</span>;
  }
  if (typeof value === "string") {
    return <span className="payload-text">{value}</span>;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return <span className="payload-scalar">{String(value)}</span>;
  }
  return <JsonCode code={JSON.stringify(value, null, 2)} />;
}

export function PayloadFields({ payload }: { payload: unknown }) {
  if (!isRecord(payload)) {
    return <PayloadValue value={payload} />;
  }
  const entries = Object.entries(payload);
  if (!entries.length) {
    return <span className="payload-empty">—</span>;
  }
  return (
    <dl className="payload-fields">
      {entries.map(([key, value]) => (
        <div className="payload-field" key={key}>
          <dt>
            <code>{key}</code>
          </dt>
          <dd>{renderFieldValue(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

export function PayloadValue({ value }: { value: unknown }) {
  if (isActionLikeList(value)) {
    const showPosition = value.length > 1;
    return (
      <div className="payload-action-list">
        {value.map((action, index) => (
          <div className="payload-action-card" key={index}>
            {showPosition ? (
              <span className="payload-action-position">#{index + 1}</span>
            ) : null}
            <div className="payload-action-head">
              <span className="payload-action-key">type</span>
              <code>{action.type}</code>
            </div>
            <PayloadFields payload={action.payload} />
          </div>
        ))}
      </div>
    );
  }
  if (isRecord(value)) {
    return <PayloadFields payload={value} />;
  }
  if (Array.isArray(value)) {
    return <JsonCode code={JSON.stringify(value, null, 2)} />;
  }
  if (value === null || value === undefined) {
    return <span className="payload-empty">—</span>;
  }
  return <span className="payload-text">{String(value)}</span>;
}

function payloadCode(value: unknown): string {
  if (value === undefined) return "undefined";
  try {
    return JSON.stringify(value, null, 2) ?? String(value);
  } catch {
    return String(value);
  }
}

export function PayloadBlock({
  value,
  className,
}: {
  value: unknown;
  className?: string;
}) {
  const { t } = useI18n();
  const [showCode, setShowCode] = useState(false);
  const toggleable =
    value !== null &&
    (typeof value === "object" || Array.isArray(value));

  return (
    <div
      className={`payload-block${className ? ` ${className}` : ""}`}
      data-testid="payload-block"
    >
      {toggleable ? (
        <div className="payload-block-bar">
          <button
            type="button"
            className={`payload-toggle${showCode ? " is-active" : ""}`}
            aria-pressed={showCode}
            onClick={() => setShowCode((current) => !current)}
            data-testid="payload-toggle"
            title={
              showCode ? t("payload.showFormatted") : t("payload.showCode")
            }
          >
            <span className="payload-toggle-icon" aria-hidden="true">
              {showCode ? "Aa" : "{ }"}
            </span>
            {showCode ? t("payload.showFormatted") : t("payload.showCode")}
          </button>
        </div>
      ) : null}
      {showCode ? (
        <JsonCode code={payloadCode(value)} className="is-raw" />
      ) : (
        <PayloadValue value={value} />
      )}
    </div>
  );
}

/** Compact, readable one-line summary for action chips and rows. */
export function actionPayloadSummary(action: {
  type: string;
  payload?: Record<string, unknown> | null;
}): string {
  const payload = action.payload;
  if (!payload) return "";
  for (const key of ["text", "title", "message", "query", "path"]) {
    const value = payload[key];
    if (typeof value === "string" && value.trim()) return value;
  }
  const parts = Object.entries(payload)
    .filter(([, value]) => value !== null && value !== undefined && value !== "")
    .map(([key, value]) => {
      if (typeof value === "string") return `${key}: ${value}`;
      if (typeof value === "number" || typeof value === "boolean") {
        return `${key}: ${String(value)}`;
      }
      return `${key}: ${JSON.stringify(value)}`;
    });
  return parts.join(" · ");
}

function tryParseJson(value: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(value) };
  } catch {
    return { ok: false };
  }
}

function structuredPayload(value: unknown): boolean {
  return (
    isActionLikeList(value) ||
    isRecord(value) ||
    (Array.isArray(value) && value.length > 0)
  );
}

/**
 * Renders model/reasoning output while formatting raw JSON action arrays,
 * payload objects and fenced JSON blocks as structured data instead of
 * compact JSON text.
 */
export function StructuredText({
  text,
  className,
}: {
  text: string;
  className?: string;
}) {
  const trimmed = text.trim();
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    const whole = tryParseJson(trimmed);
    if (whole.ok && structuredPayload(whole.value)) {
      return (
        <div className={`structured-content${className ? ` ${className}` : ""}`}>
          <PayloadBlock value={whole.value} />
        </div>
      );
    }
  }

  const fence = /```(?:actions|json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fence) {
    const parsed = tryParseJson(fence[1].trim());
    if (parsed.ok && structuredPayload(parsed.value)) {
      const prefix = trimmed.slice(0, fence.index).trim();
      const suffix = trimmed.slice(fence.index + fence[0].length).trim();
      return (
        <div className={`structured-content${className ? ` ${className}` : ""}`}>
          {prefix ? <p className="structured-prose">{prefix}</p> : null}
          <PayloadBlock value={parsed.value} />
          {suffix ? <p className="structured-prose">{suffix}</p> : null}
        </div>
      );
    }
  }

  const start = trimmed.search(/[\[{]/);
  if (start > 0) {
    const prefix = trimmed.slice(0, start).trim();
    const parsed = tryParseJson(trimmed.slice(start).trim());
    if (parsed.ok && structuredPayload(parsed.value)) {
      return (
        <div className={`structured-content${className ? ` ${className}` : ""}`}>
          {prefix ? <p className="structured-prose">{prefix}</p> : null}
          <PayloadBlock value={parsed.value} />
        </div>
      );
    }
  }

  return <span className={className}>{text}</span>;
}
