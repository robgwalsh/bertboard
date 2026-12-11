import { buttonBits, type Action } from "./actions";

/** Keys printed with a symbol rather than their code's name. */
const SYMBOLS: ReadonlyMap<string, string> = new Map([
  ["ArrowUp", "↑"],
  ["ArrowDown", "↓"],
  ["ArrowLeft", "←"],
  ["ArrowRight", "→"],
  ["Minus", "-"],
  ["Equal", "="],
  ["BracketLeft", "["],
  ["BracketRight", "]"],
  ["Backslash", "\\"],
  ["Semicolon", ";"],
  ["Quote", "'"],
  ["Comma", ","],
  ["Period", "."],
  ["Slash", "/"],
  ["Backquote", "`"],
]);

/** A key's name as printed on it, from its `KeyboardEvent.code`; both Shifts are "Shift". */
export function keyLabel(code: string): string {
  return (
    SYMBOLS.get(code) ??
    code
      .replace(/^(Key|Digit)/, "")
      .replace(/^Numpad(?=.)/, "Num ")
      .replace(/(?<=^(Shift|Control|Alt|Meta))(Left|Right)$/, "")
  );
}

/** The keys held down, and what they do through the keyboard's bindings. */
export class Keyboard {
  readonly #held = new Set<string>();
  #keys: ReadonlyMap<string, Action>;

  constructor(keys: ReadonlyMap<string, Action>) {
    this.#keys = keys;
  }

  /** Plays the keys through new bindings, including any held now. */
  rebind(keys: ReadonlyMap<string, Action>): void {
    this.#keys = keys;
  }

  /** Records a key going down. Returns what it does, if it is bound. */
  press(code: string): Action | undefined {
    const action = this.#keys.get(code);
    if (action !== undefined) {
      this.#held.add(code);
    }
    return action;
  }

  /** Records a key coming up. Returns what it did, if it was held. */
  release(code: string): Action | undefined {
    return this.#held.delete(code) ? this.#keys.get(code) : undefined;
  }

  /** Lets go of every key, as when the page loses focus. */
  releaseAll(): void {
    this.#held.clear();
  }

  /** Whether any key held now does `action`. */
  holds(action: Action): boolean {
    return this.#actions().includes(action);
  }

  /** The console buttons the held keys press, as a bitmask. */
  buttons(): number {
    return buttonBits(this.#actions());
  }

  #actions(): Action[] {
    return [...this.#held].flatMap((code) => this.#keys.get(code) ?? []);
  }
}
