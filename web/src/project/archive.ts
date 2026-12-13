/**
 * `.zip` files: opened as the folder they hold, a project or a ROM with its
 * sources, as someone packed it; and packed, to download several files as one.
 */
import { type ZippableFile, unzipSync, zipSync } from "fflate";
import type { OpenedFile } from "../files";

function isArchive(file: OpenedFile): boolean {
  return file.path.toLowerCase().endsWith(".zip");
}

/** Folders, and the resource forks macOS adds to the archives it makes, are not files. */
function isFileEntry(path: string): boolean {
  return !path.endsWith("/") && !path.startsWith("__MACOSX/");
}

async function expand(archive: OpenedFile): Promise<OpenedFile[]> {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(new Uint8Array(await archive.file.arrayBuffer()));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`${archive.path} could not be read as a .zip file: ${reason}`, {
      cause: error,
    });
  }
  return Object.entries(entries)
    .filter(([path]) => isFileEntry(path))
    .map(([path, data]) => {
      const file = new File([new Uint8Array(data)], path.slice(path.lastIndexOf("/") + 1));
      return { file, path, size: file.size };
    });
}

/**
 * `files` with every `.zip` among them replaced by the files inside it, so
 * an archive opens as the folder it holds would.
 */
export async function expandArchives(files: readonly OpenedFile[]): Promise<OpenedFile[]> {
  const expanded = await Promise.all(
    files.map((file) => (isArchive(file) ? expand(file) : Promise.resolve([file]))),
  );
  return expanded.flat();
}

/** A file to pack into an archive. */
export interface ArchiveEntry {
  readonly path: string;
  readonly data: Uint8Array;
  /** When it was last changed, in milliseconds since 1970; undefined dates it now. */
  readonly modified: number | undefined;
}

/** A `.zip` of `entries`. */
export function packArchive(entries: readonly ArchiveEntry[]): Uint8Array<ArrayBuffer> {
  return zipSync(
    Object.fromEntries(
      entries.map(({ path, data, modified }): [string, ZippableFile] => [
        path,
        modified === undefined ? data : [data, { mtime: modified }],
      ]),
    ),
  );
}
