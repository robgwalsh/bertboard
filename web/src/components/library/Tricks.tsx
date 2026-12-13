import { memo, useState } from "react";
import { STUDIES, TRICKS } from "../../tricks/catalogue";
import type { CaseStudy, Trick } from "../../tricks/types";
import { PageDialog } from "../PageDialog";
import { CaseStudyPage } from "./CaseStudyPage";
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

/**
 * Tricks: the case studies of games made here, each with a page of its own,
 * then the tricks commercial games are known for. Memoised, as the page
 * draws again with every frame of a game running behind it.
 */
export const Tricks = memo(function Tricks({ onClose }: { readonly onClose: () => void }) {
  const [study, setStudy] = useState<CaseStudy>();
  return (
    <PageDialog label="Tricks" closeLabel="Close Tricks" size="page" onClose={onClose}>
      {study === undefined ? (
        <TrickList onOpen={setStudy} />
      ) : (
        <div className="library library--page">
          <div className="library__body">
            <CaseStudyPage
              study={study}
              onBack={() => {
                setStudy(undefined);
              }}
            />
          </div>
        </div>
      )}
    </PageDialog>
  );
});

interface TrickListProps {
  /** Opens a case study's page. */
  readonly onOpen: (study: CaseStudy) => void;
}

function TrickList({ onOpen }: TrickListProps) {
  return (
    <div className="library">
      <div className="library__top">
        <header className="library__head">
          <h2>Tricks</h2>
        </header>
      </div>
      <div className="library__body">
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
                    onOpen(study);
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
            What commercial games did about the same limits. Every fact is from the pages listed
            under it.
          </p>
          <ul className="tricks">
            {TRICKS.map((trick) => (
              <TrickArticle key={trick.id} trick={trick} />
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
