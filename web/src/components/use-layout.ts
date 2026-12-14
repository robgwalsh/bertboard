import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { localSettings } from "../settings";

/** Where the page remembers its layout, in `localStorage`. */
export const LAYOUT_KEYS = {
  hardware: "nes.showHardware",
  code: "nes.showCode",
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

/** What the bar's switches show beside the console: the code or the Hardware panel, never both. */
export interface Panes {
  readonly code: boolean;
  readonly hardware: boolean;
  readonly toggleCode: () => void;
  /** Switches the code on, if it is off, and so the Hardware panel off. */
  readonly showCode: () => void;
  readonly toggleHardware: () => void;
  /** Switches the Hardware panel on, if it is off, and so the code off. */
  readonly showHardware: () => void;
}

/**
 * The code and the Hardware panel, remembered across visits. They take
 * turns: switching one on switches the other off, and with both remembered
 * as on, the code wins. The result changes only when they do.
 */
export function usePanes(): Panes {
  const [hardwareOn, toggleHardwareSwitch] = useSwitch(LAYOUT_KEYS.hardware);
  const [code, toggleCodeSwitch] = useSwitch(LAYOUT_KEYS.code);
  return useMemo(() => {
    const hardware = hardwareOn && !code;
    const toggleCode = () => {
      if (!code && hardwareOn) {
        toggleHardwareSwitch();
      }
      toggleCodeSwitch();
    };
    const showCode = () => {
      if (!code) {
        toggleCode();
      }
    };
    const toggleHardware = () => {
      if (hardware) {
        toggleHardwareSwitch();
        return;
      }
      if (code) {
        toggleCodeSwitch();
      }
      if (!hardwareOn) {
        toggleHardwareSwitch();
      }
    };
    const showHardware = () => {
      if (!hardware) {
        toggleHardware();
      }
    };
    return { code, hardware, toggleCode, showCode, toggleHardware, showHardware };
  }, [hardwareOn, code, toggleHardwareSwitch, toggleCodeSwitch]);
}
