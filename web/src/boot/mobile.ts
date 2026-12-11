/**
 * The page shown on phones and tablets in place of the app, which needs a
 * keyboard or a controller and a wide screen. Built with plain DOM calls and
 * no imports, like the failure page, so the app's code is never fetched.
 */

/**
 * Whether the device is a phone or tablet: none of its pointers is fine
 * (a mouse, trackpad or stylus), only touch.
 *
 * @param matches whether a media query matches: `matchMedia(query).matches`
 */
export function isMobile(matches: (query: string) => boolean): boolean {
  return !matches("(any-pointer: fine)");
}

/** Replaces everything in `root` with the message that there is no mobile version. */
export function showNoMobile(root: Element): void {
  const message = document.createElement("p");
  message.className = "boot-mobile";
  message.textContent = "No mobile version yet";
  root.replaceChildren(message);
}
