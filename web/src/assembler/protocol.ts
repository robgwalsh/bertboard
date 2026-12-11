import type { Project } from "../project/project";
import type { BuildResult } from "./toolchain";

/** A message to the assembler worker. */
export type AssemblerRequest =
  /** Where to fetch ca65 and ld65 from. Sent once, first. */
  | { readonly kind: "load"; readonly ca65: string; readonly ld65: string }
  | { readonly kind: "build"; readonly id: number; readonly project: Project };

/** The worker's answer to a build request. */
export type AssemblerReply =
  | { readonly id: number; readonly ok: true; readonly result: BuildResult }
  | { readonly id: number; readonly ok: false; readonly error: string };
