/**
 * The Tricks shelf's contents, and the library entries its pages open as.
 */

import { GORLORN_STUDY } from "./gorlorn";
import { LEGENDS } from "./legends";
import type { CaseStudy, Trick } from "./types";

export const STUDIES: readonly CaseStudy[] = [GORLORN_STUDY];

export const TRICKS: readonly Trick[] = LEGENDS;

/** Before a case study's id in a library entry, which is otherwise a board's id. */
const STUDY_PREFIX = "study:";

/** The library entry that opens `study`'s page. */
export function studyEntry(study: CaseStudy): string {
  return `${STUDY_PREFIX}${study.id}`;
}

/** The case study a library entry opens, if it is one's. */
export function studyByEntry(entry: string): CaseStudy | undefined {
  return entry.startsWith(STUDY_PREFIX)
    ? STUDIES.find((study) => study.id === entry.slice(STUDY_PREFIX.length))
    : undefined;
}
