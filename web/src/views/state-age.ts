/** How long ago a saved state was kept, in a few words, for the console's tray of states. */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const DATE = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" });

/**
 * When a state saved at `savedAt` was saved, seen at `now` (both in
 * milliseconds since 1970): "just now", "5 min ago", "3 h ago", "2 days
 * ago", then the date. A state saved before times were kept was "earlier".
 */
export function stateAge(savedAt: number | undefined, now: number): string {
  if (savedAt === undefined) {
    return "earlier";
  }
  const ago = Math.max(now - savedAt, 0);
  if (ago < MINUTE) {
    return "just now";
  }
  if (ago < HOUR) {
    return `${String(Math.floor(ago / MINUTE))} min ago`;
  }
  if (ago < DAY) {
    return `${String(Math.floor(ago / HOUR))} h ago`;
  }
  if (ago < 7 * DAY) {
    const days = Math.floor(ago / DAY);
    return days === 1 ? "yesterday" : `${String(days)} days ago`;
  }
  return DATE.format(savedAt);
}
