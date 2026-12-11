/**
 * A program's source as a project: its files, and how ca65 and ld65 turn
 * them into a ROM.
 */

/** A program's source: its files by path, relative to the project's folder, with `/` separators. */
export interface Project {
  readonly name: string;
  readonly files: ReadonlyMap<string, Uint8Array>;
}

/** How to build a project. */
export interface BuildPlan {
  /** The assembly units: the sources no other source includes. ca65 assembles each. */
  readonly units: readonly string[];
  /** ld65's memory map. */
  readonly config: string;
  /** The ROM's file name. */
  readonly output: string;
}

/** A plan, or why there can be none. */
export type PlanResult =
  { readonly ok: true; readonly plan: BuildPlan } | { readonly ok: false; readonly reason: string };

const SOURCE_EXTENSIONS = [".s", ".asm"];
const TEXT_EXTENSIONS = [...SOURCE_EXTENSIONS, ".inc", ".cfg", ".h", ".mac", ".txt", ".md"];
/** What the tools write. A project's own copies are stale, so they are left out. */
const OUTPUT_EXTENSIONS = [".o", ".nes", ".dbg", ".map.txt", ".labels.txt"];

function hasExtension(path: string, extensions: readonly string[]): boolean {
  const lower = path.toLowerCase();
  return extensions.some((extension) => lower.endsWith(extension));
}

function directoryOf(path: string): string {
  return path.slice(0, path.lastIndexOf("/") + 1);
}

/** `path` without its extension. */
export function stem(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

/** Whether the editor can show `path` as text. */
export function isText(path: string): boolean {
  return hasExtension(path, TEXT_EXTENSIONS);
}

/** Whether `path` is assembly source, as opposed to a linker config or other text. */
export function isAssembly(path: string): boolean {
  return hasExtension(path, [...SOURCE_EXTENSIONS, ".inc", ".mac"]);
}

const decoder = new TextDecoder();
const encoder = new TextEncoder();

export function decodeText(bytes: Uint8Array): string {
  return decoder.decode(bytes);
}

export function encodeText(text: string): Uint8Array {
  return encoder.encode(text);
}

/** Collapses `.` and `..` segments in a `/`-separated path. */
function normalize(path: string): string {
  const parts: string[] = [];
  for (const part of path.split("/")) {
    if (part === "..") {
      parts.pop();
    } else if (part !== "." && part !== "") {
      parts.push(part);
    }
  }
  return parts.join("/");
}

/** Every `.include` in an assembly source, by the name it was written with. */
export function includesOf(text: string): string[] {
  return Array.from(text.matchAll(/^[ \t]*\.include[ \t]+"([^"]+)"/gim), (match) => match[1] ?? "");
}

/**
 * Works out how to build `project`: ca65 assembles every source that no other
 * source includes, and ld65 links them with the project's one linker config,
 * or the config named after the only unit when there are several.
 */
export function planBuild(project: Project): PlanResult {
  const paths = [...project.files.keys()].sort((a, b) => a.localeCompare(b));
  const sources = paths.filter((path) => hasExtension(path, SOURCE_EXTENSIONS));
  const included = new Set<string>();
  for (const path of sources) {
    const text = decodeText(project.files.get(path) ?? new Uint8Array());
    for (const name of includesOf(text)) {
      // ca65 looks for an include beside the including file, then in the
      // directory it runs in: the project's.
      included.add(normalize(directoryOf(path) + name));
      included.add(normalize(name));
    }
  }
  const units = sources.filter((path) => !included.has(path));
  if (units.length === 0) {
    return { ok: false, reason: "The project has no assembly source (.s or .asm)." };
  }

  const configs = paths.filter((path) => hasExtension(path, [".cfg"]));
  const config =
    configs.length === 1
      ? configs[0]
      : configs.find((path) => units.some((unit) => stem(unit) === stem(path)));
  if (config === undefined) {
    return {
      ok: false,
      reason:
        configs.length === 0
          ? "The project has no linker config (.cfg) for ld65."
          : `The project has several linker configs (${configs.join(", ")}), and none is named after its source.`,
    };
  }
  const [only] = units;
  const output = `${stem(units.length === 1 && only !== undefined ? only : config)}.nes`;
  return { ok: true, plan: { units, config, output } };
}

/**
 * Which of `paths` a file the tools name is: the same path, or failing that
 * the only one with the same name.
 */
export function resolvePath(name: string, paths: readonly string[]): string | undefined {
  const wanted = normalize(name.replaceAll("\\", "/"));
  if (paths.includes(wanted)) {
    return wanted;
  }
  const base = wanted.slice(wanted.lastIndexOf("/") + 1);
  const matches = paths.filter((path) => path.slice(path.lastIndexOf("/") + 1) === base);
  return matches.length === 1 ? matches[0] : undefined;
}

/** Whether `path` is in a hidden folder, such as `.git`, or is a hidden file. */
export function isHidden(path: string): boolean {
  return path.split("/").some((part) => part.startsWith("."));
}

/** A file to make a project from. */
export interface ProjectFile {
  /** The path, with `/` separators, inside any folder it was opened from. */
  readonly path: string;
  readonly data: Uint8Array;
}

/**
 * Makes a project from opened files. A folder they share becomes the
 * project's name and is taken off their paths; hidden files and folders
 * (such as `.git`) and the tools' own output are left out.
 */
export function projectFromFiles(fallbackName: string, files: readonly ProjectFile[]): Project {
  const visible = files.filter((file) => !isHidden(file.path));
  const [first] = visible;
  const top =
    first?.path.includes("/") === true ? first.path.slice(0, first.path.indexOf("/") + 1) : "";
  const shared = top !== "" && visible.every((file) => file.path.startsWith(top));
  const name = shared ? top.slice(0, -1) : fallbackName;
  const entries = visible
    .filter((file) => !hasExtension(file.path, OUTPUT_EXTENSIONS))
    .map((file): [string, Uint8Array] => [
      shared ? file.path.slice(top.length) : file.path,
      file.data,
    ]);
  return { name, files: new Map(entries) };
}
