import { useId, useState } from "react";
import type { OpenedFile } from "../files";
import { entrySize, filterEntries } from "../library/library";
import { useFilePicker } from "./file-picker";
import { useLibrary, useLibraryState } from "./library-context";

interface GameLibraryProps {
  /** Called as a game starts opening, before it opens. */
  readonly onOpening?: () => void;
  /** Called once a game has been opened, so the menu holding the library can close. */
  readonly onOpened?: () => void;
}

const SIZE = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const DATE = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

/** A size in bytes, in KB or MB. */
function formatSize(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${SIZE.format(bytes / 1024)} KB`
    : `${SIZE.format(bytes / (1024 * 1024))} MB`;
}

/**
 * The user's own library of ROMs and projects, kept in the browser, in the
 * bar's Play menu: add files or folders, narrow the list by typing part of
 * a name, then open a game by clicking its row, or remove it.
 */
export function GameLibrary({ onOpening, onOpened }: GameLibraryProps) {
  const library = useLibrary();
  const { entries, loaded, busy, message } = useLibraryState();
  const headingId = useId();
  const [filter, setFilter] = useState("");
  const shown = filterEntries(entries, filter);
  const add = (files: OpenedFile[]) => {
    void library.add(files);
  };
  const romsPicker = useFilePicker({
    accept: ".nes,.zip,.dbg,.s,.asm,.inc,.cfg,.chr,.dmc,.nam",
    label: "ROMs to add",
    onPick: add,
  });
  const folderPicker = useFilePicker({ folder: true, label: "A folder to add", onPick: add });

  const opened = () => {
    onOpened?.();
  };

  return (
    <section className="game-library" aria-labelledby={headingId}>
      <header className="game-library__header">
        <h2 id={headingId}>Game Library</h2>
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
      ) : (
        <>
          {entries.length > 0 && (
            <input
              type="search"
              className="game-library__search"
              aria-label="Search the library"
              placeholder="Search"
              spellCheck={false}
              value={filter}
              onChange={(event) => {
                setFilter(event.target.value);
              }}
            />
          )}
          {shown.length === 0 && entries.length > 0 ? (
            <p className="game-library__empty">No games match “{filter.trim()}”.</p>
          ) : (
            <ul className="game-library__entries">
              {shown.map((entry) => (
                <li key={entry.id} className="library-entry">
                  <button
                    type="button"
                    className="library-entry__open"
                    aria-label={`Open ${entry.name}`}
                    title={`Added ${DATE.format(entry.added)}`}
                    onClick={() => {
                      onOpening?.();
                      void library.open(entry.id).then(opened);
                    }}
                  >
                    <span className="library-entry__name">{entry.name}</span>
                    <span className="library-entry__kind">
                      {entry.kind === "rom" ? "ROM" : "project"}
                    </span>
                    <span className="library-entry__size">{formatSize(entrySize(entry))}</span>
                  </button>
                  <button
                    type="button"
                    className="library-entry__remove"
                    aria-label={`Remove ${entry.name}`}
                    title="Remove"
                    onClick={() => {
                      void library.remove(entry.id);
                    }}
                  >
                    <svg viewBox="0 0 10 10" aria-hidden="true">
                      <path d="M2 2l6 6M8 2l-6 6" />
                    </svg>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {romsPicker.input}
      {folderPicker.input}
    </section>
  );
}
