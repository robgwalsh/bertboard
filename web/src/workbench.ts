import type { Assembler } from "./assembler/assembler";
import type { BuildResult } from "./assembler/toolchain";
import type { OpenedFile } from "./files";
import { isSave } from "./loader";
import { expandArchives } from "./project/archive";
import type { ProjectStore } from "./project/browser-store";
import {
  type Project,
  decodeText,
  encodeText,
  isAssembly,
  isHidden,
  isText,
  planBuild,
  projectFromFiles,
  stem,
} from "./project/project";
import { type Template, templateProject } from "./project/template";
import type { Session } from "./session";

/** One of the project's files, as the file list shows it. */
export interface ProjectEntry {
  readonly path: string;
  /** Whether the editor can open it: sources and configs, not tiles or samples. */
  readonly editable: boolean;
  /** Its size in bytes when the project was opened. */
  readonly size: number;
}

/** The project being edited. Its files' contents come from {@link Workbench.text}. */
export interface OpenProject {
  /** Different for every project opened, so views can start afresh. */
  readonly id: number;
  readonly name: string;
  /** Its files, sorted by path. */
  readonly files: readonly ProjectEntry[];
}

export type BuildStatus = "building" | "built" | "failed";

export interface WorkbenchState {
  readonly project: OpenProject | undefined;
  /** How the latest build is going; undefined before the first. */
  readonly status: BuildStatus | undefined;
  /** What the latest finished build made and said. */
  readonly result: BuildResult | undefined;
  /** The name of the project kept in this browser, which {@link Workbench.resume} reopens. */
  readonly saved: string | undefined;
  /** Why the project could not be kept in this browser, if it could not. */
  readonly storageError: string | undefined;
}

const INITIAL: WorkbenchState = {
  project: undefined,
  status: undefined,
  result: undefined,
  saved: undefined,
  storageError: undefined,
};

/** How long after the last edit the project is saved. */
export const SAVE_DELAY_MS = 500;

/**
 * Edits and builds a project: the source of a program, assembled with ca65
 * and ld65 and run in the session. Keeps the project in the browser as it
 * changes. React reads its state with `useSyncExternalStore`, as with the
 * session.
 */
export class Workbench {
  readonly #session: Session;
  readonly #assembler: Assembler;
  readonly #store: ProjectStore;
  readonly #listeners = new Set<() => void>();
  #state = INITIAL;
  #name = "";
  #files = new Map<string, Uint8Array>();
  /** The project kept in the browser when the page opened. */
  #kept: Project | undefined;
  #nextProjectId = 1;
  /** Counts builds started, so a build overtaken by a newer one is dropped. */
  #builds = 0;
  #saveTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(session: Session, assembler: Assembler, store: ProjectStore) {
    this.#session = session;
    this.#assembler = assembler;
    this.#store = store;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  readonly getState = (): WorkbenchState => this.#state;

  /** Looks for a project kept in this browser by an earlier visit. */
  async restore(): Promise<void> {
    try {
      this.#kept = await this.#store.load();
      this.#update({ saved: this.#kept?.name });
    } catch (error) {
      this.#update({ storageError: errorMessage(error) });
    }
  }

  /**
   * Opens what the user picked or dropped. Sources that can be built (or
   * sources without a ROM) open as a project, built and run at once;
   * anything else goes to the session as a ROM. A `.zip` opens as the
   * folder it holds.
   */
  async open(opened: readonly OpenedFile[]): Promise<void> {
    void this.#session.openAudio();
    let files: OpenedFile[];
    try {
      files = await expandArchives(opened);
    } catch (error) {
      this.#session.reportError(errorMessage(error));
      return;
    }
    const visible = files.filter((file) => !isHidden(file.path));
    if (visible.length > 0 && visible.every((file) => isSave(file.path))) {
      // A battery save belongs to the game running, whatever is being edited.
      await this.#session.open(visible);
      return;
    }
    const contents = await Promise.all(
      visible.map(async (file) => ({
        path: file.path,
        data: new Uint8Array(await file.file.arrayBuffer()),
      })),
    );
    const [first] = visible;
    const project = projectFromFiles(first === undefined ? "project" : stem(first.path), contents);
    const hasRom = visible.some((file) => file.path.toLowerCase().endsWith(".nes"));
    const hasSource = [...project.files.keys()].some(isAssembly);
    if (planBuild(project).ok || (hasSource && !hasRom)) {
      await this.#start(project);
    } else {
      this.#putAway();
      await this.#session.open(files);
    }
  }

