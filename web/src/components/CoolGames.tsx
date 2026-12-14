import { Carousel } from "./Carousel";
import { useLibrary, useLibraryState } from "./library-context";

interface CoolGamesProps {
  /** Called when a game's button is pressed, before it opens. */
  readonly onChoose: () => void;
}

/**
 * The games made in this repository, as cards on a carousel in the Build
 * dialog: each opens as a project, built from its source. The Play dialog
 * has them in its library.
 */
export function CoolGames({ onChoose }: CoolGamesProps) {
  const library = useLibrary();
  const { entries, busy } = useLibraryState();
  const games = entries.flatMap((entry) => (entry.kind === "made" ? [entry.game] : []));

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
                aria-label={`Open ${game.title}`}
                onClick={() => {
                  onChoose();
                  void library.open(game.id);
                }}
              >
                Open
              </button>
            </header>
            <p className="game-card__description" title={game.description}>
              {game.description}
            </p>
          </div>
        </li>
      ))}
    </Carousel>
  );
}
