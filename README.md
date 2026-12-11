# bertboard

https://nes.smileysmazehunt.com

A [conformant](/docs/conformance.md) NES emulator written to learn how the console works. The emulator core is Rust, compiled to WebAssembly for the browser; the user interface is React. Games are written in ca65 assembly, the same as in Tony Cruise's [*Classic Game Programming on the NES*](https://tony-cruise.github.io/), which is a great book that you should buy, and that inspired this project. See [CREDITS.md](CREDITS.md) for everyone whose work it builds on.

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
