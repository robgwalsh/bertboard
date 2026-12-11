/**
 * The games made in this repository, in its `games/` folder, bundled with
 * the app. Each is a folder of ca65 sources, an ld65 config and its tiles,
 * with a `game.json` describing it and a `screenshot.png`; it opens as a
 * project, so it is built here and its source can be read and changed.
 */
import type { OpenedFile } from "../files";

/** What `game.json` says about a game. */
export interface GameManifest {
  readonly title: string;
  readonly description: string;
  readonly controls: string;
}

/** A file of a game's project: its path, starting with the game's folder, and where to fetch it. */
export interface GameFile {
  readonly path: string;
  readonly url: string;
}

export interface BuiltinGame extends GameManifest {
  /** Its folder's name. */
  readonly id: string;
  /** Where its screenshot is, if it has one. */
  readonly screenshot: string | undefined;
  readonly files: readonly GameFile[];
}

/** Fetches a file's bytes. */
export type ByteLoader = (url: string) => Promise<Uint8Array>;

/**
 * Reads a `game.json`.
 *
 * @throws Error if it is not JSON with a string title, description and controls
 */
export function parseManifest(text: string): GameManifest {
  const value: unknown = JSON.parse(text);
  if (
    typeof value === "object" &&
    value !== null &&
    "title" in value &&
    typeof value.title === "string" &&
    "description" in value &&
    typeof value.description === "string" &&
    "controls" in value &&
    typeof value.controls === "string"
  ) {
    return { title: value.title, description: value.description, controls: value.controls };
  }
  throw new Error("game.json needs a title, a description and controls, each a string");
}

/** The folder and file name at the end of a path: `games/gorlorn/gorlorn.s` gives `gorlorn` and `gorlorn.s`. */
function placeOf(path: string): { folder: string; name: string } {
  const parts = path.split("/");
  return { folder: parts.at(-2) ?? "", name: parts.at(-1) ?? "" };
}

/**
 * The games described by the manifests, by title, with their screenshots and
 * files. Each record maps a path ending in `<game>/<file>` to a manifest's
 * text or a URL.
 */
export function catalogue(
  manifests: Readonly<Record<string, string>>,
  screenshots: Readonly<Record<string, string>>,
  files: Readonly<Record<string, string>>,
): BuiltinGame[] {
  const inFolder = (record: Readonly<Record<string, string>>, id: string) =>
    Object.entries(record).filter(([path]) => placeOf(path).folder === id);
  return Object.entries(manifests)
    .map(([path, text]) => {
      const id = placeOf(path).folder;
      return {
        id,
        ...parseManifest(text),
        screenshot: inFolder(screenshots, id)[0]?.[1],
        files: inFolder(files, id)
          .map(([filePath, url]) => ({ path: `${id}/${placeOf(filePath).name}`, url }))
          .sort((a, b) => a.path.localeCompare(b.path)),
      };
    })
    .sort((a, b) => a.title.localeCompare(b.title));
}

/** The games in the repository's `games/` folder. */
export const GAMES: readonly BuiltinGame[] = catalogue(
  import.meta.glob<string>("../../../games/*/game.json", {
    query: "?raw",
    import: "default",
    eager: true,
  }),
  import.meta.glob<string>("../../../games/*/screenshot.png", {
    query: "?url",
    import: "default",
    eager: true,
  }),
  import.meta.glob<string>("../../../games/*/*.{s,inc,cfg,chr,nam}", {
    query: "?url",
    import: "default",
    eager: true,
  }),
);

/** Fetches a file's bytes over HTTP. */
export async function fetchBytes(url: string): Promise<Uint8Array> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${url}: ${String(response.status)} ${response.statusText}`);
  }
  return new Uint8Array(await response.arrayBuffer());
}

/** A game's files, fetched with `load`, ready to open as a project. */
export async function gameFiles(game: BuiltinGame, load: ByteLoader): Promise<OpenedFile[]> {
  return Promise.all(
    game.files.map(async ({ path, url }) => {
      const data = new Uint8Array(await load(url));
      const file = new File([data], placeOf(path).name);
      return { file, path, size: file.size };
    }),
  );
}
