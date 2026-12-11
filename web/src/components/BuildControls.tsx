import { download } from "../download";
import { buildNotice } from "../views/editor-model";
import { useWorkbench, useWorkbenchState } from "./workbench-context";

/** Build and run the project, and download its ROM: the actions on the bar's Build strip. */
export function BuildActions() {
  const workbench = useWorkbench();
  const { result } = useWorkbenchState();
  const rom = result?.rom;

  return (
    <>
      <button
        type="button"
        className="strip__action"
        title="Assemble and link the project, and run it (Ctrl+Enter in the editor)"
        onClick={() => {
          void workbench.build();
        }}
      >
        <svg viewBox="0 0 10 10" aria-hidden="true">
          <path d="M2.5 1.5v7l6-3.5z" />
        </svg>
        Build &amp; run
      </button>
      <button
        type="button"
        className="strip__action"
        disabled={rom === undefined}
        onClick={() => {
          if (rom !== undefined && result !== undefined) {
            download(result.romName, rom);
          }
        }}
      >
        Download ROM
      </button>
    </>
  );
}

/** How the build went: said only while building, after a failure, or when the project cannot be kept. */
export function BuildStatus() {
  const { status, result, storageError } = useWorkbenchState();
  const message = [
    buildNotice(status, result),
    storageError === undefined ? undefined : `Not kept in this browser: ${storageError}`,
  ]
    .filter((part) => part !== undefined)
    .join(" ");

  return (
    <p
      className={`build-status build-status--${status ?? "idle"}`}
      role="status"
      aria-label="Build"
    >
      {message !== "" && <span className="led" aria-hidden="true" />}
      {message}
    </p>
  );
}
