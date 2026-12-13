import { type ReactNode, useCallback, useId, useRef, useState } from "react";
import { useOutsidePress } from "./use-outside-press";

/** One thing a {@link BarMenu} offers. */
export interface BarMenuItem {
  readonly label: string;
  readonly title: string;
  readonly icon?: ReactNode;
  /** Whether it is on, for something switched on and off; left out for an action. */
  readonly checked?: boolean;
  readonly disabled?: boolean;
  readonly onSelect: () => void;
}

interface BarMenuProps {
  /** The menu's name, which its button, an icon, is known by. */
  readonly label: string;
  readonly icon: ReactNode;
  /** Whether something the menu switches is on, which lights its button. */
  readonly active?: boolean;
  /** What it offers; with nothing to offer, its button is disabled. */
  readonly items: readonly BarMenuItem[];
}

/**
 * A square icon button in the bar, and the dropdown it opens. Choosing
 * something closes it, as do Escape and a press anywhere else.
 */
export function BarMenu({ label, icon, active = false, items }: BarMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const close = useCallback(() => {
    setOpen(false);
  }, []);
  useOutsidePress(open, rootRef, close);

  return (
    <div
      ref={rootRef}
      className="bar-menu"
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.stopPropagation();
          close();
        }
      }}
    >
      <div className="strip strip--menu">
        <button
          type="button"
          className="bar-menu__button"
          aria-label={label}
          title={label}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          data-active={active}
          disabled={items.length === 0}
          onClick={() => {
            setOpen(!open);
          }}
        >
          {icon}
        </button>
      </div>
      {open && (
        <div id={menuId} role="menu" aria-label={label} className="bar-menu__list">
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role={item.checked === undefined ? "menuitem" : "menuitemcheckbox"}
              aria-checked={item.checked}
              disabled={item.disabled}
              title={item.title}
              onClick={() => {
                item.onSelect();
                close();
              }}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
