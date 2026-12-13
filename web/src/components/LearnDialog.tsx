import { memo } from "react";
import { Choice } from "./Choice";
import { PageDialog } from "./PageDialog";

/** Something to learn from, open over the page, and where in it it was opened. */
export type Lesson =
  /** The Board Library; `entry` is the id of the board it was opened at. */
  | { readonly page: "boards"; readonly entry?: string }
  /** The Instruction Library; `asked` is the name of the instruction it was opened at. */
  | { readonly page: "instructions"; readonly asked?: string }
  | { readonly page: "tricks" };

/** What there is to learn from, in the order it is offered. */
const LESSONS: readonly {
  readonly page: Lesson["page"];
  readonly title: string;
  readonly detail: string;
}[] = [
  {
    page: "boards",
    title: "Board Library",
    detail: "The circuit boards inside NES cartridges, drawn, with their memory maps",
  },
  {
    page: "instructions",
    title: "Instruction Library",
    detail: "What lda, sta and every other instruction does, in plain words",
  },
  {
    page: "tricks",
    title: "Tricks",
    detail: "How games got past the console’s limits",
  },
];

interface LearnDialogProps {
  readonly onClose: () => void;
  /** Opens what was chosen, in place of this dialog. */
  readonly onChoose: (lesson: Lesson) => void;
}

/**
 * What the bar's Learn button opens: the way to the libraries and the
 * tricks. Memoised, as the page draws again with every frame of a game
 * running behind it.
 */
export const LearnDialog = memo(function LearnDialog({ onClose, onChoose }: LearnDialogProps) {
  return (
    <PageDialog label="Learn" closeLabel="Close" size="card" onClose={onClose}>
      <div className="learn">
        <h2>Learn</h2>
        {LESSONS.map(({ page, title, detail }) => (
          <Choice
            key={page}
            title={title}
            detail={detail}
            onClick={() => {
              onChoose({ page });
            }}
          />
        ))}
      </div>
    </PageDialog>
  );
});
