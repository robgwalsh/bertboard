import { memo } from "react";
import { Choice } from "./Choice";
import { CoolGames } from "./CoolGames";
import { useProjectPicker } from "./open-actions";
import { PageDialog } from "./PageDialog";
import { useWorkbench, useWorkbenchState } from "./workbench-context";

interface BuildDialogProps {
  /** Puts the dialog away: the cross, Escape, a press on the backdrop, or a project chosen, before it opens. */
  readonly onClose: () => void;
  /** Called when a new project is chosen, before it opens, in place of `onClose`. */
  readonly onNewProject: () => void;
}

/**
 * What the bar's Build button opens: carry on with the project kept in this
 * browser, unless it is open already, start one, or open one, the games made
 * here included, as they come with their source. Memoised, as the page draws
 * again with every frame of a game running behind it.
 */
export const BuildDialog = memo(function BuildDialog({ onClose, onNewProject }: BuildDialogProps) {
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
            onNewProject();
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
        <CoolGames onChoose={onClose} />
        {picker.input}
      </div>
    </PageDialog>
  );
});
