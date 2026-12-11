import { STUDIES, TRICKS, studyEntry } from "../../tricks/catalogue";
import type { Trick } from "../../tricks/types";
import { Sources } from "./Sources";

function TrickArticle({ trick }: { readonly trick: Trick }) {
  return (
    <li className="trick">
      <article aria-labelledby={`trick-${trick.id}`}>
        <h4 id={`trick-${trick.id}`}>{trick.title}</h4>
        <ul className="trick__games">
          {trick.games.map((game) => (
            <li key={game.title}>
              <span className="trick__game">{game.title}</span>
              {game.credit !== undefined && <span className="trick__credit"> · {game.credit}</span>}
            </li>
          ))}
        </ul>
        <p className="trick__limit">{trick.limit}</p>
        {trick.how.map((paragraph) => (
          <p key={paragraph}>{paragraph}</p>
        ))}
        <details className="library__sources">
          <summary>Sources</summary>
          <Sources references={trick.references} />
        </details>
      </article>
    </li>
  );
}

interface TrickShelfProps {
  /** Opens a case study's page. */
  readonly onOpen: (entry: string) => void;
}

/**
 * The library's Tricks shelf: the case studies of games made here, then the
 * tricks commercial games are known for.
 */
export function TrickShelf({ onOpen }: TrickShelfProps) {
  return (
    <>
      <section className="library__family" aria-labelledby="tricks-studies">
        <h3 id="tricks-studies">Case studies</h3>
        <p className="library__blurb">
          How the games made here get past the console’s limits, with the measurements.
        </p>
        <ul className="library__cards">
          {STUDIES.map((study) => (
            <li key={study.id} className="board-card">
              <button
                type="button"
                className="board-card__open"
                onClick={() => {
                  onOpen(studyEntry(study));
                }}
              >
                <span className="board-card__name">{study.title}</span>
                <span className="board-card__summary">{study.summary}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      <section className="library__family" aria-labelledby="tricks-legends">
        <h3 id="tricks-legends">From the games that shipped</h3>
        <p className="library__blurb">
          What commercial games did about the same limits. Every fact is from the pages listed under
          it.
        </p>
        <ul className="tricks">
          {TRICKS.map((trick) => (
            <TrickArticle key={trick.id} trick={trick} />
          ))}
        </ul>
      </section>
    </>
  );
}
