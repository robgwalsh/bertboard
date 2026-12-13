import { type ReactNode, useEffect, useRef, useState } from "react";

interface CarouselProps {
  readonly title: string;
  /** The cards, each an `<li>`. */
  readonly children: ReactNode;
}

/** How much of the strip's width an arrow moves it by, so a card cut off at its edge comes into view whole. */
const STEP = 0.8;

/**
 * A titled strip of cards side by side, scrolling sideways and coming to
 * rest at a card. Beside the title, arrows go to the cards either side;
 * there are none while every card fits.
 */
export function Carousel({ title, children }: CarouselProps) {
  const stripRef = useRef<HTMLUListElement>(null);
  // Whether there are cards out of sight at either side.
  const [more, setMore] = useState({ before: false, after: false });

  useEffect(() => {
    const strip = stripRef.current;
    if (strip === null) {
      return;
    }
    const measure = () => {
      // A pixel's grace, as positions are rounded when the page is zoomed.
      const before = strip.scrollLeft > 1;
      const after = strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1;
      setMore((was) => (was.before === before && was.after === after ? was : { before, after }));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(strip);
    strip.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      strip.removeEventListener("scroll", measure);
    };
  }, []);

  const move = (direction: -1 | 1) => {
    const strip = stripRef.current;
    strip?.scrollBy({ left: direction * strip.clientWidth * STEP });
  };

  return (
    <section className="carousel" aria-label={title}>
      <header className="carousel__header">
        <h3>{title}</h3>
        {(more.before || more.after) && (
          <div className="carousel__arrows">
            <button
              type="button"
              aria-label={`Back through ${title}`}
              disabled={!more.before}
              onClick={() => {
                move(-1);
              }}
            >
              <svg viewBox="0 0 6 10" aria-hidden="true">
                <path d="M5 1L1 5l4 4" />
              </svg>
            </button>
            <button
              type="button"
              aria-label={`On through ${title}`}
              disabled={!more.after}
              onClick={() => {
                move(1);
              }}
            >
              <svg viewBox="0 0 6 10" aria-hidden="true">
                <path d="M1 1l4 4-4 4" />
              </svg>
            </button>
          </div>
        )}
      </header>
      <ul ref={stripRef} className="carousel__strip">
        {children}
      </ul>
    </section>
  );
}
