import { memo, useCallback } from "react";
import { GameLibrary } from "./GameLibrary";
import { useRomPicker } from "./open-actions";
import { PageDialog } from "./PageDialog";

interface PlayDialogProps {
  readonly onClose: () => void;
  /** Called when a game is chosen, before it opens: `made` for the games made here. */
  readonly onPlay: (made: boolean) => void;
}

/**
 * What the bar's Play button opens: the game library, which is all of it,
 * opening a ROM being the first thing in its list. Memoised, as the page
 * draws again with every frame of a game running behind it.
 */
export const PlayDialog = memo(function PlayDialog({ onClose, onPlay }: PlayDialogProps) {
  const playRom = useCallback(() => {
    onPlay(false);
  }, [onPlay]);
  const rom = useRomPicker(playRom);

  return (
    <PageDialog label="Play" closeLabel="Close" size="page" onClose={onClose}>
      <div className="play">
        <GameLibrary onPlay={onPlay} onOpenRom={rom.pick} />
        {rom.input}
      </div>
    </PageDialog>
  );
});
