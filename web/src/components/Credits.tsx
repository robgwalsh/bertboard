import notices from "../../cc65/NOTICES.txt?url";

/** CREDITS.md: everyone whose work this project builds on. */
const CREDITS_URL = "https://github.com/robgwalsh/bertboard/blob/main/CREDITS.md";

/** The conformance scoreboard: every test ROM run on the core, and how it did. */
const SCOREBOARD_URL = "https://github.com/robgwalsh/bertboard/blob/main/docs/conformance.md";

interface LinkProps {
  /** The link's class. */
  readonly className?: string;
}

/** A link that opens CREDITS.md in a new tab. */
export function Credits({ className }: LinkProps) {
  return (
    <a className={className} href={CREDITS_URL} target="_blank" rel="noreferrer">
      Credits
    </a>
  );
}

/** A link that opens the conformance scoreboard in a new tab. */
export function Scoreboard({ className }: LinkProps) {
  return (
    <a className={className} href={SCOREBOARD_URL} target="_blank" rel="noreferrer">
      Conformance Scoreboard
    </a>
  );
}

/**
 * A link that opens, in a new tab, the licence notices of the in-browser
 * assembler (cc65, and the C library compiled into it), which the app
 * serves beside it.
 */
export function Notices({ className }: LinkProps) {
  return (
    <a className={className} href={notices} target="_blank" rel="noreferrer">
      Licence notices
    </a>
  );
}