  /** Starts a new project from a template. */
  async create(template: Template): Promise<void> {
    void this.#session.openAudio();
    await this.#start(templateProject(template));
  }

  /** Reopens the project kept in this browser. */
  async resume(): Promise<void> {
    void this.#session.openAudio();
    if (this.#kept !== undefined) {
      await this.#start(this.#kept);
    }
  }

  /** A file's text as it is now, edits included; undefined for a binary file. */
  text(path: string): string | undefined {
    const data = this.#files.get(path);
    return data === undefined || !isText(path) ? undefined : decodeText(data);
  }

  /** Replaces a file's text, and saves the project soon after. */
  edit(path: string, text: string): void {
    if (!this.#files.has(path) || !isText(path)) {
      return;
    }
    this.#files.set(path, encodeText(text));
    this.#scheduleSave();
  }

  /**
   * Builds the project and, if it builds, runs it. Call it from a user's
   * action, as the session's sound may start with it.
   */
  async build(): Promise<void> {
    if (this.#state.project === undefined) {
      return;
    }
    void this.#session.openAudio();
    const build = ++this.#builds;
    const project = this.#snapshot();
    this.#update({ status: "building" });
    let result: BuildResult;
    try {
      result = await this.#assembler.build(project);
    } catch (error) {
      const message = `The assembler failed: ${errorMessage(error)}`;
      result = {
        rom: undefined,
        romName: `${project.name}.nes`,
        debugInfo: undefined,
        log: message,
        diagnostics: [{ severity: "error", file: undefined, line: undefined, message }],
      };
    }
    if (build !== this.#builds) {
      return;
    }
    const { rom, debugInfo } = result;
    this.#update({ status: rom === undefined ? "failed" : "built", result });
    if (rom !== undefined && debugInfo !== undefined) {
      await this.#session.run({
        romName: result.romName,
        rom,
        debugInfo,
        sources: textsOf(project),
      });
    }
  }

  /** Saves the project at once if an edit is waiting to be saved: the page may be going away. */
  async flushSave(): Promise<void> {
    if (this.#saveTimer !== undefined) {
      await this.#save();
    }
  }

  /**
   * Closes whatever is open, the project and the program running in the
   * session, saving the project's last edits first. It stays kept in the
   * browser.
   */
  async close(): Promise<void> {
    await this.flushSave();
    this.#putAway();
    this.#session.close();
  }

  /** Stops saving: the page is going away. */
  dispose(): void {
    clearTimeout(this.#saveTimer);
    this.#saveTimer = undefined;
  }

  async #start(project: Project): Promise<void> {
    this.#name = project.name;
    this.#files = new Map(project.files);
    this.#builds++;
    const files = [...project.files]
      .map(([path, data]) => ({ path, editable: isText(path), size: data.length }))
      .sort((a, b) => a.path.localeCompare(b.path));
    this.#update({
      ...INITIAL,
      saved: this.#state.saved,
      project: { id: this.#nextProjectId++, name: project.name, files },
    });
    await this.#save();
    await this.build();
  }

  /** Puts the project away, when a ROM is opened instead or it is closed. */
  #putAway(): void {
    clearTimeout(this.#saveTimer);
    this.#saveTimer = undefined;
    this.#builds++;
    this.#name = "";
    this.#files = new Map();
    this.#update({ ...INITIAL, saved: this.#state.saved, storageError: this.#state.storageError });
  }

  #snapshot(): Project {
    return { name: this.#name, files: new Map(this.#files) };
  }

  #scheduleSave(): void {
    clearTimeout(this.#saveTimer);
    this.#saveTimer = setTimeout(() => {
      void this.#save();
    }, SAVE_DELAY_MS);
  }

  async #save(): Promise<void> {
    clearTimeout(this.#saveTimer);
    this.#saveTimer = undefined;
    const project = this.#snapshot();
    try {
      await this.#store.save(project);
      this.#kept = project;
      this.#update({ saved: project.name, storageError: undefined });
    } catch (error) {
      this.#update({ storageError: errorMessage(error) });
    }
  }

  #update(changes: Partial<WorkbenchState>): void {
    this.#state = { ...this.#state, ...changes };
    for (const listener of this.#listeners) {
      listener();
    }
  }
}

/** The project's text files, decoded: the sources the debug information names. */
function textsOf(project: Project): Map<string, string> {
  return new Map(
    [...project.files]
      .filter(([path]) => isText(path))
      .map(([path, data]): [string, string] => [path, decodeText(data)]),
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
