import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Toolchain } from "../assembler/toolchain";

/**
 * Loads ca65 and ld65 from `cc65/` (from `pnpm cc65`) without fetching. Paths
 * are relative to the web folder, where Vitest runs.
 */
export async function loadTestToolchain(): Promise<Toolchain> {
  const compile = async (name: string) =>
    WebAssembly.compile(await readFile(join(process.cwd(), "cc65", `${name}.wasm`)));
  const [ca65, ld65] = await Promise.all([compile("ca65"), compile("ld65")]);
  return { ca65, ld65 };
}
