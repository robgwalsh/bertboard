import { type ReactNode, memo, useId } from "react";
import { type ListedGame, entrySize } from "../library/library";
import { STATE_PICTURE_HEIGHT, STATE_PICTURE_WIDTH, type StateInfo } from "../states";
import { stateAge } from "../views/state-age";
import { PixelCanvas } from "./hardware/PixelCanvas";

interface LibraryRowProps {
  readonly entry: ListedGame;
  /** Its saved states, newest first. */
  readonly states: readonly StateInfo[];
  /** When it was last played, if it has been. */
  readonly playedAt: number | undefined;
  /** Whether it is the game in the console. */
  readonly playing: boolean;
  /** The time its ages are counted to. */
  readonly now: number;
  /** Plays `entry`, from its saved state `state` if given. */
  readonly onOpen: (entry: ListedGame, state?: number) => void;
  readonly onRemove: (id: string) => void;
}

const SIZE = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const FRAME = new Intl.NumberFormat();
const MOMENT = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

/** A size in bytes, in KB or MB. */
function formatSize(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${SIZE.format(bytes / 1024)} KB`
    : `${SIZE.format(bytes / (1024 * 1024))} MB`;
}

/** What a saved state is, in words: "3 h ago, at frame 4,650". */
function describeState(state: StateInfo, now: number): string {
  const age = stateAge(state.savedAt, now);
  return state.frame === undefined ? age : `${age}, at frame ${FRAME.format(state.frame)}`;
}

interface StatePictureProps {
  readonly state: StateInfo | undefined;
  /** What to show for no state, or one kept before pictures were. */
  readonly otherwise: ReactNode;
}

/** A saved state's picture of the screen. */
function StatePicture({ state, otherwise }: StatePictureProps) {
  return (
    <span className="library-row__picture" aria-hidden="true">
      {state?.picture === undefined ? (
        otherwise
      ) : (
        <PixelCanvas
          width={STATE_PICTURE_WIDTH}
          height={STATE_PICTURE_HEIGHT}
          pixels={state.picture}
          label=""
        />
      )}
    </span>
  );
}

/** A cartridge, for a game with no picture. */
function Cartridge() {
  return (
    <svg viewBox="0 0 32 30" className="library-row__cartridge">
      <path d="M4 3h24v21h-3v3H7v-3H4z" />
      <path d="M10 7h12v11H10zM7 6v15M25 6v15" />
    </svg>
  );
}

/** A game's picture: the screenshot of one made here, or the newest saved state's. */
function GamePicture({ entry, newest }: { entry: ListedGame; newest: StateInfo | undefined }) {
  if (entry.kind === "made" && entry.game.screenshot !== undefined) {
    return (
      <img
        className="library-row__picture"
        src={entry.game.screenshot}
        alt=""
        width={64}
        height={60}
      />
    );
  }
  return <StatePicture state={newest} otherwise={<Cartridge />} />;
}

/**
 * A game in the library: its picture, its name, what it is and when it was
 * last played, all one button that plays it; then a picture of each of its
 * saved states, which plays from there; and, unless it was made here, a
 * button that removes it.
 */
export const LibraryRow = memo(function LibraryRow({
  entry,
  states,
  playedAt,
  playing,
  now,
  onOpen,
  onRemove,
}: LibraryRowProps) {
  const { id, name } = entry;
  const aboutId = useId();
  return (
    <li className="library-row">
      <button
        type="button"
        className="library-row__open"
        aria-label={`Play ${name}`}
        aria-describedby={aboutId}
        onClick={() => {
          onOpen(entry);
        }}
      >
        <GamePicture entry={entry} newest={states[0]} />
        <span className="library-row__words">
          <span className="library-row__name">{name}</span>
          {entry.kind === "made" ? (
            <span id={aboutId} className="library-row__description" title={entry.game.description}>
              {entry.game.description}
            </span>
          ) : (
            <span id={aboutId} className="library-row__kind">
              {entry.kind === "rom" ? "ROM" : "Project"} · {formatSize(entrySize(entry))}
            </span>
          )}
        </span>
        {playing ? (
          <span className="library-row__played library-row__played--now">Playing now</span>
        ) : (
          <span
            className="library-row__played"
            title={playedAt === undefined ? undefined : `Last played ${MOMENT.format(playedAt)}`}
          >
            {playedAt === undefined ? "Not played yet" : `Played ${stateAge(playedAt, now)}`}
          </span>
        )}
      </button>
      {states.length > 0 && (
        <ol className="library-row__states" aria-label={`${name}’s saved states, newest first`}>
          {states.map((state) => {
            const when = describeState(state, now);
            return (
              <li key={state.id}>
                <button
                  type="button"
                  className="library-row__state"
                  aria-label={`Play ${name} from the state saved ${when}`}
                  title={`Saved ${when}: play from here`}
                  onClick={() => {
                    onOpen(entry, state.id);
                  }}
                >
                  <StatePicture state={state} otherwise="No picture" />
                </button>
              </li>
            );
          })}
        </ol>
      )}
      {entry.kind === "made" ? (
        <span className="library-row__kept" />
      ) : (
        <button
          type="button"
          className="library-row__remove"
          aria-label={`Remove ${name}`}
          title="Remove from the library"
          onClick={() => {
            onRemove(id);
          }}
        >
          <svg viewBox="0 0 10 10" aria-hidden="true">
            <path d="M2 2l6 6M8 2l-6 6" />
          </svg>
        </button>
      )}
    </li>
  );
});

/** The library's first row, above its games whatever their order or the search: picks a ROM and opens it. */
export function OpenRomRow({ onOpen }: { readonly onOpen: () => void }) {
  const aboutId = useId();
  return (
    <li className="library-row library-row--rom">
      <button
        type="button"
        className="library-row__open"
        aria-label="Open ROM…"
        aria-describedby={aboutId}
        onClick={onOpen}
      >
        <span className="library-row__picture" aria-hidden="true">
          <svg viewBox="0 0 32 30" className="library-row__folder">
            <path d="M3 25V5h9l3 4h12v4M3 25l5-12h22l-5 12z" />
          </svg>
        </span>
        <span className="library-row__words">
          <span className="library-row__name">Open ROM…</span>
          <span id={aboutId} className="library-row__description">
            Or drop a .nes file anywhere on the page
          </span>
        </span>
      </button>
    </li>
  );
}
