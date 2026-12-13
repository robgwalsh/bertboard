import { useCallback, useEffect, useId, useState, useSyncExternalStore } from "react";
import type { OpenedFile } from "../files";
import { type LibraryEntry, byLastPlayed, filterEntries, lastPlayed } from "../library/library";
import type { StateInfo } from "../states";
import { useFilePicker } from "./file-picker";
import { useLibrary, useLibraryState } from "./library-context";
import { LibraryRow } from "./LibraryRow";
import { useSession } from "./session-context";
import { LAYOUT_KEYS, useSwitch } from "./use-layout";

interface GameLibraryProps {
  /** Called as a game is chosen, before it opens. */
  readonly onPlay?: () => void;
}

/** One array for every game without saved states, so their rows do not draw again for nothing. */
const NO_STATES: readonly StateInfo[] = [];

/** The SHA-256 of the ROM in the console; unlike the session's whole state, it does not change with every frame. */
function useRunningRom(): string | undefined {
  const session = useSession();
  return useSyncExternalStore(session.subscribe, () => session.getState().program?.key);
}

/**
 * The user's own library of ROMs and projects, kept in the browser, in the
 * Play dialog: add files or folders, narrow the list by typing part of a
 * name, put the last played first or go by name, then play a game from the
 * start or from one of its saved states, or remove it.
 */
export function GameLibrary({ onPlay }: GameLibraryProps) {
  const library = useLibrary();
  const { entries, plays, states, loaded, busy, message } = useLibraryState();
  const running = useRunningRom();
  const headingId = useId();
  const [filter, setFilter] = useState("");
  const [recentFirst, toggleRecentFirst] = useSwitch(LAYOUT_KEYS.libraryRecentFirst);
  const [now] = useState(() => Date.now());

  // States are saved while the library is out of sight, so they are read each time it comes up.
  useEffect(() => {
    if (loaded) {
      void library.refresh();
    }
  }, [library, loaded]);

  const add = (files: OpenedFile[]) => {
    void library.add(files);
  };
  const romsPicker = useFilePicker({
    accept: ".nes,.zip,.dbg,.s,.asm,.inc,.cfg,.chr,.dmc,.nam",
    label: "ROMs to add",
    onPick: add,
  });
  const folderPicker = useFilePicker({ folder: true, label: "A folder to add", onPick: add });
  const open = useCallback(
    (id: string, state?: number) => {
      onPlay?.();
      void library.open(id, state);
    },
    [library, onPlay],
  );
  const remove = useCallback(
    (id: string) => {
      void library.remove(id);
    },
    [library],
  );

  const statesOf = (entry: LibraryEntry) => states.get(entry.id) ?? NO_STATES;
  const playedAt = (entry: LibraryEntry) => lastPlayed(plays.get(entry.id), statesOf(entry));
  const isPlaying = (entry: LibraryEntry) =>
    running !== undefined && library.romOf(entry.id) === running;
  const found = filterEntries(entries, filter);
  const shown = recentFirst
    ? byLastPlayed(found, (entry) => (isPlaying(entry) ? Infinity : playedAt(entry)))
    : found;

  return (
    <section className="game-library" aria-labelledby={headingId}>
      <header className="game-library__header">
        <h3 id={headingId}>Game Library</h3>
        {entries.length > 0 && (
          <>
            <input
              type="search"
              className="game-library__search"
              aria-label="Search the library"
              placeholder={`Search ${String(entries.length)} ${entries.length === 1 ? "game" : "games"}`}
              spellCheck={false}
              value={filter}
              onChange={(event) => {
                setFilter(event.target.value);
              }}
            />
            <div className="game-library__order" role="group" aria-label="Order">
              <button
                type="button"
                aria-pressed={recentFirst}
                title="The last played first"
                onClick={() => {
                  if (!recentFirst) {
                    toggleRecentFirst();
                  }
                }}
              >
                Recent
              </button>
              <button
                type="button"
                aria-pressed={!recentFirst}
                title="In alphabetical order"
                onClick={() => {
                  if (recentFirst) {
                    toggleRecentFirst();
                  }
                }}
              >
                Name
              </button>
            </div>
          </>
        )}
        <div className="game-library__actions">
          <button type="button" disabled={busy} onClick={romsPicker.pick}>
            Add ROMs…
          </button>
          <button type="button" disabled={busy} onClick={folderPicker.pick}>
            Add folder…
          </button>
        </div>
      </header>
      {message !== undefined && (
        <p className="game-library__message" role="status">
          {message}
        </p>
      )}
      {loaded && entries.length === 0 ? (
        <p className="game-library__empty">
          Add ROMs, or folders of them. Each <code>.nes</code> keeps the <code>.dbg</code> and
          sources beside it, and a folder of sources that builds is kept as a project. They are
          copied into this browser, so they are here on your next visit.
        </p>
      ) : shown.length === 0 && entries.length > 0 ? (
        <p className="game-library__empty">No games match “{filter.trim()}”.</p>
      ) : (
        <ul className="game-library__entries">
          {shown.map((entry) => (
            <LibraryRow
              key={entry.id}
              entry={entry}
              states={statesOf(entry)}
              playedAt={playedAt(entry)}
              playing={isPlaying(entry)}
              now={now}
              onOpen={open}
              onRemove={remove}
            />
          ))}
        </ul>
      )}
      {romsPicker.input}
      {folderPicker.input}
    </section>
  );
}
