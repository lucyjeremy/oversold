/** Small things that only this browser needs. Storage can be off, and then a reload just starts over. */
export const tokenKey = (slug: string) => `seat-${slug}`;

export function recall(key: string): string | null {
  try {
    return sessionStorage.getItem(key) ?? localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** For this tab, or for good. */
export function keep(key: string, value: string, forGood = false) {
  try {
    (forGood ? localStorage : sessionStorage).setItem(key, value);
  } catch {
    // Nothing to do. The page works without it.
  }
}
