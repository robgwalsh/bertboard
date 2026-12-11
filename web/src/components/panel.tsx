/**
 * The console's front panel, under its picture: its keys, each a cap with an
 * icon, and the icons printed on them.
 */
import type { Action } from "../input/actions";
import { controlsFor, keysFor, type Bindings } from "../input/bindings";
import { controlLabel } from "../input/gamepad";
import { keyLabel } from "../input/keyboard";

/** The icons printed on the keys: 24-unit stroke drawings, filled where solid. */
export const ICONS = {
  rewind: (
    <svg viewBox="0 0 24 24" fill="currentColor">
      <path d="M11 19 2 12l9-7v14z" />
      <path d="M22 19l-9-7 9-7v14z" />
    </svg>
  ),
  back: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M6 5v14" />
      <path d="M18 5 9 12l9 7z" fill="currentColor" />
    </svg>
  ),
  run: (
    <svg viewBox="0 0 24 24" fill="currentColor">
      <path d="M8 5v14l11-7z" />
    </svg>
  ),
  pause: (
    <svg viewBox="0 0 24 24" fill="currentColor">
      <rect x="6" y="5" width="4" height="14" rx="1" />
      <rect x="14" y="5" width="4" height="14" rx="1" />
    </svg>
  ),
  slower: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m11 6-6 6 6 6" />
      <path d="m19 6-6 6 6 6" />
    </svg>
  ),
  faster: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m5 6 6 6-6 6" />
      <path d="m13 6 6 6-6 6" />
    </svg>
  ),
  frame: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M18 5v14" />
      <path d="M6 5l9 7-9 7z" fill="currentColor" />
    </svg>
  ),
  instruction: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 3v10" />
      <path d="m8 9 4 4 4-4" />
      <circle cx="12" cy="19" r="2" />
    </svg>
  ),
  save: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M6 3h12v18l-6-4-6 4z" />
      <path d="M12 7v6M9 10h6" />
    </svg>
  ),
  load: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M6 3h12v18l-6-4-6 4z" />
      <path d="M15 11H9.5" />
      <path d="m11.5 8.5-2.5 2.5 2.5 2.5" />
    </svg>
  ),
  states: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m6 15 6-6 6 6" />
    </svg>
  ),
  sound: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M11 5 6 9H3v6h3l5 4z" fill="currentColor" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7" />
      <path d="M18.5 5.5a9 9 0 0 1 0 13" />
    </svg>
  ),
  muted: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M11 5 6 9H3v6h3l5 4z" fill="currentColor" />
      <path d="m16 9 6 6M22 9l-6 6" />
    </svg>
  ),
};

/** What a key does, then, in brackets, the keys and pad controls bound to it. */
export function hint(text: string, bindings: Bindings, action: Action): string {
  const bound = [
    ...new Set(keysFor(bindings, action).map(keyLabel)),
    ...controlsFor(bindings, action).map((control) => controlLabel(control, true)),
  ];
  return bound.length === 0 ? text : `${text} (${bound.join(" or ")})`;
}

/** What is printed on a key's cap: an icon, or a word for a key that must stand out. */
type Face = { readonly icon: keyof typeof ICONS } | { readonly text: string };

type KeyProps = Face & {
  /** What the key does: its accessible name. */
  readonly name: string;
  /** A longer explanation, shown on hover. */
  readonly title?: string;
  readonly disabled?: boolean;
  /** For a key that opens something (the saved states, the volume): whether it is open, and its id. */
  readonly expanded?: boolean;
  readonly controls?: string;
  /** The key's look: run is filled amber, reset red. */
  readonly tone?: "run" | "reset";
  readonly onClick?: (() => void) | undefined;
};

/** A key on the front panel: a cap with an icon or a word. */
export function Key(props: KeyProps) {
  const { name, title, disabled = false, expanded, controls, tone, onClick } = props;
  return (
    <button
      type="button"
      className={["key", "text" in props && "key--text", tone !== undefined && `key--${tone}`]
        .filter((part) => part !== false)
        .join(" ")}
      aria-label={name}
      aria-expanded={expanded}
      aria-controls={controls}
      title={title}
      disabled={disabled}
      onClick={onClick}
    >
      <span className="key__cap" aria-hidden="true">
        {"text" in props ? props.text : ICONS[props.icon]}
      </span>
    </button>
  );
}
