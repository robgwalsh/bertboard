import { memo, useCallback } from "react";
import { CoolGames } from "./CoolGames";
import { GameLibrary } from "./GameLibrary";
import { useRomPicker } from "./open-actions";
import { PageDialog } from "./PageDialog";

interface PlayDialogProps {
  readonly onClose: () => void;
  /** Called when a game is chosen, before it opens: `made` for the games made here. */
  readonly onPlay: (made: boolean) => void;
}

/**
 * What the bar's Play button opens: open a ROM, play a game made here, or
 * pick one from the library, which has the most room. Memoised, as the page
 * draws again with every frame of a game running behind it.
 */
export const PlayDialog = memo(function PlayDialog({ onClose, onPlay }: PlayDialogProps) {
  const playMade = useCallback(() => {
    onPlay(true);
  }, [onPlay]);
  const playOwn = useCallback(() => {
    onPlay(false);
  }, [onPlay]);
  const rom = useRomPicker(playOwn);

  return (
    <PageDialog label="Play" closeLabel="Close" size="page" onClose={onClose}>
      <div className="play">
        <header className="play__header">
          <h2>Play</h2>
          <button type="button" className="play__open" onClick={rom.pick}>
            Open ROM…
          </button>
          <p>or drop a .nes file anywhere on the page</p>
        </header>
        <CoolGames action="Play" onChoose={playMade} />
        <GameLibrary onPlay={playOwn} />
        {rom.input}
      </div>
    </PageDialog>
  );
});
