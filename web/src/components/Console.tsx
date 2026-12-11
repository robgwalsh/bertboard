import { useEffect, useRef, useState } from "react";
import { pictureWidthFor } from "../views/screen-size";
import { ConsoleControls } from "./ConsoleControls";
import { Screen } from "./Screen";
import { useSession, useSessionState } from "./session-context";
import { useStirred } from "./use-stirred";

interface ConsoleProps {
  /** Whether a click on the picture picks a pixel (the Pixel Provenance tool is on). */
  readonly picking: boolean;
}

/**
 * The console: its picture in a frame standing on the page, as tall as the
 * pane lets it be and as wide as that height needs (the stylesheet bounds
 * it), with its front panel under the picture. The frame is where the video
 * cable from the board plugs in. Full screen enlarges the whole frame: the
 * picture fills the screen and the front panel floats over its foot, shown
 * while the mouse is moving over it (`data-stirred`).
 */
export function Console({ picking }: ConsoleProps) {
  const session = useSession();
  const { snapshot, pixel, status } = useSessionState();
  const sectionRef = useRef<HTMLElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const screenRef = useRef<HTMLDivElement>(null);
  const { stirred, stir, settle } = useStirred();
  const [full, setFull] = useState(false);
  const toggleFullScreen = () => {
    if (full) {
      void document.exitFullscreen();
      return;
    }
    frameRef.current?.requestFullscreen().catch((error: unknown) => {
      session.reportError(
        `Full screen is not available: ${error instanceof Error ? error.message : String(error)}`,
      );
    });
  };

  // Whether the frame is on the whole screen, however it got there or left (Esc).
  useEffect(() => {
    const change = () => {
      setFull(
        document.fullscreenElement !== null && document.fullscreenElement === frameRef.current,
      );
    };
    document.addEventListener("fullscreenchange", change);
    return () => {
      document.removeEventListener("fullscreenchange", change);
    };
  }, []);

  useEffect(() => {
    const section = sectionRef.current;
    const screen = screenRef.current;
    if (section === null || screen === null) {
      return;
    }
    // Apply the width on the next frame, as setting it can change the layout
    // being observed.
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        section.style.setProperty(
          "--fit-width",
          `${String(pictureWidthFor(screen.clientHeight))}px`,
        );
      });
    });
    observer.observe(screen);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <section ref={sectionRef} className="console" aria-label="Console">
      <div
        ref={frameRef}
        className="console__frame"
        data-video-in=""
        data-stirred={stirred || undefined}
        onPointerMove={stir}
        onPointerLeave={settle}
      >
        <div ref={screenRef} className="console__screen">
          <Screen
            picture={snapshot?.picture}
            picked={pixel}
            onPick={
              picking
                ? ({ x, y }) => {
                    session.pickPixel(x, y);
                  }
                : undefined
            }
            arrowsPick={status === "paused"}
          />
        </div>
        <ConsoleControls
          fullScreen={full}
          onFullScreen={document.fullscreenEnabled ? toggleFullScreen : undefined}
        />
      </div>
    </section>
  );
}
