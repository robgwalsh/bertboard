import { useId } from "react";
import { type BuiltinGame, GAMES } from "../games/catalogue";
import { useLibrary, useLibraryState } from "./library-context";

interface CoolGamesProps {
  /** The games made here; the repository's by default. */
  readonly games?: readonly BuiltinGame[];
  /** Called when a game's Play button is pressed, before it opens. */
  readonly onPlay?: () => void;
}

/**
 * The games made in this repository, as cards in the Play menu: each opens
 * as a project, built from its source.
 */
export function CoolGames({ games = GAMES, onPlay }: CoolGamesProps) {
  const library = useLibrary();
  const { busy } = useLibraryState();
  const headingId = useId();

  return (
    <section className="cool-games" aria-labelledby={headingId}>
      <h2 id={headingId}>Cool Games</h2>
      <ul className="cool-games__list">
        {games.map((game) => (
          <li key={game.id} className="game-card">
            <h3 className="game-card__title">{game.title}</h3>
            {game.screenshot !== undefined && (
              <img
                className="game-card__screenshot"
                src={game.screenshot}
                alt=""
                width={256}
                height={240}
              />
            )}
            <div className="game-card__body">
              <p>{game.description}</p>
              <p className="game-card__controls">{game.controls}</p>
              <button
                type="button"
                className="button--primary"
                disabled={busy}
                aria-label={`Play ${game.title}`}
                onClick={() => {
                  onPlay?.();
                  void library.play(game);
                }}
              >
                Play
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
