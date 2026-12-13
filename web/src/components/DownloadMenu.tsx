import { download } from "../download";
import type { ExportedFile } from "../session";
import { BarMenu, type BarMenuItem } from "./BarMenu";
import { useSession, useSessionState } from "./session-context";

/** An arrow down into a tray, for the Download menu. */
function DownArrow() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="bar-menu__icon">
      <path d="M8 2v8M4.5 6.8 8 10.2l3.5-3.4M2.5 11v2.8h11V11" />
    </svg>
  );
}

function save(file: ExportedFile | undefined): void {
  if (file !== undefined) {
    download(file.name, file.bytes);
  }
}

/**
 * The square Download button, and the dropdown of what the running game has
 * to download: its ROM, its battery save if its cartridge has a battery, and
 * its saved states if any are kept. Disabled while nothing is open.
 */
export function DownloadMenu() {
  const session = useSession();
  const { program, savedStates } = useSessionState();
  const items: BarMenuItem[] = [];

  if (program !== undefined) {
    items.push({
      label: "Download ROM",
      title: "The game as a .nes file",
      onSelect: () => {
        save(session.romFile());
      },
    });
    if (program.cartridge.battery) {
      items.push({
        label: "Download battery save",
        title: "The cartridge's battery-backed RAM as a .sav file, which other emulators read too",
        onSelect: () => {
          save(session.saveFile());
        },
      });
    }
    if (savedStates.length > 0) {
      const several = savedStates.length > 1;
      items.push({
        label: several ? "Download saved states" : "Download saved state",
        title: several
          ? `The ${String(savedStates.length)} states kept for this game, in a .zip`
          : "The state kept for this game, as a .state file",
        onSelect: () => {
          void session.statesFile().then(save);
        },
      });
    }
  }

  return <BarMenu label="Download" icon={<DownArrow />} items={items} />;
}
