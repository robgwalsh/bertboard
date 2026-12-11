import { type Project, encodeText } from "./project";
import game from "./template/game.s?raw";
import hello from "./template/hello.s?raw";
import config from "./template/nes.cfg?raw";

/** What a new project starts from. */
export type Template = "blank" | "tutorial";

/**
 * A new project. `blank` is the least a game needs: start-up, a game loop
 * run once a frame, the controller, interrupts and the memory map.
 * `tutorial` is a small NROM program to learn from, a sprite the D-pad moves.
 */
export function templateProject(template: Template): Project {
  const [name, source] = template === "blank" ? ["game", game] : ["hello", hello];
  return {
    name,
    files: new Map([
      [`${name}.s`, encodeText(source)],
      ["nes.cfg", encodeText(config)],
    ]),
  };
}
