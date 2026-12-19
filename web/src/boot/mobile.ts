/**
 * The page shown on phones and tablets in place of the app, which needs a
 * keyboard or a controller and a wide screen. Built with plain DOM calls and
 * no imports, like the failure page, so the app's code is never fetched.
 */

/** What the browser says of the device: `navigator`'s fields of the same names. */
export interface Device {
  readonly userAgent: string;
  readonly maxTouchPoints: number;
}

/**
 * Whether the device is a phone or tablet, by what its browser calls it:
 * Android, an iPhone, iPad or iPod, or a Mac that can be touched, which is how
 * an iPad asks for desktop pages. Not by its pointers: desktops with a touch
 * screen, or reached through remote desktop, can report none that is fine.
 */
export function isMobile({ userAgent, maxTouchPoints }: Device): boolean {
  return (
    /Android|iPhone|iPad|iPod/u.test(userAgent) ||
    (userAgent.includes("Macintosh") && maxTouchPoints > 1)
  );
}

/** Replaces everything in `root` with the message that there is no mobile version. */
export function showNoMobile(root: Element): void {
  const message = document.createElement("p");
  message.className = "boot-mobile";
  message.textContent = "No mobile version yet";
  root.replaceChildren(message);
}
