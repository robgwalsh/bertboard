/**
 * The page shown when the app cannot start, or stops: what failed, the
 * error, and a way to reload. Built with plain DOM calls and no imports, so
 * it works when the rest of the app's code could not be loaded. Its styles
 * are in `index.html` for the same reason.
 */

/** What went wrong, for the person using the app. */
export interface Failure {
  /** What failed, as a heading. */
  readonly title: string;
  /** What it means and what may help. */
  readonly explanation: string;
  /** What was thrown. */
  readonly error: unknown;
  /** More for the details, such as the components that were drawing. */
  readonly detail?: string | undefined;
}

function messageOf(error: unknown): string {
  if (error instanceof Error) {
    return error.message === "" ? error.name : error.message;
  }
  return String(error);
}

/** The error's stack and the failure's detail, if there are any. */
function detailsOf({ error, detail }: Failure): string {
  const stack = error instanceof Error ? error.stack : undefined;
  return [stack, detail]
    .filter((part) => part !== undefined)
    .map((part) => part.trim())
    .filter((part) => part !== "")
    .join("\n\n");
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag);
  made.className = className;
  if (text !== undefined) {
    made.textContent = text;
  }
  return made;
}

/**
 * Replaces everything in `root` with an account of `failure`, and logs the
 * error to the console, which has the full error.
 *
 * @param reload what the Reload button does: reloads the page in the app
 */
export function showFailure(root: Element, failure: Failure, reload: () => void): void {
  console.error(failure.title, failure.error);
  const panel = element("section", "boot-failure");
  panel.setAttribute("role", "alert");
  panel.setAttribute("aria-labelledby", "boot-failure-title");

  const title = element("h1", "boot-failure__title", failure.title);
  title.id = "boot-failure-title";
  panel.append(
    title,
    element("p", "boot-failure__explanation", failure.explanation),
    element("pre", "boot-failure__message", messageOf(failure.error)),
  );

  const details = detailsOf(failure);
  if (details !== "") {
    const more = element("details", "boot-failure__details");
    more.append(element("summary", "", "Details"), element("pre", "", details));
    panel.append(more);
  }

  const button = element("button", "boot-failure__reload", "Reload");
  button.type = "button";
  button.addEventListener("click", reload);
  panel.append(
    element(
      "p",
      "boot-failure__hint",
      "The browser's console (F12) has the full error, and any others before it.",
    ),
    button,
  );
  root.replaceChildren(panel);
}
