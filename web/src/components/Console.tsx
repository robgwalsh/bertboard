import { useEffect, useRef, useState } from "react";
import { pictureWidthFor } from "../views/screen-size";
import { ConsoleControls } from "./ConsoleControls";
import { Screen } from "./Screen";
import { useSession, useSessionState } from "./session-context";
import { useStirred } from "./use-stirred";

/** A computed length in pixels, or 0 where there is none. */
function pixels(length: string): number {
  const value = Number.parseFloat(length);
  return Number.isNaN(value) ? 0 : value;
}

interface ConsoleProps {
  /** Whether a click on the picture picks a pixel (the Pixel Provenance tool is on). */
  readonly picking: boolean;
}

/**
 * The console: its picture in a frame standing on the page, as tall as the
 * pane lets it be and as wide as that height needs (the stylesheet bounds
 * it, and the frame then hugs the smaller picture), with its front panel
 * under the picture. The frame is where the video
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

  // The frame hugs the picture, so the picture's room is the pane's height
  // less the bench round the frame and the frame's own edge and front panel.
  useEffect(() => {
    const section = sectionRef.current;
    const box = frameRef.current;
    const screen = screenRef.current;
    if (section === null || box === null || screen === null) {
      return;
    }
    // Apply the width on the next frame, as setting it can change the layout
    // being observed.
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const style = getComputedStyle(section);
        const bench = pixels(style.paddingTop) + pixels(style.paddingBottom);
        const edges = box.offsetHeight - screen.clientHeight;
        const room = section.clientHeight - bench - edges;
        section.style.setProperty("--fit-width", `${String(pictureWidthFor(room))}px`);
      });
    });
    observer.observe(section);
    observer.observe(box);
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
