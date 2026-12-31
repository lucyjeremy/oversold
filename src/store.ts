/** Small things that only this browser needs. Without storage the games still work, but a reload forgets your place in one. */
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
