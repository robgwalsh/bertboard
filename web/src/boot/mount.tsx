import type { ReactNode } from "react";
import { type Root, createRoot } from "react-dom/client";
import type { Failure } from "./failure";

/**
 * Renders `app` into `container`. If drawing throws, React removes the
 * whole tree; then `beforeFailure` runs (to save what can be saved) and
 * `fail` shows what went wrong in its place.
 */
export function mount(
  container: Element,
  app: ReactNode,
  fail: (failure: Failure) => void,
  beforeFailure: () => void,
): Root {
  const root = createRoot(container, {
    onUncaughtError(error, { componentStack }) {
      beforeFailure();
      // React calls this while it is still committing; leave it to finish
      // before taking the container back.
      queueMicrotask(() => {
        root.unmount();
        fail({
          title: "The app stopped",
          explanation:
            "Something went wrong while drawing the page. Your project and saves are kept in this browser; reloading starts the app again.",
          error,
          detail: componentStack === undefined ? undefined : `Components:${componentStack}`,
        });
      });
    },
  });
  root.render(app);
  return root;
}
