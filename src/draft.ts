/** Keeps the pasted checkout in this browser tab, so that Back doesn't lose it. */
const KEY = "oversold-draft";
export const YOURS_HASH = "#yours";

export function loadDraft(): string {
  try {
    return sessionStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

export function saveDraft(code: string) {
  try {
    sessionStorage.setItem(KEY, code);
  } catch {
    // Storage can be off. The box still works, it just isn't remembered.
  }
}
