import { memo } from "react";
import { Choice } from "./Choice";
import { PageDialog } from "./PageDialog";

/** Something to learn from, open over the page, and where in it it was opened. */
export type Lesson =
  /** The Board Library; `entry` is the id of the board it was opened at. */
  | { readonly page: "boards"; readonly entry?: string }
  /** The Instruction Library; `asked` is the name of the instruction it was opened at. */
  | { readonly page: "instructions"; readonly asked?: string };

/** The libraries, in the order they are offered. */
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
];

interface LearnDialogProps {
  readonly onClose: () => void;
  /** Opens what was chosen, in place of this dialog. */
  readonly onChoose: (lesson: Lesson) => void;
  /** Starts the signal tour on the Hardware panel's board, in place of this dialog. */
  readonly onTour: () => void;
}

/**
 * What the bar's Learn button opens: the way to the libraries and the
 * signal tour. Memoised, as the page draws again with every frame of a game
 * running behind it.
 */
export const LearnDialog = memo(function LearnDialog({
  onClose,
  onChoose,
  onTour,
}: LearnDialogProps) {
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
        <Choice
          title="Signal tour"
          detail="Follow the sound, the picture, the clock and a reset across the console’s mainboard"
          onClick={onTour}
        />
      </div>
    </PageDialog>
  );
});
