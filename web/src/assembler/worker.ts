/**
 * The assembler worker: builds projects off the main thread, so the page
 * stays responsive while ca65 and ld65 run.
 */
import type { Project } from "../project/project";
import type { AssemblerReply, AssemblerRequest } from "./protocol";
import { type Toolchain, build } from "./toolchain";

let toolchain: Promise<Toolchain> | undefined;

async function compile(url: string): Promise<WebAssembly.Module> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${url}: ${String(response.status)} ${response.statusText}`);
  }
  return WebAssembly.compileStreaming(response);
}

async function respond(id: number, project: Project): Promise<void> {
  try {
    if (toolchain === undefined) {
      throw new Error("The assembler was asked to build before being told where ca65 is.");
    }
    const result = build(await toolchain, project);
    const reply: AssemblerReply = { id, ok: true, result };
    postMessage(reply, result.rom === undefined ? [] : [result.rom.buffer]);
  } catch (error) {
    const reply: AssemblerReply = {
      id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
    postMessage(reply);
  }
}

addEventListener("message", (event: MessageEvent<AssemblerRequest>) => {
  const request = event.data;
  if (request.kind === "load") {
    toolchain = Promise.all([compile(request.ca65), compile(request.ld65)]).then(
      ([ca65, ld65]) => ({ ca65, ld65 }),
    );
  } else {
    void respond(request.id, request.project);
  }
});
