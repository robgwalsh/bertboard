/**
 * Keeps the project being edited in the browser's IndexedDB, so edits
 * survive closing the page.
 */
import { STORES, openDatabase, request } from "../browser-database";
import type { Project } from "./project";

/** Where the project being edited is kept between visits. */
export interface ProjectStore {
  /** The project kept last, if any. */
  load(): Promise<Project | undefined>;
  save(project: Project): Promise<void>;
}

/** Only one project is kept: the one being edited. */
const CURRENT = "current";

/** The stored form of a project. */
interface StoredProject {
  readonly name: string;
  readonly files: readonly (readonly [string, Uint8Array])[];
}

function isStoredProject(value: unknown): value is StoredProject {
  if (typeof value !== "object" || value === null || !("name" in value) || !("files" in value)) {
    return false;
  }
  const { name, files } = value;
  return (
    typeof name === "string" &&
    Array.isArray(files) &&
    files.every(
      (entry: unknown) =>
        Array.isArray(entry) &&
        entry.length === 2 &&
        typeof entry[0] === "string" &&
        entry[1] instanceof Uint8Array,
    )
  );
}

/** A store in `factory`'s IndexedDB: `indexedDB` in the browser. */
export function indexedDbStore(factory: IDBFactory): ProjectStore {
  let database: Promise<IDBDatabase> | undefined;
  const projects = async (mode: IDBTransactionMode): Promise<IDBObjectStore> => {
    database ??= openDatabase(factory);
    return (await database).transaction(STORES.projects, mode).objectStore(STORES.projects);
  };
  return {
    async load() {
      const stored: unknown = await request((await projects("readonly")).get(CURRENT));
      if (!isStoredProject(stored)) {
        return undefined;
      }
      return { name: stored.name, files: new Map(stored.files) };
    },
    async save(project) {
      const stored: StoredProject = { name: project.name, files: [...project.files] };
      await request((await projects("readwrite")).put(stored, CURRENT));
    },
  };
}
