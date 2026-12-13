import { useId } from "react";

interface ChoiceProps {
  readonly title: string;
  /** A line under the title saying what it does; the button's description, not its name. */
  readonly detail: string;
  /** Whether it is the one to notice first. */
  readonly primary?: boolean;
  readonly onClick: () => void;
}

/** One of the things a dialog offers, in the dialog's tone. */
export function Choice({ title, detail, primary = false, onClick }: ChoiceProps) {
  const titleId = useId();
  const detailId = useId();
  return (
    <button
      type="button"
      className={primary ? "choice choice--primary" : "choice"}
      aria-labelledby={titleId}
      aria-describedby={detailId}
      onClick={onClick}
    >
      <span id={titleId} className="choice__title">
        {title}
      </span>
      <span id={detailId} className="choice__detail">
        {detail}
      </span>
    </button>
  );
}
