import { memo, useState } from "react";
import {
  BOARD_ENTRIES,
  FAMILIES,
  entryById,
  entryForBoard,
  filterBoards,
  isEmulated,
} from "../../boards/catalogue";
import type { BankWindows, SupportedBoard } from "../../emulator";
import { studyByEntry } from "../../tricks/catalogue";
import { BoardRow } from "./BoardRow";
import { CaseStudyPage } from "./CaseStudyPage";
import { TrickShelf } from "./TrickShelf";

/** The board running now, if a game is open. */
export interface RunningBoard {
  /** The core's name for it. */
  readonly board: string;
  /** Where its windows point, once it has drawn a frame. */
  readonly banks: BankWindows | undefined;
}

interface BoardLibraryProps {
  /** The boards the emulator runs. */
  readonly supported: readonly SupportedBoard[];
  readonly running: RunningBoard | undefined;
  /**
   * What the library was opened at: a board's id, whose row is marked and
   * scrolled to, or a case study's entry, whose page is shown.
   */
  readonly entry: string | undefined;
  readonly onOpen: (entry: string | undefined) => void;
}

/** The library's shelves. */
const SHELVES = [
  { shelf: "boards", title: "Cartridge boards" },
  { shelf: "tricks", title: "Tricks" },
] as const;

type Shelf = (typeof SHELVES)[number]["shelf"];

/**
 * The Board Library: every board, a row each, by who made it, the one
 * running first; each row draws the board and its memory maps and opens the
 * board's page on the NESdev wiki. On a second shelf, the tricks games play
 * on the hardware. It is laid over the Hardware panel, which draws every
 * frame, and its rows are memoised, so only the running board's row (whose
 * maps follow its banks) draws again.
 */
export const BoardLibrary = memo(function BoardLibrary({
  supported,
  running,
  entry,
  onOpen,
}: BoardLibraryProps) {
  const [query, setQuery] = useState("");
  const [emulatedOnly, setEmulatedOnly] = useState(false);
  const [shelf, setShelf] = useState<Shelf>("boards");
  const study = entry === undefined ? undefined : studyByEntry(entry);
  if (study !== undefined) {
    return (
      <div className="library library--page" key={study.id}>
        <div className="library__body">
          <CaseStudyPage
            study={study}
            onBack={() => {
              onOpen(undefined);
            }}
          />
        </div>
      </div>
    );
  }
  const runningEntry = running === undefined ? undefined : entryForBoard(running.board);
  const asked = entry === undefined ? undefined : entryById(entry);
  const found = filterBoards(BOARD_ENTRIES, query).filter(
    (member) => !emulatedOnly || isEmulated(member, supported),
  );
  const row = (member: (typeof BOARD_ENTRIES)[number]) => (
    <BoardRow
      key={member.id}
      entry={member}
      emulated={isEmulated(member, supported)}
      running={member === runningEntry}
      banks={member === runningEntry ? running?.banks : undefined}
      asked={member === asked}
    />
  );
  return (
    <div className="library">
      <div className="library__top">
        <header className="library__head">
          <h2 id="library-title">Board Library</h2>
          <div className="library__shelves" role="tablist" aria-label="Shelves">
            {SHELVES.map((choice) => (
              <button
                key={choice.shelf}
                type="button"
                role="tab"
                aria-selected={shelf === choice.shelf}
                onClick={() => {
                  setShelf(choice.shelf);
                }}
              >
                {choice.title}
              </button>
            ))}
          </div>
        </header>
        {shelf === "boards" && (
          <div className="library__search">
            <input
              type="search"
              aria-label="Search the boards"
              placeholder="Search by board, maker or mapper number"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
              }}
            />
            <label className="library__only">
              <input
                type="checkbox"
                checked={emulatedOnly}
                onChange={(event) => {
                  setEmulatedOnly(event.target.checked);
                }}
              />
              Only the boards emulated here
            </label>
            <span className="library__count">
              {found.length === BOARD_ENTRIES.length
                ? `${String(found.length)} boards`
                : `${String(found.length)} of ${String(BOARD_ENTRIES.length)} boards`}
            </span>
          </div>
        )}
      </div>
      <div className="library__body">
        {shelf === "tricks" ? (
          <TrickShelf onOpen={onOpen} />
        ) : (
          <>
            {runningEntry !== undefined && found.includes(runningEntry) && (
              <section className="library__family" aria-labelledby="family-running">
                <h3 id="family-running">In the console now</h3>
                <ol className="board-rows">{row(runningEntry)}</ol>
              </section>
            )}
            {FAMILIES.map((heading) => {
              const members = found.filter(
                (member) => member.family === heading.family && member !== runningEntry,
              );
              return (
                members.length > 0 && (
                  <section
                    key={heading.family}
                    className="library__family"
                    aria-labelledby={`family-${heading.family}`}
                  >
                    <h3 id={`family-${heading.family}`}>{heading.title}</h3>
                    <ol className="board-rows">{members.map(row)}</ol>
                  </section>
                )
              );
            })}
            {found.length === 0 && <p className="library__none">No board matches “{query}”.</p>}
          </>
        )}
      </div>
    </div>
  );
});
