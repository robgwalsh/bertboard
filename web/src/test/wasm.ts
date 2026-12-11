import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { EmulatorModule } from "../emulator";

/**
 * Loads the wasm build in `pkg/` (from `pnpm wasm`) without fetching. Paths
 * are resolved from the package root, where Vitest runs, because under jsdom
 * `import.meta.url` is not a file URL.
 */
export async function loadTestModule(): Promise<EmulatorModule> {
  return EmulatorModule.load(await readFile(join(process.cwd(), "pkg", "nes_wasm_bg.wasm")));
}
