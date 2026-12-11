/**
 * Starting the app so that any failure is shown on the page. The page's
 * script imports only this and `failure.ts`, and fetches the rest of the
 * app with a dynamic `import()`: if a static import anywhere in the app
 * fails (a file missing, or served as something other than JavaScript),
 * the browser drops the whole module graph without running any of it, and
 * only a dynamic import's rejection can be caught and shown.
 */
import { type Failure, showFailure } from "./failure";

/** Starts the loaded app in `root`, reporting what goes wrong later through `fail`. */
export type Starter = (root: Element, fail: (failure: Failure) => void) => Promise<void>;

/**
 * Loads the app with `load` and starts it in `root`, showing a failure in
 * its place if either step throws.
 *
 * @param reload what the failure page's Reload button does
 */
export async function boot(
  root: Element,
  load: () => Promise<Starter>,
  reload: () => void,
): Promise<void> {
  const fail = (failure: Failure) => {
    showFailure(root, failure, reload);
  };
  let start: Starter;
  try {
    start = await load();
  } catch (error) {
    fail({
      title: "The app's code could not be loaded",
      explanation:
        "One of the app's files did not arrive as JavaScript. The server may be down or misconfigured, or the app may have been updated while this page was open; reloading fetches it again. The browser's console names the file.",
      error,
    });
    return;
  }
  try {
    await start(root, fail);
  } catch (error) {
    fail({
      title: "The app could not start",
      explanation: "Something went wrong while the app was setting itself up.",
      error,
    });
  }
}
