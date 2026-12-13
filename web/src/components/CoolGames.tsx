import { type BuiltinGame, GAMES } from "../games/catalogue";
import { Carousel } from "./Carousel";
import { useLibrary, useLibraryState } from "./library-context";

interface CoolGamesProps {
  /** The games made here; the repository's by default. */
  readonly games?: readonly BuiltinGame[];
  /** What each card's button says: to play the game, or to open its source. */
  readonly action: "Play" | "Open";
  /** Called when a game's button is pressed, before it opens. */
  readonly onChoose: () => void;
}

/**
 * The games made in this repository, as cards on a carousel in the Play and
 * Build dialogs: each opens as a project, built from its source.
 */
export function CoolGames({ games = GAMES, action, onChoose }: CoolGamesProps) {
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
                aria-label={`${action} ${game.title}`}
                onClick={() => {
                  onChoose();
                  void library.play(game);
                }}
              >
                {action}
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
