import { useRef, type ReactNode } from "react";
import { BarMenu } from "./BarMenu";
import { BuildStatus } from "./BuildControls";
import { ConfirmDialog } from "./ConfirmDialog";
import { ControlsDialog } from "./ControlsDialog";
import { DownloadMenu } from "./DownloadMenu";
import { SaveControls } from "./SaveControls";
import { useSessionState } from "./session-context";
import { useWorkbenchState } from "./workbench-context";

/** What the bar's two big buttons open: the Play dialog and the Build dialog. */
export type BarDialog = "play" | "build";

interface HeaderBarProps {
  /**
   * Whether a program or project is open, so the console and its panes are
   * on the page; with nothing open, the page is the Hardware panel alone.
   */
  readonly working: boolean;
  /** Opens the Play or the Build dialog. */
  readonly onOpen: (dialog: BarDialog) => void;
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
  readonly onOpenDictionary: () => void;
}

/** A spanner, for the Tools menu. */
function Spanner() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="bar-menu__icon">
      <path d="M10.5 2a3.5 3.5 0 0 0-3.3 4.6L2.5 11.3a1.4 1.4 0 0 0 2 2l4.7-4.7A3.5 3.5 0 0 0 13.8 5l-2 2-2-.8-.8-2 2-2.1A3.5 3.5 0 0 0 10.5 2z" />
    </svg>
  );
}

/** A crosshair, for the Pixel Provenance tool. */
function Crosshair() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="bar-menu__icon">
      <circle cx="8" cy="8" r="5" />
      <path d="M8 1v4M8 11v4M1 8h4M11 8h4" />
    </svg>
  );
}

/** An open book, for the Instruction Dictionary. */
function Book() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="bar-menu__icon">
      <path d="M8 4C6.5 2.8 4.2 2.6 1.8 3v9.6c2.4-.4 4.7-.2 6.2 1 1.5-1.2 3.8-1.4 6.2-1V3C11.8 2.6 9.5 2.8 8 4zM8 4v9.6" />
    </svg>
  );
}

interface LaunchProps {
  readonly dialog: BarDialog;
  readonly onOpen: (dialog: BarDialog) => void;
}

/** One of the bar's two big buttons, Play or Build, which opens its dialog. */
function Launch({ dialog, onOpen }: LaunchProps) {
  return (
    <button
      type="button"
      className={`launch launch--${dialog}`}
      aria-haspopup="dialog"
      onClick={() => {
        onOpen(dialog);
      }}
    >
      {dialog === "play" ? "Play" : "Build"}
    </button>
  );
}

interface OpenedProps {
  readonly dialog: BarDialog;
  /** The big button it is joined to. */
  readonly button: ReactNode;
  /** The name of the ROM or project. */
  readonly name: string;
  readonly onClose: () => void;
}

/**
 * What is open, joined to the button it belongs to: a ROM to Play, a project
 * to Build. Its name, and a button to close it, which asks first, as closing
 * stops the game.
 */
function Opened({ dialog, button, name, onClose }: OpenedProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const what = dialog === "play" ? "the ROM" : "the project";

  return (
    <>
      <div className={`strip strip--${dialog}`}>
        {button}
        <span className="strip__name">{name}</span>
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
          dialog === "play"
            ? "The game stops, and you go back to the home page."
            : "This browser keeps it, edits and all, to continue from Build until you open another. The files it came from are not changed."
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
 * buttons, the one that what is open belongs to joined to its name and a
 * close button; the battery save, the keys, and the Download and Tools
 * menus; and, once something is open, one strip at the right of switches for
 * the code and the Hardware panel. They are as large as Play and Build, and
 * take turns. With nothing open the page is the Hardware panel, so there is
 * nothing to switch.
 */
export function HeaderBar({
  working,
  onOpen,
  onClose,
  code,
  onToggleCode,
  hardware,
  onToggleHardware,
  pixelTool,
  onTogglePixelTool,
  onOpenDictionary,
}: HeaderBarProps) {
  const { project } = useWorkbenchState();
  const { program } = useSessionState();
  const play = <Launch dialog="play" onOpen={onOpen} />;
  const build = <Launch dialog="build" onOpen={onOpen} />;

  return (
    <header className="app-bar">
      <div className="app-bar__group app-bar__group--centre">
        {project === undefined && program !== undefined ? (
          <Opened dialog="play" button={play} name={program.romName} onClose={onClose} />
        ) : (
          play
        )}
        {project === undefined ? (
          build
        ) : (
          <Opened dialog="build" button={build} name={project.name} onClose={onClose} />
        )}
        {project !== undefined && <BuildStatus />}
        <SaveControls />
        <div className="strip">
          <ControlsDialog />
        </div>
        <DownloadMenu key={program?.id} />
        <ToolsMenu
          working={working}
          pixelTool={pixelTool}
          onTogglePixelTool={onTogglePixelTool}
          onOpenDictionary={onOpenDictionary}
        />
      </div>
      {working && (
        <div className="app-bar__group app-bar__group--end">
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

type ToolsMenuProps = Pick<
  HeaderBarProps,
  "working" | "pixelTool" | "onTogglePixelTool" | "onOpenDictionary"
>;

/** The square Tools button, and the dropdown of tools it opens. */
function ToolsMenu({ working, pixelTool, onTogglePixelTool, onOpenDictionary }: ToolsMenuProps) {
  return (
    <BarMenu
      label="Tools"
      icon={<Spanner />}
      active={pixelTool}
      items={[
        {
          label: "Pixel Provenance",
          title: "Explain a pixel: pick one on the console's screen",
          icon: <Crosshair />,
          checked: pixelTool,
          disabled: !working,
          onSelect: onTogglePixelTool,
        },
        {
          label: "Instruction Dictionary",
          title: "What lda, sta and every other instruction does, in plain words",
          icon: <Book />,
          onSelect: onOpenDictionary,
        },
      ]}
    />
  );
}
