/**
 * The page's script. It imports only the boot code, which has no imports of
 * its own beyond the failure page, and loads the app from `start.tsx` with
 * a dynamic import, so that whatever fails to load or start is shown on the
 * page instead of leaving the loading message up for ever. Phones and
 * tablets get a message in place of the app, and never fetch it.
 */
import { boot } from "./boot/boot";
import { isMobile, showNoMobile } from "./boot/mobile";

const root = document.querySelector("#root");
if (root === null) {
  throw new Error("index.html has no #root element");
}

if (isMobile((query) => matchMedia(query).matches)) {
  showNoMobile(root);
} else {
  void boot(
    root,
    async () => (await import("./start")).starter(),
    () => {
      location.reload();
    },
  );
}
