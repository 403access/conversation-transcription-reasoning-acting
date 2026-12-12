import { useI18n } from "../lib/i18n";
import type { EngineInfo } from "../lib/protocol";

export function EngineBadge({
  label,
  engine,
}: {
  label: string;
  engine: EngineInfo | null | undefined;
}) {
  const { t } = useI18n();
  const mock = !engine || engine.mock;
  return (
    <span className={`badge ${mock ? "badge-muted" : "badge-accent"}`} title={engine?.model}>
      <span className="badge-dot" />
      {label}
      <strong>{engine ? engine.engine : "…"}</strong>
      {mock ? <em>{t("common.mock")}</em> : null}
    </span>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const { t } = useI18n();
  const tone =
    status === "listening" ? "badge-live" : status === "idle" ? "badge-muted" : "badge-accent";
  const label =
    status === "listening" ? t("common.listening") : status === "idle" ? t("common.idle") : status;
  return <span className={`badge ${tone}`}>{label}</span>;
}

export function ConnectionDot({ connection }: { connection: string }) {
  const { t } = useI18n();
  const label =
    connection === "open"
      ? t("common.connected")
      : connection === "connecting"
        ? t("common.connecting")
        : t("common.offline");
  return (
    <span className={`connection connection-${connection}`}>
      <span className="connection-dot" />
      {label}
    </span>
  );
}
