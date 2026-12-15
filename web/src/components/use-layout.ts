import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { localSettings } from "../settings";

/** Where the page remembers its layout, in `localStorage`. */
export const LAYOUT_KEYS = {
  /** What a ROM opens with beside the console: the code, the Hardware panel or neither. */
  romPanes: "nes.panes.rom",
  /** What a project opens with beside the console. */
  projectPanes: "nes.panes.project",
  /** Whether the tip pointing out the Code and Hardware switches was put away for good. */
  panesTip: "nes.panesTipDismissed",
  trace: "nes.showTrace",
  /** Whether the Hardware panel's board draws the controllers over it. */
  controllers: "nes.showControllers",
  /** Whether the Game Library puts the last played first, rather than going by name. */
  libraryRecentFirst: "nes.libraryRecentFirst",
  /** How much of the photograph Board Paint shows over the reading, as a percentage. */
  paintPhoto: "nes.paintPhoto",
} as const;

/** A switch, remembered across visits under `key`, and until first switched, `initial`: on unless said otherwise. */
export function useSwitch(key: string, initial = true): [boolean, () => void] {
  const [on, setOn] = useState(() => {
    const stored = localSettings.read(key);
    return stored === null ? initial : stored !== "off";
  });
  const toggle = useCallback(() => {
    localSettings.write(key, on ? "off" : "on");
    setOn(!on);
  }, [key, on]);
  return [on, toggle];
}

/** The narrowest window, in CSS pixels, with room beside the Hardware panel: as wide as the stylesheet puts panes side by side in. */
const WIDE = 1100;

function onResize(tell: () => void): () => void {
  window.addEventListener("resize", tell);
  return () => {
    window.removeEventListener("resize", tell);
  };
}

/** Whether the window is wide enough to keep a panel beside the Hardware panel. */
export function useWideWindow(): boolean {
  return useSyncExternalStore(onResize, () => window.innerWidth >= WIDE);
}

/** What is open: a ROM, or a project, which the workbench builds. */
export type Opened = "rom" | "project";

/** What is shown beside the console. */
export type PaneChoice = "code" | "hardware" | "none";

const PANES_KEYS: Readonly<Record<Opened, string>> = {
  rom: LAYOUT_KEYS.romPanes,
  project: LAYOUT_KEYS.projectPanes,
};

/** What each opens with until it is first switched: a ROM is for playing, a project for writing. */
const FIRST_PANES: Readonly<Record<Opened, PaneChoice>> = { rom: "none", project: "code" };

function storedPanes(opened: Opened): PaneChoice {
  const stored = localSettings.read(PANES_KEYS[opened]);
  return stored === "code" || stored === "hardware" || stored === "none"
    ? stored
    : FIRST_PANES[opened];
}

/** What the bar's switches show beside the console: the code or the Hardware panel, never both. */
export interface Panes {
  readonly code: boolean;
  readonly hardware: boolean;
  readonly toggleCode: () => void;
  readonly toggleHardware: () => void;
  /** Sets what `opened` shows: at once if it is what is open, else the next time one opens. */
  readonly choose: (opened: Opened, choice: PaneChoice) => void;
}

/**
 * The code and the Hardware panel, remembered across visits apart for ROMs
 * and for projects, so each opens as the last one was left. They take
 * turns: switching one on switches the other off, and both can be off.
 * With nothing open neither is shown, and the switches do nothing. The
 * result changes only when they do.
 */
export function usePanes(opened: Opened | undefined): Panes {
  const [choices, setChoices] = useState((): Readonly<Record<Opened, PaneChoice>> => ({
    rom: storedPanes("rom"),
    project: storedPanes("project"),
  }));
  const choose = useCallback((kind: Opened, choice: PaneChoice) => {
    localSettings.write(PANES_KEYS[kind], choice);
    setChoices((before) => ({ ...before, [kind]: choice }));
  }, []);
  return useMemo(() => {
    const shown = opened === undefined ? "none" : choices[opened];
    const toggle = (pane: "code" | "hardware") => () => {
      if (opened !== undefined) {
        choose(opened, shown === pane ? "none" : pane);
      }
    };
    return {
      code: shown === "code",
      hardware: shown === "hardware",
      toggleCode: toggle("code"),
      toggleHardware: toggle("hardware"),
      choose,
    };
  }, [opened, choices, choose]);
}

/** A notice that, once put away, stays away across visits: whether it is, and how to put it away. */
export function useDismissal(key: string): [boolean, () => void] {
  const [dismissed, setDismissed] = useState(() => localSettings.read(key) !== null);
  const dismiss = useCallback(() => {
    localSettings.write(key, "dismissed");
    setDismissed(true);
  }, [key]);
  return [dismissed, dismiss];
}
