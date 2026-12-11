import { openWebAudio } from "./audio/web-audio";
import { indexedDbSaveStore } from "./saves";
import type { Platform } from "./session";
import { localSettings } from "./settings";
import { indexedDbStateStore } from "./states";

/**
 * The real browser: display refreshes, gamepads, the sound card, IndexedDB
 * for saves and states, and `localStorage` for settings.
 */
export const browserPlatform: Platform = {
  requestFrame: (callback) => requestAnimationFrame(callback),
  cancelFrame: (handle) => {
    cancelAnimationFrame(handle);
  },
  gamepads: () => navigator.getGamepads(),
  watchGamepads: (onChange) => {
    window.addEventListener("gamepadconnected", onChange);
    window.addEventListener("gamepaddisconnected", onChange);
    return () => {
      window.removeEventListener("gamepadconnected", onChange);
      window.removeEventListener("gamepaddisconnected", onChange);
    };
  },
  openAudio: openWebAudio,
  saves: indexedDbSaveStore(indexedDB),
  states: indexedDbStateStore(indexedDB),
  settings: localSettings,
};
