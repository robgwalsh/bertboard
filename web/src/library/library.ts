/**
 * The user's library: ROMs and projects added from their computer and kept
 * in the browser, so they open again on any visit. Adding copies the files;
 * nothing on disk is watched.
 */
import type { OpenedFile } from "../files";
import type { BuiltinGame } from "../games/catalogue";
import { isSave } from "../loader";
import { expandArchives } from "../project/archive";
import {
  type ProjectFile,
  encodeText,
  isHidden,
  planBuild,
  projectFromFiles,
  stem,
} from "../project/project";
import { romKey } from "../saves";
import type { StateInfo } from "../states";

export type LibraryKind = "rom" | "project";

/** A game in the library, with the files that open it. */
export interface LibraryEntry {
  /** The SHA-256 of the ROM, or of the project's files, so the same game added twice is kept once. */
  readonly id: string;
  readonly name: string;
  readonly kind: LibraryKind;
  /** When it was added, in milliseconds since 1970. */
  readonly added: number;
  /**
   * The ROM and the files beside it that describe it (its `.dbg` and
   * sources), or the project's files; paths keep their folder, so a project
   * opens with its folder's name.
   */
  readonly files: readonly ProjectFile[];
}

/** A game made in this repository, which the library lists beside the user's own. */
export interface MadeGame {
  /** Its folder's name, which no SHA-256 is. */
  readonly id: string;
  readonly name: string;
  readonly kind: "made";
  readonly game: BuiltinGame;
}

/** A game as the library lists it: the user's own, or one made here. */
export type ListedGame = LibraryEntry | MadeGame;

/** A game made here, as the library lists it. */
export function madeGame(game: BuiltinGame): MadeGame {
  return { id: game.id, name: game.title, kind: "made", game };
}

/** The last time an entry was played. */
export interface Play {
  /** In milliseconds since 1970. */
  readonly playedAt: number;
  /**
   * The SHA-256 of the ROM that ran, which its saved states are kept under:
   * a ROM's own id, or the ROM a project built.
   */
  readonly rom: string;
}

/** Files that travel with a ROM: its debug information and what it was built from. */
const COMPANIONS = [".dbg", ".s", ".asm", ".inc", ".mac", ".cfg", ".chr", ".dmc", ".nam"];

function folderOf(path: string): string {
  return path.slice(0, Math.max(path.lastIndexOf("/"), 0));
}

function baseName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

/** The files by the folder they are in. */
function byFolder(files: readonly ProjectFile[]): Map<string, ProjectFile[]> {
  const folders = new Map<string, ProjectFile[]>();
  for (const file of files) {
    const folder = folderOf(file.path);
    const inFolder = folders.get(folder);
    if (inFolder === undefined) {
      folders.set(folder, [file]);
    } else {
      inFolder.push(file);
    }
  }
  return folders;
}

/** Files moved from `folder` to a folder of the same name at the top, so a project is named after its own folder. */
function rooted(folder: string, files: readonly ProjectFile[]): ProjectFile[] {
  if (folder === "") {
    return [...files];
  }
  const root = baseName(folder);
  return files.map((file) => ({ path: root + file.path.slice(folder.length), data: file.data }));
}

function hasExtension(path: string, extensions: readonly string[]): boolean {
  const lower = path.toLowerCase();
  return extensions.some((extension) => lower.endsWith(extension));
}

/** The SHA-256 of a project's files: each path, a 0 byte, then its contents, in path order. */
async function projectKey(files: readonly ProjectFile[]): Promise<string> {
  const parts = [...files]
    .sort((a, b) => a.path.localeCompare(b.path))
    .flatMap((file) => [encodeText(file.path), new Uint8Array(1), file.data]);
  const bytes = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  return romKey(bytes);
}

/**
 * The library entries in what the user picked or dropped (`.zip`s
 * included), folder by folder: one per `.nes`, carrying the files beside it
 * that describe it, and one for each folder without a ROM that builds as a
 * project. Battery saves are left out: the session keeps those itself.
 */
