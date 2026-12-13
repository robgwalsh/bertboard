/** What Tricks holds: the case studies, and the tricks games are known for. */

import { GORLORN_STUDY } from "./gorlorn";
import { LEGENDS } from "./legends";
import type { CaseStudy, Trick } from "./types";

export const STUDIES: readonly CaseStudy[] = [GORLORN_STUDY];

export const TRICKS: readonly Trick[] = LEGENDS;
