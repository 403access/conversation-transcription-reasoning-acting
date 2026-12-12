const EXPECTED_LANGUAGE_KEY = "ctra.expectedLanguage";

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
