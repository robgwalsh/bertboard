import type { NamedFile } from "./loader";

/** A file the user opened or dropped, with its path inside any dropped folder. */
export interface OpenedFile extends NamedFile {
  readonly file: File;
}

/** Files from an `<input type="file">`, keeping folder paths when a folder was picked. */
export function filesFromInput(list: FileList): OpenedFile[] {
  return Array.from(list, (file) => ({
    file,
    path: file.webkitRelativePath === "" ? file.name : file.webkitRelativePath,
    size: file.size,
  }));
}

/** Files from a drop, walking into any dropped folders. */
export async function filesFromDrop(transfer: DataTransfer): Promise<OpenedFile[]> {
  const entries = Array.from(transfer.items)
    .map((item) => item.webkitGetAsEntry())
    .filter((entry) => entry !== null);
  if (entries.length === 0) {
    return Array.from(transfer.files, (file) => ({ file, path: file.name, size: file.size }));
  }
  const nested = await Promise.all(entries.map((entry) => walk(entry, "")));
  return nested.flat();
}

async function walk(entry: FileSystemEntry, parent: string): Promise<OpenedFile[]> {
  const path = parent === "" ? entry.name : `${parent}/${entry.name}`;
  if (isFile(entry)) {
    const file = await new Promise<File>((resolve, reject) => {
      entry.file(resolve, reject);
    });
    return [{ file, path, size: file.size }];
  }
  if (isDirectory(entry)) {
    const children = await readAll(entry.createReader());
    const nested = await Promise.all(children.map((child) => walk(child, path)));
    return nested.flat();
  }
  return [];
}

/** Reads a whole directory: each `readEntries` call returns one batch, and an empty one at the end. */
async function readAll(reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> {
  const entries: FileSystemEntry[] = [];
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => {
      reader.readEntries(resolve, reject);
    });
    if (batch.length === 0) {
      return entries;
    }
    entries.push(...batch);
  }
}

function isFile(entry: FileSystemEntry): entry is FileSystemFileEntry {
  return entry.isFile;
}

function isDirectory(entry: FileSystemEntry): entry is FileSystemDirectoryEntry {
  return entry.isDirectory;
}
