import type { CaseStudy, FrameBand, StudyTable } from "../../tricks/types";
import { Sources } from "./Sources";

/** The picture's lines. */
const LINES = 240;

function FrameMap({ bands }: { readonly bands: readonly FrameBand[] }) {
  return (
    <figure className="frame-map">
      <ol className="frame-map__bands">
        {bands.map((band) => (
          <li
            key={band.from}
            className={`frame-map__band frame-map__band--${band.tone}`}
            style={{ flexGrow: band.to - band.from }}
          >
            <span className="frame-map__lines">
              {`Lines ${String(band.from)}–${String(band.to - 1)}`}
            </span>
            <span className="frame-map__label">{band.label}</span>
            <span className="frame-map__note">{band.note}</span>
          </li>
        ))}
      </ol>
      <figcaption>{`One frame's ${String(LINES)} lines, top to bottom.`}</figcaption>
    </figure>
  );
}

function Measurements({ table }: { readonly table: StudyTable }) {
  return (
    <div className="registers-table study__table">
      <table>
        <caption>{table.caption}</caption>
        <thead>
          <tr>
            {table.columns.map((column) => (
              <th key={column} scope="col">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row) => (
            <tr key={row[0]}>
              {row.map((cell, column) =>
                column === 0 ? (
                  <th key={table.columns[column]} scope="row">
                    {cell}
                  </th>
                ) : (
                  <td key={table.columns[column]}>{cell}</td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface CaseStudyPageProps {
  readonly study: CaseStudy;
  readonly onBack: () => void;
}

/** A case study: its map of a frame, then its sections and sources. */
export function CaseStudyPage({ study, onBack }: CaseStudyPageProps) {
  return (
    <article className="board-page study" aria-labelledby="study-title">
      <nav className="board-page__crumbs" aria-label="Board Library">
        <button type="button" className="board-page__back" onClick={onBack}>
          Tricks
        </button>
        <span aria-hidden="true">›</span>
        <span>{study.title}</span>
      </nav>
      <header className="board-page__header">
        <h2 id="study-title">{study.title}</h2>
        <p className="board-page__summary">{study.summary}</p>
      </header>
      <FrameMap bands={study.frame} />
      {study.sections.map((section) => (
        <section
          key={section.id}
          className="board-page__prose"
          aria-labelledby={`study-${section.id}`}
        >
          <h3 id={`study-${section.id}`}>{section.title}</h3>
          {section.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
          {section.table !== undefined && <Measurements table={section.table} />}
        </section>
      ))}
      <section className="board-page__prose board-page__sources" aria-labelledby="study-sources">
        <h3 id="study-sources">Sources</h3>
        <Sources references={study.references} />
      </section>
    </article>
  );
}
