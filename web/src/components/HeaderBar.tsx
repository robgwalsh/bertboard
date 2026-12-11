import { useCallback, useRef, type ReactNode, type RefObject } from "react";
import { BuildMenu, PlayMenu } from "./BarMenus";
import { BuildActions, BuildStatus } from "./BuildControls";
import { ConfirmDialog } from "./ConfirmDialog";
import { ControlsDialog } from "./ControlsDialog";
import { SaveControls } from "./SaveControls";
import { useSessionState } from "./session-context";
import { useWorkbenchState } from "./workbench-context";

/** The bar's two menus. */
export type Menu = "play" | "build";

interface HeaderBarProps {
  /**
   * Whether a program or project is open, so the console and its panes are
   * on the page; with nothing open, the page is the Hardware panel alone.
   */
  readonly working: boolean;
  /** The page below the bar, which the Play and Build menus open into. */
  readonly menuBounds: RefObject<HTMLElement | null>;
  /** The menu that is open, if one is. */
  readonly menu: Menu | undefined;
  readonly onMenu: (menu: Menu | undefined) => void;
  /** Called when a game is played from the Play menu, before it opens: `made` for the games made here. */
  readonly onPlay: (made: boolean) => void;
  /** Closes the ROM or the project, going back to the home page. */
  readonly onClose: () => void;
  readonly code: boolean;
  readonly onToggleCode: () => void;
  /** Whether the Hardware panel is shown beside the console. */
  readonly hardware: boolean;
  readonly onToggleHardware: () => void;
  /** Whether the Pixel Provenance tool is on: its window open, the screen picking pixels. */
  readonly pixelTool: boolean;
  readonly onTogglePixelTool: () => void;
}

/** A crosshair, for the Pixel Provenance tool. */
function Crosshair() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="toggle__icon">
      <circle cx="8" cy="8" r="5" />
      <path d="M8 1v4M8 11v4M1 8h4M11 8h4" />
    </svg>
  );
}

interface OpenedProps {
  readonly menu: Menu;
  /** The menu's big button. */
  readonly button: ReactNode;
  /** The name of the ROM or project. */
  readonly name: string;
  /** What can be done with it, between its name and the close button. */
  readonly actions?: ReactNode;
  readonly onClose: () => void;
}

/**
 * What is open, joined to the menu it belongs to: a ROM to Play, a project
 * to Build. Its name, its actions, and a button to close it, which asks
 * first, as closing stops the game and, for a project, loses its edits.
 */
function Opened({ menu, button, name, actions, onClose }: OpenedProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const what = menu === "play" ? "the ROM" : "the project";

  return (
    <>
      <div className={`strip strip--${menu}`}>
        {button}
        <span className="strip__name">{name}</span>
        {actions}
        <button
          type="button"
          className="strip__close"
          aria-label="Close"
          title={`Close ${what}`}
          onClick={() => {
            dialogRef.current?.showModal();
          }}
        >
          <svg viewBox="0 0 10 10" aria-hidden="true">
            <path d="M2 2l6 6M8 2l-6 6" />
          </svg>
        </button>
      </div>
      <ConfirmDialog
        dialogRef={dialogRef}
        title={`Close ${name}?`}
        text={
          menu === "play"
            ? "The game stops, and you go back to the home page."
            : "Edits made here are not written back to its files, so closing it loses them."
        }
        keep="Keep it open"
        confirm={`Close ${what}`}
        onConfirm={onClose}
      />
    </>
  );
}

/**
 * The controls along the top, floating over the page: the Play and Build
 * menus, the one that holds what is open joined to its name, its actions
 * and a close button; the battery save and the keys; and, once
 * something is open, one strip at the right of switches for the code and
 * the Hardware panel. They are as large as Play and Build, and take
 * turns. With nothing open the page is the Hardware panel, so there is
 * nothing to switch. Beside them, the Pixel Provenance tool, whose window
 * floats over the page whatever panes are shown.
 */
export function HeaderBar({
  working,
  menuBounds,
  menu,
  onMenu,
  onPlay,
  onClose,
  code,
  onToggleCode,
  hardware,
  onToggleHardware,
  pixelTool,
  onTogglePixelTool,
}: HeaderBarProps) {
  const { project } = useWorkbenchState();
  const { program } = useSessionState();
  // Stable, so an open menu does not measure itself again on every frame drawn.
  const switchPlay = useCallback(
    (open: boolean) => {
      onMenu(open ? "play" : undefined);
    },
    [onMenu],
  );
  const switchBuild = useCallback(
    (open: boolean) => {
      onMenu(open ? "build" : undefined);
    },
    [onMenu],
  );
  const play = (
    <PlayMenu
      bounds={menuBounds}
      open={menu === "play"}
      onOpenChange={switchPlay}
      onPlay={onPlay}
    />
  );
  const build = (
    <BuildMenu bounds={menuBounds} open={menu === "build"} onOpenChange={switchBuild} />
  );

  return (
    <header className="app-bar">
      <div className="app-bar__group">
        {project === undefined && program !== undefined ? (
          <Opened menu="play" button={play} name={program.romName} onClose={onClose} />
        ) : (
          play
        )}
        {project === undefined ? (
          build
        ) : (
          <Opened
            menu="build"
            button={build}
            name={project.name}
            actions={<BuildActions />}
            onClose={onClose}
          />
        )}
        {project !== undefined && <BuildStatus />}
        <SaveControls />
        <div className="strip">
          <ControlsDialog />
        </div>
      </div>
      {working && (
        <div className="app-bar__group">
          <div className="strip">
            <button
              type="button"
              className="toggle toggle--pixel"
              aria-pressed={pixelTool}
              title="Explain a pixel: pick one on the console's screen"
              onClick={onTogglePixelTool}
            >
              <Crosshair />
              Pixel Provenance
            </button>
          </div>
          <div className="strip app-bar__switches">
            <button
              type="button"
              className="toggle toggle--code"
              aria-pressed={code}
              onClick={onToggleCode}
            >
              Code
            </button>
            <button
              type="button"
              className="toggle toggle--hardware"
              aria-pressed={hardware}
              onClick={onToggleHardware}
            >
              Hardware
            </button>
          </div>
        </div>
      )}
    </header>
  );
}
