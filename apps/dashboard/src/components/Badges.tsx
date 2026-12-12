import type { EngineInfo } from "../lib/protocol";

export function EngineBadge({
  label,
  engine,
}: {
  label: string;
  engine: EngineInfo | null | undefined;
}) {
  const mock = !engine || engine.mock;
  return (
    <span className={`badge ${mock ? "badge-muted" : "badge-accent"}`} title={engine?.model}>
      <span className="badge-dot" />
      {label}
      <strong>{engine ? engine.engine : "…"}</strong>
      {mock ? <em>mock</em> : null}
    </span>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const tone =
    status === "listening" ? "badge-live" : status === "idle" ? "badge-muted" : "badge-accent";
  return <span className={`badge ${tone}`}>{status}</span>;
}

export function ConnectionDot({ connection }: { connection: string }) {
  return (
    <span className={`connection connection-${connection}`}>
      <span className="connection-dot" />
      {connection === "open" ? "connected" : connection === "connecting" ? "connecting" : "offline"}
    </span>
  );
}