export async function entriesFromFiles(
  opened: readonly OpenedFile[],
  added: number,
): Promise<LibraryEntry[]> {
  const files = (await expandArchives(opened)).filter(
    (file) => !isHidden(file.path) && !isSave(file.path),
  );
  const contents = await Promise.all(
    files.map(async (file) => ({
      path: file.path,
      data: new Uint8Array(await file.file.arrayBuffer()),
    })),
  );
  const entries = new Map<string, LibraryEntry>();
  const folders = [...byFolder(contents)].sort(([a], [b]) => a.localeCompare(b));
  for (const [folder, found] of folders) {
    const inFolder = rooted(folder, found);
    const roms = inFolder.filter((file) => hasExtension(file.path, [".nes"]));
    if (roms.length > 0) {
      const companions = inFolder.filter((file) => hasExtension(file.path, COMPANIONS));
      for (const rom of roms) {
        const id = await romKey(rom.data);
        entries.set(id, {
          id,
          name: stem(rom.path),
          kind: "rom",
          added,
          files: [rom, ...companions],
        });
      }
      continue;
    }
    const project = projectFromFiles("project", inFolder);
    if (planBuild(project).ok) {
      const id = await projectKey(inFolder);
      entries.set(id, { id, name: project.name, kind: "project", added, files: inFolder });
    }
  }
  return [...entries.values()];
}

/** The files of an entry, ready to open as if the user had dropped them. */
export function entryFiles(entry: LibraryEntry): OpenedFile[] {
  return entry.files.map(({ path, data }) => {
    const file = new File([new Uint8Array(data)], path.slice(path.lastIndexOf("/") + 1));
    return { file, path, size: file.size };
  });
}

/** An entry's total size in bytes. */
export function entrySize(entry: LibraryEntry): number {
  return entry.files.reduce((size, file) => size + file.data.length, 0);
}

/** The entries whose names contain `filter`, ignoring case and the spaces around it; all of them for an empty filter. */
export function filterEntries(
  entries: readonly ListedGame[],
  filter: string,
): readonly ListedGame[] {
  const wanted = filter.trim().toLocaleLowerCase();
  return wanted === ""
    ? entries
    : entries.filter((entry) => entry.name.toLocaleLowerCase().includes(wanted));
}

/**
 * When an entry was last played: when it last ran, or when the newest of
 * its saved `states` (newest first) was saved, whichever is later, as states
 * were kept before plays were. Undefined if it has not been played.
 */
export function lastPlayed(
  play: Play | undefined,
  states: readonly StateInfo[],
): number | undefined {
  const times = [play?.playedAt, states[0]?.savedAt].filter((time) => time !== undefined);
  return times.length === 0 ? undefined : Math.max(...times);
}

/** `entries` with the last played first, and those `playedAt` has no time for after them, in the order they came. */
export function byLastPlayed(
  entries: readonly ListedGame[],
  playedAt: (entry: ListedGame) => number | undefined,
): readonly ListedGame[] {
  const times = new Map(entries.map((entry) => [entry, playedAt(entry) ?? 0]));
  return [...entries].sort((a, b) => (times.get(b) ?? 0) - (times.get(a) ?? 0));
}

/** Whether a value read back from storage is a play this version can use. */
export function isPlay(value: unknown): value is Play {
  return (
    typeof value === "object" &&
    value !== null &&
    "playedAt" in value &&
    typeof value.playedAt === "number" &&
    "rom" in value &&
    typeof value.rom === "string"
  );
}

/** Whether a value read back from storage is an entry this version can use. */
export function isLibraryEntry(value: unknown): value is LibraryEntry {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  return (
    "id" in value &&
    typeof value.id === "string" &&
    "name" in value &&
    typeof value.name === "string" &&
    "kind" in value &&
    (value.kind === "rom" || value.kind === "project") &&
    "added" in value &&
    typeof value.added === "number" &&
    "files" in value &&
    Array.isArray(value.files) &&
    value.files.every(
      (file: unknown) =>
        typeof file === "object" &&
        file !== null &&
        "path" in file &&
        typeof file.path === "string" &&
        "data" in file &&
        file.data instanceof Uint8Array,
    )
  );
}
