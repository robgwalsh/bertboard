import type { Diagnostic } from "../assembler/diagnostics";
import type { BuildResult } from "../assembler/toolchain";
import { isAssembly, resolvePath, stem } from "../project/project";
import type { BuildStatus, ProjectEntry } from "../workbench";

/** A diagnostic, with the project file it is about, if it is about one. */
export interface PlacedDiagnostic extends Diagnostic {
  readonly path: string | undefined;
}

/**
 * The file to show first: the source named after the linker config (the
 * book's `megablast.s`), or else the first source, or else the first text file.
 */
export function mainFile(files: readonly ProjectEntry[]): string | undefined {
  const editable = files.filter((file) => file.editable).map((file) => file.path);
  const sources = editable.filter(isAssembly);
  const configs = editable.filter((path) => path.toLowerCase().endsWith(".cfg"));
  return (
    sources.find((path) => configs.some((config) => stem(config) === stem(path))) ??
    sources[0] ??
    editable[0]
  );
}

/** Finds the project file each diagnostic names. */
export function placeDiagnostics(
  diagnostics: readonly Diagnostic[],
  files: readonly ProjectEntry[],
): PlacedDiagnostic[] {
  const paths = files.map((file) => file.path);
  return diagnostics.map((diagnostic) => ({
    ...diagnostic,
    path: diagnostic.file === undefined ? undefined : resolvePath(diagnostic.file, paths),
  }));
}

function plural(count: number, noun: string): string {
  return `${String(count)} ${noun}${count === 1 ? "" : "s"}`;
}

/**
 * What there is to say about the latest build: that it is running, or that
 * it failed and how badly. A good build says nothing, as the game running
 * says it; its warnings are in the problems list.
 */
export function buildNotice(
  status: BuildStatus | undefined,
  result: BuildResult | undefined,
): string | undefined {
  if (status === "building") {
    return "Building…";
  }
  if (result === undefined || result.rom !== undefined) {
    return undefined;
  }
  const errors = result.diagnostics.filter((diagnostic) => diagnostic.severity === "error");
  return `Build failed: ${plural(Math.max(errors.length, 1), "error")}.`;
}

/** How many errors and warnings the latest build reported in a file. */
export interface ProblemCount {
  readonly errors: number;
  readonly warnings: number;
}

/** The errors and warnings in each file, for the file list; notes are not counted. */
export function problemsByFile(
  diagnostics: readonly PlacedDiagnostic[],
): ReadonlyMap<string, ProblemCount> {
  const counts = new Map<string, ProblemCount>();
  for (const { path, severity } of diagnostics) {
    if (path === undefined || severity === "note") {
      continue;
    }
    const { errors, warnings } = counts.get(path) ?? { errors: 0, warnings: 0 };
    counts.set(
      path,
      severity === "error" ? { errors: errors + 1, warnings } : { errors, warnings: warnings + 1 },
    );
  }
  return counts;
}
