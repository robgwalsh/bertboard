import { memo } from "react";
import { GameLibrary } from "./GameLibrary";
import { useRomPicker } from "./open-actions";
import { PageDialog } from "./PageDialog";

interface PlayDialogProps {
  /** Puts the dialog away: the cross, Escape, a press on the backdrop, or a game chosen, before it opens. */
  readonly onClose: () => void;
}

/**
 * What the bar's Play button opens: the game library, which is all of it,
 * opening a ROM being the first thing in its list. Memoised, as the page
 * draws again with every frame of a game running behind it.
 */
export const PlayDialog = memo(function PlayDialog({ onClose }: PlayDialogProps) {
  const rom = useRomPicker(onClose);

  return (
    <PageDialog label="Play" closeLabel="Close" size="page" onClose={onClose}>
      <div className="play">
        <GameLibrary onPlay={onClose} onOpenRom={rom.pick} />
        {rom.input}
      </div>
    </PageDialog>
  );
});
