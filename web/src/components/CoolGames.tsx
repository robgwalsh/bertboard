import { type BuiltinGame, GAMES } from "../games/catalogue";
import { Carousel } from "./Carousel";
import { useLibrary, useLibraryState } from "./library-context";

interface CoolGamesProps {
  /** The games made here; the repository's by default. */
  readonly games?: readonly BuiltinGame[];
  /** Called when a game's Play button is pressed, before it opens. */
  readonly onPlay?: () => void;
}

/**
 * The games made in this repository, as cards on a carousel in the Play
 * dialog: each opens as a project, built from its source.
 */
export function CoolGames({ games = GAMES, onPlay }: CoolGamesProps) {
  const library = useLibrary();
  const { busy } = useLibraryState();

  return (
    <Carousel title="Cool Games">
      {games.map((game) => (
        <li key={game.id} className="game-card">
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
            <header className="game-card__header">
              <h4>{game.title}</h4>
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
            </header>
            <p className="game-card__description" title={game.description}>
              {game.description}
            </p>
            <p className="game-card__controls" title={game.controls}>
              {game.controls}
            </p>
          </div>
        </li>
      ))}
    </Carousel>
  );
}
