import type { RefObject } from "react";
import { CoolGames } from "./CoolGames";
import { Dropdown, MenuItem } from "./Dropdown";
import { GameLibrary } from "./GameLibrary";
import { useProjectPicker, useRomPicker } from "./open-actions";
import { useWorkbench } from "./workbench-context";

interface BarMenuProps {
  /** The part of the page the menu's panel must fit in. */
  readonly bounds: RefObject<HTMLElement | null>;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

interface PlayMenuProps extends BarMenuProps {
  /** Called when a game is played from the menu, before it opens: `made` for the games made here. */
  readonly onPlay: (made: boolean) => void;
}

/** The bar's Play button: open a ROM, play a game made here, or pick one from the library. */
export function PlayMenu({ bounds, open, onOpenChange, onPlay }: PlayMenuProps) {
  const rom = useRomPicker(() => {
    onPlay(false);
  });
  return (
    <Dropdown label="Play" tone="play" bounds={bounds} open={open} onOpenChange={onOpenChange}>
      {(close) => (
        <>
          <MenuItem
            title="Open ROM…"
            detail="A .nes file, with its .dbg and sources beside it to trace it line by line"
            onClick={() => {
              rom.pick();
              close();
            }}
          />
          <hr className="dropdown__separator" />
          <CoolGames
            onPlay={() => {
              onPlay(true);
              close();
            }}
          />
          <hr className="dropdown__separator" />
          <GameLibrary
            onOpening={() => {
              onPlay(false);
            }}
            onOpened={close}
          />
          {rom.input}
        </>
      )}
    </Dropdown>
  );
}

/** The bar's Build button: start a project, or open one. */
export function BuildMenu({ bounds, open, onOpenChange }: BarMenuProps) {
  const workbench = useWorkbench();
  const project = useProjectPicker();
  return (
    <Dropdown label="Build" tone="build" bounds={bounds} open={open} onOpenChange={onOpenChange}>
      {(close) => (
        <>
          <MenuItem
            title="New project"
            detail="An empty game: start-up, a game loop, the controller and a memory map"
            onClick={() => {
              void workbench.create("blank");
              close();
            }}
          />
          <MenuItem
            title="Open project…"
            detail="A folder of ca65 sources and an ld65 config"
            onClick={() => {
              project.pick();
              close();
            }}
          />
          <MenuItem
            title="Tutorial project"
            detail="A small example to learn from: a sprite the D-pad moves"
            onClick={() => {
              void workbench.create("tutorial");
              close();
            }}
          />
          {project.input}
        </>
      )}
    </Dropdown>
  );
}
