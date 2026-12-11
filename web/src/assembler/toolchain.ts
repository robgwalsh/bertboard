/**
 * Runs cc65's assembler and linker, compiled to WebAssembly for WASI
 * (`scripts/build-cc65-wasm.sh`), over a project held in memory.
 */
import {
  ConsoleStdout,
  Directory,
  File,
  type Inode,
  OpenFile,
  PreopenDirectory,
  WASI,
  WASIProcExit,
} from "@bjorn3/browser_wasi_shim";
import { type BuildPlan, type Project, planBuild, stem } from "../project/project";
import { type Diagnostic, parseDiagnostics } from "./diagnostics";

/** ca65 and ld65, compiled. */
export interface Toolchain {
  readonly ca65: WebAssembly.Module;
  readonly ld65: WebAssembly.Module;
}

/** What a build made, and what the tools said. */
export interface BuildResult {
  /** The ROM, if the build succeeded. */
  readonly rom: Uint8Array<ArrayBuffer> | undefined;
  /** The ROM's file name. */
  readonly romName: string;
  /** ld65's debug file, if the build succeeded. */
  readonly debugInfo: string | undefined;
  /** Everything the tools printed, in order. */
  readonly log: string;
  readonly diagnostics: readonly Diagnostic[];
}

interface ToolRun {
  readonly exitCode: number;
  readonly output: string;
}

/** Builds `project` into a ROM, as `ca65 -g` on each unit and then `ld65` would. */
export function build(toolchain: Toolchain, project: Project): BuildResult {
  const planned = planBuild(project);
  if (!planned.ok) {
    return {
      rom: undefined,
      romName: `${project.name}.nes`,
      debugInfo: undefined,
      log: planned.reason,
      diagnostics: [
        { severity: "error", file: undefined, line: undefined, message: planned.reason },
      ],
    };
  }
  const { plan } = planned;
  const root = new PreopenDirectory("/", tree(project.files));
  const debugName = `${stem(plan.output)}.dbg`;
  const logs: string[] = [];
  const finish = (succeeded: boolean): BuildResult => {
    const log = logs.join("");
    const rom = succeeded ? read(root.dir, plan.output) : undefined;
    const debug = succeeded ? read(root.dir, debugName) : undefined;
    return {
      rom,
      romName: plan.output,
      debugInfo: debug === undefined ? undefined : new TextDecoder().decode(debug),
      log,
      diagnostics: parseDiagnostics(log),
    };
  };

  for (const unit of plan.units) {
    const run = runTool("ca65", toolchain.ca65, root, [
      unit,
      "-g",
      "--color",
      "off",
      "-o",
      objectFile(unit),
    ]);
    logs.push(run.output);
    if (run.exitCode !== 0) {
      return finish(false);
    }
  }
  const link = runTool("ld65", toolchain.ld65, root, linkArguments(plan, debugName));
  logs.push(link.output);
  return finish(link.exitCode === 0);
}

function objectFile(unit: string): string {
  return `${unit.slice(0, unit.lastIndexOf(".") === -1 ? unit.length : unit.lastIndexOf("."))}.o`;
}

function linkArguments(plan: BuildPlan, debugName: string): string[] {
  return [
    "-C",
    plan.config,
    "-o",
    plan.output,
    "--dbgfile",
    debugName,
    "--color",
    "off",
    ...plan.units.map(objectFile),
  ];
}

/** The project's files as a directory tree, read-only so the tools cannot change them. */
function tree(files: ReadonlyMap<string, Uint8Array>): Map<string, Inode> {
  const root = new Map<string, Inode>();
  for (const [path, data] of files) {
    const parts = path.split("/");
    const name = parts.pop() ?? path;
    let directory = root;
    for (const part of parts) {
      const existing = directory.get(part);
      if (existing instanceof Directory) {
        directory = existing.contents;
      } else {
        const created = new Directory(new Map());
        directory.set(part, created);
        directory = created.contents;
      }
    }
    directory.set(name, new File(data, { readonly: true }));
  }
  return root;
}

/** A file the tools wrote at the top of the project, if they did. */
function read(directory: Directory, name: string): Uint8Array<ArrayBuffer> | undefined {
  const file = directory.contents.get(name);
  return file instanceof File ? file.data.slice() : undefined;
}

function isStart(value: unknown): value is () => unknown {
  return typeof value === "function";
}

/** Runs one tool to completion, with the project as its file system. */
function runTool(
  name: string,
  module: WebAssembly.Module,
  root: PreopenDirectory,
  args: readonly string[],
): ToolRun {
  const decoder = new TextDecoder();
  let output = "";
  // The tools' standard output and error share one stream, so messages stay in order.
  const console = new ConsoleStdout((bytes) => {
    output += decoder.decode(bytes, { stream: true });
  });
  const wasi = new WASI([name, ...args], [], [new OpenFile(new File([])), console, console, root], {
    debug: false,
  });
  const instance = new WebAssembly.Instance(module, { wasi_snapshot_preview1: wasi.wasiImport });
  const { memory, _start: start } = instance.exports;
  if (!(memory instanceof WebAssembly.Memory) || !isStart(start)) {
    throw new Error(`${name}.wasm is not a WASI program`);
  }
  let exitCode: number;
  try {
    exitCode = wasi.start({ exports: { memory, _start: start } });
  } catch (error) {
    if (!(error instanceof WASIProcExit)) {
      throw error;
    }
    exitCode = error.code;
  }
  return { exitCode, output: output + decoder.decode() };
}
