const EXPECTED_LANGUAGE_KEY = "ctra.expectedLanguage";
const SIDEBAR_COLLAPSED_KEY = "ctra.sidebarCollapsed";
const LAYOUT_PROFILES_KEY = "ctra.layoutProfiles";
const ACTIVE_LAYOUT_PROFILE_KEY = "ctra.activeLayoutProfile";

export type LiveLayout = "default" | "stacked";
export type LiveStyle = "default" | "flat";

export const LIVE_AREA_IDS = [
  "meter",
  "range",
  "conversation",
  "transcript",
  "reasoning",
  "actions",
  "processing",
] as const;

export type LiveArea = (typeof LIVE_AREA_IDS)[number];

export type PaneSizesByGroup = Record<string, Record<string, number>>;

export type LayoutProfile = {
  id: string;
  name: string;
  createdAt: string;
  layout: LiveLayout;
  style: LiveStyle;
  merged: boolean;
  areas: LiveArea[];
  paneSizes: PaneSizesByGroup;
};

/**
 * The language the pipeline should expect when transcribing. A stored value of
 * "auto" means auto-detection; when nothing is stored we fall back to the
 * interface language, which matches how new sessions were created before this
 * preference existed.
 */
export function getExpectedLanguage(fallback: string): string | null {
  try {
    const stored = window.localStorage.getItem(EXPECTED_LANGUAGE_KEY);
    if (stored === "auto") return null;
    if (stored) return stored;
  } catch {
    // localStorage can be unavailable (private mode, embedded webviews).
  }
  return fallback;
}

export function storeExpectedLanguage(language: string | null): void {
  try {
    window.localStorage.setItem(EXPECTED_LANGUAGE_KEY, language ?? "auto");
  } catch {
    // Preference persistence is best-effort; sessions still work without it.
  }
}

/** Whether the navigation sidebar is collapsed to an icon rail. */
export function getSidebarCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "true";
  } catch {
    return false;
  }
}

export function storeSidebarCollapsed(collapsed: boolean): void {
  try {
    window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, collapsed ? "true" : "false");
  } catch {
    // Preference persistence is best-effort; the sidebar still toggles for this visit.
  }
}

function normalizePaneSizes(value: unknown): PaneSizesByGroup {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const result: PaneSizesByGroup = {};
  for (const [group, sizes] of Object.entries(value)) {
    if (!sizes || typeof sizes !== "object" || Array.isArray(sizes)) continue;
    const clean: Record<string, number> = {};
    for (const [paneId, size] of Object.entries(sizes)) {
      if (
        typeof size === "number" &&
        Number.isFinite(size) &&
        size > 0
      ) {
        clean[paneId] = size;
      }
    }
    if (Object.keys(clean).length) result[group] = clean;
  }
  return result;
}

function normalizeProfile(value: unknown): LayoutProfile | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.id !== "string" || typeof record.name !== "string") {
    return null;
  }
  const layout: LiveLayout =
    record.layout === "stacked" ? "stacked" : "default";
  const style: LiveStyle = record.style === "flat" ? "flat" : "default";
  const rawAreas = record.areas;
  const areas = Array.isArray(rawAreas)
    ? LIVE_AREA_IDS.filter((id) => rawAreas.includes(id))
    : [...LIVE_AREA_IDS];
  return {
    id: record.id,
    name: record.name,
    createdAt:
      typeof record.createdAt === "string"
        ? record.createdAt
        : new Date().toISOString(),
    layout,
    style,
    merged: record.merged === true,
    areas: areas.length ? areas : [...LIVE_AREA_IDS],
    paneSizes: normalizePaneSizes(record.paneSizes),
  };
}

/** User-saved Live layout profiles. Nothing is auto-persisted without saving one. */
export function getLayoutProfiles(): LayoutProfile[] {
  try {
    const raw = window.localStorage.getItem(LAYOUT_PROFILES_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(normalizeProfile)
      .filter((profile): profile is LayoutProfile => profile !== null);
  } catch {
    return [];
  }
}

export function storeLayoutProfiles(profiles: LayoutProfile[]): void {
  try {
    window.localStorage.setItem(LAYOUT_PROFILES_KEY, JSON.stringify(profiles));
  } catch {
    // Profile persistence is best-effort; profiles still work for this visit.
  }
}

export function getActiveLayoutProfileId(): string | null {
  try {
    return window.localStorage.getItem(ACTIVE_LAYOUT_PROFILE_KEY);
  } catch {
    return null;
  }
}

export function storeActiveLayoutProfileId(id: string | null): void {
  try {
    if (id) {
      window.localStorage.setItem(ACTIVE_LAYOUT_PROFILE_KEY, id);
    } else {
      window.localStorage.removeItem(ACTIVE_LAYOUT_PROFILE_KEY);
    }
  } catch {
    // Profile persistence is best-effort; the selection still works for this visit.
  }
}
