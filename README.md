# bertboard

A [conformant](/docs/conformance.md) NES emulator written to learn how the console works. The emulator core is Rust, compiled to WebAssembly for the browser; the user interface is React. Games are written in ca65 assembly, the same as in Tony Cruise's [*Classic Game Programming on the NES*](https://tony-cruise.github.io/), which is a great book that you should buy, and that inspired this project. See [CREDITS.md](CREDITS.md) for everyone whose work it builds on.

## Layout

| Path | What |
|---|---|
| `crates/nes-core` | The hardware: CPU, DMA, PPU, APU, mainboard, cartridge, controllers, NTSC palette, and the filters that turn the APU's output into audio samples. No I/O, no platform code. |
| `crates/nes-trace` | Records every bus cycle and the registers at every instruction, and maps addresses to source lines and labels with ld65's debug files. |
| `crates/nes-cli` | The `nes` command: traces ROMs, takes and compares screenshots, records sound, runs the scoreboard, helps fetch test data. |
| `crates/nes-conformance` | The scoreboard: every test ROM that judges an emulator automatically, catalogued, run on the core and scored. |
| `crates/nes-wasm` | WebAssembly bindings for the browser. |
| `web` | The browser front end, visualisers, source editor, game library, games list, the Board Library, every cartridge board drawn with its memory map, each linking to its NESdev wiki page (Vite, TypeScript, React, CodeMirror). |
| `docs` | [The conformance scoreboard](docs/conformance.md), written out from the scoreboard's results, and [the cartridge boards](docs/boards.md) and which the emulator runs, written out from the Board Library. |
| `games` | Games written for this platform in ca65, one folder each, with their art and a `game.json` for the Play menu's Cool Games. See [`games/gorlorn`](games/gorlorn/README.md). |
| `scripts` | Developer scripts: test data, building the book's ROMs and the games, building cc65 for the browser. |

## Building and testing

Rust 1.99 (pinned in `rust-toolchain.toml`), Node 24, pnpm and
[wasm-pack](https://rustwasm.github.io/wasm-pack/) are needed. Building the
book's ROMs needs [cc65](https://cc65.github.io/) (`ca65` and `ld65`) on PATH.

```sh
cargo build --workspace
cargo test --workspace                       # unit tests

scripts/fetch-test-data.sh roms              # every scored test ROM, ~6 MB (needs 7z or bsdtar)
scripts/fetch-test-data.sh singlestep        # SingleStepTests, ~1 GB, every opcode that does not jam
cargo run --release -p nes-cli -- conformance run           # score every suite, and what changed
cargo run --release -p nes-cli -- conformance run --write   # record it on the scoreboard and its page
cargo test --release -p nes-conformance -- --include-ignored # every suite must match the scoreboard

cargo run -p nes-cli -- trace tests/roms/other/nestest.nes --pc C000 --cycles 40

scripts/build-book-roms.sh                   # every chapter of the book, into tests/roms/book/
cargo test --release -p nes-core --test book -- --include-ignored
cargo test -p nes-trace --test book_debug_info -- --include-ignored

scripts/build-games.sh                       # every game in games/, into tests/roms/games/
cargo test --release -p nes-core --test gorlorn -- --include-ignored

# Convert an indexed PNG (palette entries 0-3) into tiles, and a nametable map of its deduplicated tiles
cargo run -p nes-cli -- chr art.png -o art.chr --map art.nam --base 128

# Every bus cycle of Mega Blast's start-up, with the line of the book's source behind each fetch
cargo run -p nes-cli -- trace tests/roms/book/CH16/megablast.nes --dbg tests/roms/book/CH16/megablast.dbg --cycles 200

# Frame 300 of Mega Blast, with Start pressed at frame 60
cargo run -p nes-cli -- screenshot tests/roms/book/CH16/megablast.nes -o shot.png --frames 300 --press start@60

# Its first 15 seconds of sound, as a WAV file
cargo run --release -p nes-cli -- audio tests/roms/book/CH16/megablast.nes -o megablast.wav --frames 900 --press start@60
```

### The scoreboard

The reference for what the console does is the console, through the test
ROMs written on it to catch emulators out: AccuracyCoin, nestest,
SingleStepTests, blargg's and Bisqwit's suites from Christopher Pow's
collection, and Holy Mapperel. `crates/nes-conformance` catalogues every one
of them that reports its result in a way a program can read, runs them all on
the core in parallel (about ten seconds) and keeps the results, with the
score's history, in `crates/nes-conformance/scoreboard.json`. `conformance run
--write` writes them out as [docs/conformance.md](docs/conformance.md), the
page the web app's Conformance Scoreboard link opens; a test fails if the page
and the results differ. The collection's demos, sound tests, PAL tests and
earlier versions are listed there as not scored, with why.

Some tests contradict others, because the consoles they were written on
behave differently, so no emulator can pass both. The catalogue lists each
one (`CONFLICTS`), with the test it contradicts and why: it still runs and
its result is kept, but it is not counted in the score, and the page explains
it. There are two, and the core follows the newer, documented measurements in
both. blargg's `instr_test-v5` `03-immediate` expects a different magic
constant for `ATX #n` from the one SingleStepTests records. His
`sprite_overflow_tests` `5.Emulator` #3 switches rendering off at a moment
that, on the PPUs AccuracyCoin and NESdev's errata describe, corrupts the two
sprites that make the overflow it waits for.

The conformance tests run every suite again and fail when a result differs
from the scoreboard: a regression, or an improvement not yet recorded with
`conformance run --write`.

The book's chapters and the games made here are checked by pictures, each a
hash of the frame's colour indices. When one changes on purpose, look at the
frame (`nes screenshot`) before taking its new hash, and use `nes compare` to
see which pixels moved:

```sh
cargo run -p nes-cli -- screenshot tests/roms/book/CH16/megablast.nes -o after.png --frames 79 --press start@60
cargo run -p nes-cli -- compare before.png after.png
```

Games that play DPCM samples are only checked before their first sample. On
real hardware, sample DMA corrupts the occasional controller read, and this
emulator does too; which reads it hits depends on where the DMC's timer and
the CPU stood relative to the PPU at power-on, which is random on hardware.

### In the browser

```sh
cd web
pnpm install
pnpm wasm        # build the Rust core into web/pkg
pnpm cc65        # build cc65's ca65 and ld65 into web/cc65 (downloads wasi-sdk)
pnpm dev         # serve the app
pnpm check       # typecheck, lint, format check, tests
```

CI runs all of the above plus `cargo clippy` (pedantic, warnings denied) and
`cargo deny` on every push.

## Deploying

The app is hosted at <https://nes.smileysmazehunt.com> as a Cloudflare
Worker with only static assets (`web/wrangler.toml`), so no code runs on the
server. Deploys are by hand, signed in with `npx wrangler login`:

```sh
cd web
pnpm run deploy  # rebuild the core, pnpm check, build, upload web/dist
```

It is `pnpm run deploy`, because `pnpm deploy` is a pnpm command of its own.
The build includes whatever is in the working tree, committed or not.
`web/public/_headers` lets browsers keep the hashed files in `assets/` for a
year.

## Licence

Licensed under [MIT licence](LICENSE-MIT).
