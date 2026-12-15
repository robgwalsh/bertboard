import { useId, useRef, type ReactNode, type Ref } from "react";
import { BarMenu, type BarMenuItem } from "./BarMenu";
import { BuildStatus } from "./BuildControls";
import { ConfirmDialog } from "./ConfirmDialog";
import { ControlsDialog } from "./ControlsDialog";
import { DownloadMenu } from "./DownloadMenu";
import { useSessionState } from "./session-context";
import { useWorkbenchState } from "./workbench-context";

/** What the bar's big buttons open: the Play, the Build and the Learn dialog. */
export type BarDialog = "play" | "build" | "learn";

const LAUNCH_NAMES: Readonly<Record<BarDialog, string>> = {
  play: "Play",
  build: "Build",
  learn: "Learn",
};

interface HeaderBarProps {
  /**
   * Whether a program or project is open, so the console and its panes are
   * on the page; with nothing open, the page is the Hardware panel alone.
   */
  readonly working: boolean;
  /** Opens the dialog of one of the big buttons. */
  readonly onOpen: (dialog: BarDialog) => void;
  /** Closes the ROM or the project, going back to the home page. */
  readonly onClose: () => void;
  readonly code: boolean;
  readonly onToggleCode: () => void;
  /** Whether the Hardware panel is shown beside the console. */
  readonly hardware: boolean;
  readonly onToggleHardware: () => void;
  /** Whether to point out the Code and Hardware switches, as nobody has put the tip away. */
  readonly tip: boolean;
  /** Puts the tip away for good. */
  readonly onDismissTip: () => void;
  /** Whether the Pixel Provenance tool is on: its window open, the screen picking pixels. */
  readonly pixelTool: boolean;
  readonly onTogglePixelTool: () => void;
  /** Opens Board Paint, the editor for a traced board's reading. */
  readonly onOpenPaint: () => void;
  /** The bar's left end, where the Hardware panel puts its breadcrumb while a part is open. */
  readonly crumbs: Ref<HTMLDivElement>;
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

/** A brush, for Board Paint. */
function Brush() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="bar-menu__icon">
      <path d="M13.5 2.5 7 9l-1.5-.2L5.3 10.5 12 4z" />
      <path d="M5.3 10.5c-1.6 0-2 1.2-2 2 0 .7-.5 1-1 1.2 1.6.6 4.3-.2 4.3-2z" />
    </svg>
  );
}

interface LaunchProps {
  readonly dialog: BarDialog;
  readonly onOpen: (dialog: BarDialog) => void;
}

/** One of the bar's big buttons, Play, Build or Learn, which opens its dialog. */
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
      {LAUNCH_NAMES[dialog]}
    </button>
  );
}

interface OpenedProps {
  readonly dialog: "play" | "build";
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
 * close button; the Learn button; the keys, the Download menu once a game is
 * loaded, and the Tools menu; at the left, above the Hardware panel, its
 * breadcrumb while a part is open; and, once something is open, one strip at the
 * right of switches for the code and the Hardware panel. They are as large as
 * Play and Build, and take turns. With nothing open the page is the Hardware
 * panel, so there is nothing to switch.
 */
export function HeaderBar({
  working,
  onOpen,
  onClose,
  code,
  onToggleCode,
  hardware,
  onToggleHardware,
  tip,
  onDismissTip,
  pixelTool,
  onTogglePixelTool,
  onOpenPaint,
  crumbs,
}: HeaderBarProps) {
  const tipId = useId();
  const { project } = useWorkbenchState();
  const { program } = useSessionState();
  const play = <Launch dialog="play" onOpen={onOpen} />;
  const build = <Launch dialog="build" onOpen={onOpen} />;

  return (
    <header className="app-bar">
      <div ref={crumbs} className="app-bar__group app-bar__group--start" />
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
        <Launch dialog="learn" onOpen={onOpen} />
        {project !== undefined && <BuildStatus />}
        <div className="strip">
          <ControlsDialog />
        </div>
        {program !== undefined && <DownloadMenu key={program.id} program={program} />}
        <ToolsMenu
          game={program !== undefined}
          pixelTool={pixelTool}
          onTogglePixelTool={onTogglePixelTool}
          onOpenPaint={onOpenPaint}
        />
      </div>
      {working && (
        <div className="app-bar__group app-bar__group--end">
          <div className="strip app-bar__switches">
            <button
              type="button"
              className="toggle toggle--code"
              aria-describedby={tip ? tipId : undefined}
              aria-pressed={code}
              onClick={onToggleCode}
            >
              Code
            </button>
            <button
              type="button"
              className="toggle toggle--hardware"
              aria-describedby={tip ? tipId : undefined}
              aria-pressed={hardware}
              onClick={onToggleHardware}
            >
              Hardware
            </button>
          </div>
          {tip && <PanesTip id={tipId} onDismiss={onDismissTip} />}
        </div>
      )}
    </header>
  );
}

interface PanesTipProps {
  readonly id: string;
  readonly onDismiss: () => void;
}

/**
 * A callout under the Code and Hardware switches, its arrow pointing up at
 * them, saying what they are for, with a button that puts it away for good.
 */
function PanesTip({ id, onDismiss }: PanesTipProps) {
  return (
    <div className="panes-tip" role="note" aria-label="Tip">
      <p id={id}>
        You can show the <strong className="panes-tip__code">code</strong> or the{" "}
        <strong className="panes-tip__hardware">hardware</strong> while you play.
      </p>
      <button type="button" className="panes-tip__dismiss" onClick={onDismiss}>
        Got it
      </button>
    </div>
  );
}

interface ToolsMenuProps extends Pick<
  HeaderBarProps,
  "pixelTool" | "onTogglePixelTool" | "onOpenPaint"
> {
  /** Whether a game is loaded, for the tools that work on one. */
  readonly game: boolean;
}

/** The square Tools button, and the dropdown of tools it opens: those for the running game only while there is one. */
function ToolsMenu({ game, pixelTool, onTogglePixelTool, onOpenPaint }: ToolsMenuProps) {
  const pixel: BarMenuItem = {
    label: "Pixel Provenance",
    title: "Explain a pixel: pick one on the console's screen",
    icon: <Crosshair />,
    checked: pixelTool,
    onSelect: onTogglePixelTool,
  };
  const paint: BarMenuItem = {
    label: "Board Paint",
    title: "Paint corrections on a traced board's reading",
    icon: <Brush />,
    onSelect: onOpenPaint,
  };
  return (
    <BarMenu
      label="Tools"
      icon={<Spanner />}
      active={pixelTool}
      items={game ? [pixel, paint] : [paint]}
    />
  );
}
