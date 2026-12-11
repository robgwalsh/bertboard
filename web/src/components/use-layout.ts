import { useState } from "react";
import { localSettings } from "../settings";

/** Where the page remembers its layout, in `localStorage`. */
export const LAYOUT_KEYS = {
  hardware: "nes.showHardware",
  code: "nes.showCode",
  trace: "nes.showTrace",
  /** The share of an opened part's width its drawing takes, beside its tables. */
  chipSplit: "nes.chipSplit",
} as const;

/** A switch, on unless turned off, remembered across visits under `key`. */
export function useSwitch(key: string): [boolean, () => void] {
  const [on, setOn] = useState(() => localSettings.read(key) !== "off");
  const toggle = () => {
    localSettings.write(key, on ? "off" : "on");
    setOn(!on);
  };
  return [on, toggle];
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
 * as on, the code wins.
 */
export function usePanes(): Panes {
  const [hardwareOn, toggleHardwareSwitch] = useSwitch(LAYOUT_KEYS.hardware);
  const [code, toggleCodeSwitch] = useSwitch(LAYOUT_KEYS.code);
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
}
