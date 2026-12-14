const EXPECTED_LANGUAGE_KEY = "ctra.expectedLanguage";
const SIDEBAR_COLLAPSED_KEY = "ctra.sidebarCollapsed";
const LIVE_LAYOUT_KEY = "ctra.liveLayout";
const LIVE_AREAS_KEY = "ctra.liveAreas";
const LIVE_STYLE_KEY = "ctra.liveStyle";
const LIVE_MERGED_KEY = "ctra.liveMerged";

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

/** Layout of the Live tab content: default panels or one horizontal row. */
export function getLiveLayout(): LiveLayout {
  try {
    return window.localStorage.getItem(LIVE_LAYOUT_KEY) === "stacked"
      ? "stacked"
      : "default";
  } catch {
    return "default";
  }
}

export function storeLiveLayout(layout: LiveLayout): void {
  try {
    window.localStorage.setItem(LIVE_LAYOUT_KEY, layout);
  } catch {
    // Preference persistence is best-effort; the layout still switches for this visit.
  }
}

/** Areas shown in the Live tab. Unknown or missing ids fall back to all areas. */
export function getLiveAreas(): LiveArea[] {
  try {
    const raw = window.localStorage.getItem(LIVE_AREAS_KEY);
    if (!raw) return [...LIVE_AREA_IDS];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...LIVE_AREA_IDS];
    const valid = LIVE_AREA_IDS.filter((id) => parsed.includes(id));
    return valid.length ? valid : [...LIVE_AREA_IDS];
  } catch {
    return [...LIVE_AREA_IDS];
  }
}

export function storeLiveAreas(areas: LiveArea[]): void {
  try {
    window.localStorage.setItem(LIVE_AREAS_KEY, JSON.stringify(areas));
  } catch {
    // Preference persistence is best-effort; the selection still works for this visit.
  }
}

/** Visual style of the Live tab areas: rounded cards or joined rectangles. */
export function getLiveStyle(): LiveStyle {
  try {
    return window.localStorage.getItem(LIVE_STYLE_KEY) === "flat"
      ? "flat"
      : "default";
  } catch {
    return "default";
  }
}

export function storeLiveStyle(style: LiveStyle): void {
  try {
    window.localStorage.setItem(LIVE_STYLE_KEY, style);
  } catch {
    // Preference persistence is best-effort; the style still switches for this visit.
  }
}

/** Whether the meter, time range and conversation map share one merged panel. */
export function getLiveMerged(): boolean {
  try {
    return window.localStorage.getItem(LIVE_MERGED_KEY) === "true";
  } catch {
    return false;
  }
}

export function storeLiveMerged(merged: boolean): void {
  try {
    window.localStorage.setItem(LIVE_MERGED_KEY, merged ? "true" : "false");
  } catch {
    // Preference persistence is best-effort; the toggle still works for this visit.
  }
}
