import { useId } from "react";
import { useProjectPicker } from "./open-actions";
import { PageDialog } from "./PageDialog";
import { useWorkbench, useWorkbenchState } from "./workbench-context";

interface ChoiceProps {
  readonly title: string;
  /** A line under the title saying what it does; the button's description, not its name. */
  readonly detail: string;
  /** Whether it is the one to notice first. */
  readonly primary?: boolean;
  readonly onClick: () => void;
}

/** One of the dialog's ways into a project. */
function Choice({ title, detail, primary = false, onClick }: ChoiceProps) {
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

interface BuildDialogProps {
  readonly onClose: () => void;
}

/**
 * What the bar's Build button opens: carry on with the project kept in this
 * browser, unless it is open already, start one, or open one.
 */
export function BuildDialog({ onClose }: BuildDialogProps) {
  const workbench = useWorkbench();
  const { project, saved } = useWorkbenchState();
  const picker = useProjectPicker(onClose);

  return (
    <PageDialog label="Build" closeLabel="Close" size="card" onClose={onClose}>
      <div className="build">
        <h2>Build</h2>
        {saved !== undefined && project === undefined && (
          <Choice
            primary
            title={`Continue ${saved}`}
            detail="The last project you had open, with your edits, as this browser kept it"
            onClick={() => {
              onClose();
              void workbench.resume();
            }}
          />
        )}
        <Choice
          title="New project"
          detail="An empty game: start-up, a game loop, the controller and a memory map"
          onClick={() => {
            onClose();
            void workbench.create("blank");
          }}
        />
        <Choice
          title="Open project…"
          detail="A folder of ca65 sources and an ld65 config"
          onClick={picker.pick}
        />
        <Choice
          title="Tutorial project"
          detail="A small example to learn from: a sprite the D-pad moves"
          onClick={() => {
            onClose();
            void workbench.create("tutorial");
          }}
        />
        {picker.input}
      </div>
    </PageDialog>
  );
}
