/**
 * Picks the program out of what the user opened: a ROM, the ld65 debug file
 * that describes it, and the source files that debug file names.
 */

/** A file the user opened, with its path inside any folder they dropped. */
export interface NamedFile {
  /** The path inside the dropped folder, with `/` separators, or just the name. */
  readonly path: string;
  readonly size: number;
}

/** A source file a program's debug information asks for. */
export interface NeededSource {
  readonly name: string;
  readonly size: number;
  readonly hasLines: boolean;
}

/** The files that make up a program. */
export interface ProgramFiles<F extends NamedFile> {
  readonly rom: F;
  readonly debug: F | undefined;
}

/** Where each needed source was found, and what was wrong. */
export interface SourceMatch<F extends NamedFile> {
  /** The file for each needed source, by its index, if found. */
  readonly found: readonly (F | undefined)[];
  /** Sources the program has lines from that were not among the files. */
  readonly missing: readonly string[];
  /** Sources found with a different size from when the ROM was built. */
  readonly stale: readonly string[];
}

function baseName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

function stem(path: string): string {
  const name = baseName(path);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

function hasExtension(path: string, extension: string): boolean {
  return path.toLowerCase().endsWith(extension);
}

/**
 * Chooses the ROM and its debug file. With several ROMs, one with a debug
 * file of the same name wins, then the first by path. Returns `undefined` if
 * there is no `.nes` file.
 */
export function pickProgram<F extends NamedFile>(files: readonly F[]): ProgramFiles<F> | undefined {
  const byPath = [...files].sort((a, b) => a.path.localeCompare(b.path));
  const roms = byPath.filter((file) => hasExtension(file.path, ".nes"));
  const debugs = byPath.filter((file) => hasExtension(file.path, ".dbg"));
  const debugFor = (rom: F): F | undefined =>
    debugs.find((debug) => stem(debug.path) === stem(rom.path));
  const rom = roms.find((candidate) => debugFor(candidate) !== undefined) ?? roms[0];
  if (rom === undefined) {
    return undefined;
  }
  return { rom, debug: debugFor(rom) ?? (debugs.length === 1 ? debugs[0] : undefined) };
}

/** Whether `path` is a battery save: a `.sav` file, the RAM byte for byte. */
export function isSave(path: string): boolean {
  return hasExtension(path, ".sav");
}

/**
 * Chooses a battery save among the opened files: the `.sav` named after
 * `rom` if there is one, else the only `.sav`.
 */
export function pickSave<F extends NamedFile>(
  files: readonly F[],
  rom: F | undefined,
): F | undefined {
  const saves = files.filter((file) => isSave(file.path));
  const named =
    rom === undefined ? undefined : saves.find((save) => stem(save.path) === stem(rom.path));
  return named ?? (saves.length === 1 ? saves[0] : undefined);
}

/**
 * Finds the source files a debug file names among the opened files. A file
 * whose path ends with the needed name wins over one that only shares its
 * base name.
 */
export function matchSources<F extends NamedFile>(
  needed: readonly NeededSource[],
  files: readonly F[],
): SourceMatch<F> {
  const missing: string[] = [];
  const stale: string[] = [];
  const found = needed.map((source) => {
    if (!source.hasLines) {
      return undefined;
    }
    const wanted = source.name.replaceAll("\\", "/");
    const file =
      files.find(
        (candidate) => candidate.path === wanted || candidate.path.endsWith(`/${wanted}`),
      ) ?? files.find((candidate) => baseName(candidate.path) === baseName(wanted));
    if (file === undefined) {
      missing.push(source.name);
    } else if (file.size !== source.size) {
      stale.push(source.name);
    }
    return file;
  });
  return { found, missing, stale };
}
