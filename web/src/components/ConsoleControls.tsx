import { Key } from "./panel";
import { FrameRate, TimeControls } from "./TimeControls";
import { VolumeControl } from "./VolumeControl";

interface ConsoleControlsProps {
  /** Whether the console is on the whole screen, where the full screen key leaves it. */
  readonly fullScreen: boolean;
  /** Puts the console on the whole screen or takes it off; undefined where the browser does not allow it. */
  readonly onFullScreen: (() => void) | undefined;
}

/**
 * The console's front panel, in its frame under the picture: the frame
 * rate at the left, the time controls in the middle, and the sound and
 * full screen at the right. It wraps when the frame is narrow.
 */
export function ConsoleControls({ fullScreen, onFullScreen }: ConsoleControlsProps) {
  return (
    <div className="console__controls">
      <FrameRate />
      <TimeControls />
      <div className="output-controls" role="group" aria-label="Sound and picture">
        <VolumeControl />
        <Key
          name={fullScreen ? "Exit full screen" : "Full screen"}
          text={fullScreen ? "Exit fullscreen" : "Full screen"}
          title={fullScreen ? "Back to the page (Esc)" : "Show the picture on the whole screen"}
          disabled={onFullScreen === undefined}
          onClick={onFullScreen}
        />
      </div>
    </div>
  );
}
