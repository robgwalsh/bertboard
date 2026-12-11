import type { SourceFile } from "../emulator";
import { resolvePath } from "../project/project";

/**
 * Links the program's source files, as its debug information names them, to
 * the documents the code panel shows: a project's files, or the sources
 * opened with a ROM.
 */
export interface SourceLinks {
  /** The document showing the program's source file `file`, if one does. */
  pathOf(file: number): string | undefined;
  /** The program's source file a document is, if it is one. */
  fileOf(path: string): number | undefined;
}

export function linkSources(files: readonly SourceFile[], paths: readonly string[]): SourceLinks {
  const resolved = files.map((file) => resolvePath(file.name, paths));
  return {
    pathOf: (file) => resolved[file],
    fileOf: (path) => {
      const file = resolved.indexOf(path);
      return file === -1 ? undefined : file;
    },
  };
}
