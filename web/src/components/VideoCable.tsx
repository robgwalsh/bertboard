import { useEffect, useRef } from "react";
import { VIEW_CHANGED } from "../views/pan-zoom";
import { cableRoute } from "../views/video-cable";

/**
 * The cable from the board's video jack to the console's picture, while the
 * Hardware panel is beside it. The board draws the plug and the cable as far
 * as its own edge (`data-video-out`); this carries it across the page to the
 * picture's frame (`data-video-in`). It goes first in its page, under the
 * panes, so the parts' tooltips stay on top of it.
 *
 * The board moves without saying so: the page is resized, the console's
 * width follows its height a frame later. So the cable is drawn again after
 * any resize, change of what is shown, scroll or zoom in its page, which is
 * cheap: it reads four rectangles. While the board is moving to or from an
 * opened part it has no plug, so there is no cable.
 */
export function VideoCable() {
  const svgRef = useRef<SVGSVGElement>(null);
  const pathRef = useRef<SVGPathElement>(null);

  useEffect(() => {
    const svg = svgRef.current;
    const path = pathRef.current;
    const page = svg?.parentElement;
    if (svg === null || path === null || page === null || page === undefined) {
      return;
    }
    let frame = 0;
    const resizes = new ResizeObserver(() => {
      redraw();
    });
    const draw = () => {
      const lead = page.querySelector("[data-video-out]");
      const picture = page.querySelector("[data-video-in]");
      // The board's place, which clips it when it is zoomed in.
      const place = lead?.closest("svg")?.parentElement;
      const route =
        lead === null || picture === null
          ? undefined
          : cableRoute(
              lead.getBoundingClientRect(),
              picture.getBoundingClientRect(),
              svg.getBoundingClientRect(),
              place?.getBoundingClientRect(),
            );
      path.setAttribute("d", route ?? "");
      // Both can be put back as other elements; observing one twice is harmless.
      for (const end of [lead?.closest("svg"), picture]) {
        if (end !== null && end !== undefined) {
          resizes.observe(end);
        }
      }
    };
    // At most one drawing a frame. A change while one waits joins it rather
    // than putting it off, or a page that changes every frame (as a running
    // game's does) would put it off for ever.
    function redraw() {
      if (frame === 0) {
        frame = requestAnimationFrame(() => {
          frame = 0;
          draw();
        });
      }
    }
    const changes = new MutationObserver(redraw);
    resizes.observe(page);
    changes.observe(page, { childList: true, subtree: true, attributeFilter: ["hidden"] });
    page.addEventListener("scroll", redraw, true);
    page.addEventListener(VIEW_CHANGED, redraw);
    redraw();
    return () => {
      cancelAnimationFrame(frame);
      resizes.disconnect();
      changes.disconnect();
      page.removeEventListener("scroll", redraw, true);
      page.removeEventListener(VIEW_CHANGED, redraw);
    };
  }, []);

  return (
    <svg ref={svgRef} className="video-cable video-cable--page" aria-hidden="true">
      <path ref={pathRef} className="video-cable__line" />
    </svg>
  );
}
