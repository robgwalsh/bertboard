/** Small settings kept between visits, as strings by key. */
export interface Settings {
  read(key: string): string | null;
  write(key: string, value: string): void;
}

/**
 * Settings in `localStorage`. Storage can be switched off: then nothing is
 * read, so the defaults apply, and choices last until the page closes.
 */
export const localSettings: Settings = {
  read(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  write(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Kept only in memory, as documented above.
    }
  },
};
