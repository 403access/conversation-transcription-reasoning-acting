import type { Language } from "./i18n";

const REPO_URL = "https://github.com/403access/conversation-transcription-reasoning-acting";
const DOCS_URL =
  (import.meta.env.VITE_DOCS_URL as string | undefined) ??
  "https://403access.github.io/conversation-transcription-reasoning-acting/docs/";

export const links = {
  docs: DOCS_URL,
  repo: REPO_URL,
  issues: `${REPO_URL}/issues`,
};

export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

export function formatBytes(bytes: number | null | undefined, lang: Language = "en"): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = Math.max(0, bytes);
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  const digits = value >= 100 || index <= 1 ? 0 : 1;
  const formatted = value.toLocaleString(lang === "de" ? "de-DE" : "en-GB", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return `${formatted} ${units[index]}`;
}

export function formatDateTime(iso: string, lang: Language = "en"): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(lang === "de" ? "de-DE" : "en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function relativeTime(iso: string, lang: Language = "en"): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const diff = Date.now() - date.getTime();
  const minutes = Math.floor(diff / 60_000);
  if (lang === "de") {
    if (minutes < 1) return "gerade eben";
    if (minutes < 60) return `vor ${minutes}m`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `vor ${hours}h`;
    return `vor ${Math.floor(hours / 24)}d`;
  }
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export function artifactTitle(kind: string, payload: Record<string, unknown>): string {
  const text = typeof payload.text === "string" ? payload.text : null;
  const title = typeof payload.title === "string" ? payload.title : null;
  return title ?? text ?? `${kind} artifact`;
}
