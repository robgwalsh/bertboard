import type { Project } from "../project/project";
import type { AssemblerReply, AssemblerRequest } from "./protocol";
import { type BuildResult, type Toolchain, build } from "./toolchain";

/** Builds projects into ROMs. */
export interface Assembler {
  build(project: Project): Promise<BuildResult>;
}

/** An assembler that runs on the calling thread, for tests. */
export function directAssembler(toolchain: Toolchain): Assembler {
  return {
    build: (project) => Promise.resolve(build(toolchain, project)),
  };
}

interface Pending {
  readonly resolve: (result: BuildResult) => void;
  readonly reject: (error: Error) => void;
}

/** An assembler that runs ca65 and ld65 in a Web Worker. */
export class WorkerAssembler implements Assembler {
  readonly #worker: Worker;
  readonly #pending = new Map<number, Pending>();
  #nextId = 0;

  /** Starts the worker, which fetches ca65 and ld65 from the URLs given. */
  constructor(urls: { readonly ca65: string; readonly ld65: string }) {
    this.#worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    this.#worker.addEventListener("message", (event: MessageEvent<AssemblerReply>) => {
      const reply = event.data;
      const pending = this.#pending.get(reply.id);
      this.#pending.delete(reply.id);
      if (reply.ok) {
        pending?.resolve(reply.result);
      } else {
        pending?.reject(new Error(reply.error));
      }
    });
    this.#worker.addEventListener("error", (event) => {
      for (const pending of this.#pending.values()) {
        pending.reject(new Error(`The assembler stopped: ${event.message}`));
      }
      this.#pending.clear();
    });
    this.#send({ kind: "load", ...urls });
  }

  build(project: Project): Promise<BuildResult> {
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject });
      this.#send({ kind: "build", id, project });
    });
  }

  #send(request: AssemblerRequest): void {
    this.#worker.postMessage(request);
  }
}
