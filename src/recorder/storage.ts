/** Storage for this tab. Reading or writing it throws when the visitor has blocked site data, or when it is full. */
export const storage = {
  get(key: string): string | null {
    try {
      return sessionStorage.getItem(key)
    } catch {
      return null
    }
  },

  /** Removes the entry when the value is null. */
  set(key: string, value: string | null): void {
    try {
      if (value === null) sessionStorage.removeItem(key)
      else sessionStorage.setItem(key, value)
    } catch {}
  },
}
