# Credits

This project stands on the work of many people. It is written from scratch, but it would not exist
without what they built, documented and shared.

## Used in this repository

### Tony Cruise: *Classic Game Programming on the NES*

The book and its companion code are the starting point and the main test
material for this project. Tony's Mega Blast game, built up chapter by chapter
in the book, is the first game this emulator runs, and `tests/book.rs` checks
pictures from every chapter. The ROMs are built locally from his source
(`scripts/build-book-roms.sh`), not committed.

- Book and support site: <https://tony-cruise.github.io/>
- Companion code: <https://github.com/tony-cruise/ProgrammingGamesForTheNES>
  (MIT licence, © 2023 Tony Cruise). Any of it bundled here keeps that notice.

### The NESdev Wiki community

The primary hardware reference for everything in `nes-core`. Each module links
the wiki pages it implements. It is also the main source of the web app's Board
Library: its pages on each board, the cartridge connector, the lockout chip,
the history of cartridges and mappers, and the iNES and NES 2.0 formats. Each
library entry lists the pages its facts come from. The Instruction Library's
facts come from its instruction pages, which each entry links to; the words are
our own.

- <https://www.nesdev.org/wiki/>
- <https://www.nesdev.org/wiki/Instruction_reference>
- <https://www.nesdev.org/wiki/CPU_unofficial_opcodes>
- <https://www.nesdev.org/wiki/Programming_with_unofficial_opcodes>

### The scoreboard's test ROMs

The scoreboard runs every test ROM below on the core and shows how many pass;
they are what the emulator is held to. None is committed:
`scripts/fetch-test-data.sh roms` fetches each at a pinned commit and checks
its SHA-256. [The scoreboard's page](docs/conformance.md) links each suite to
where it is published.

#### Christopher Pow: nes-test-roms

The collection most of the ROMs come from, gathered from their authors' posts
over the years, with their sources and readmes.

- <https://github.com/christopherpow/nes-test-roms>

#### 100thCoin (Chris Siebert): AccuracyCoin

147 tests in one ROM, of the CPU, its unofficial instructions, interrupts,
DMA, the APU and the PPU down to sprite evaluation's corners, each reporting
to its own byte of RAM. MIT licence, © 2025 Chris Siebert. The notes in its
source, measured on consoles, are also a reference for the core: the 2A03's
register decode during DMA, the frame counter's and DMC's timing, the sprite
evaluator's cycle-by-cycle work, OAM corruption, and the PPU's shared address
and data pins with the `$2007` state machines. The core follows them in its
own words and code.

- <https://github.com/100thCoin/AccuracyCoin>

#### kevtris: nestest

`nestest.nes` and its golden log check every official opcode, and then the
unofficial ones, against known-good CPU state.

#### blargg (Shay Green): test ROMs

Most of the collection's automatic tests are his, and they pinned many of
this emulator's timing details.

- The CPU: `instr_test-v5`, `instr_misc`, `instr_timing`, `cpu_timing_test6`
  and `branch_timing_tests` check every instruction's results, dummy reads and
  timing; `cpu_dummy_reads` the extra reads seen through PPU registers;
  `cpu_interrupts_v2` interrupt latency and interrupts arriving together;
  `cpu_reset` what the reset button does to it.
- The PPU: `blargg_ppu_tests`, `sprite_hit_tests`, `ppu_vbl_nmi` and
  `sprite_overflow_tests` check its registers, sprite-0 hit, the overflow flag
  and vblank/NMI timing down to the dot; `oam_read`, `oam_stress` and
  `ppu_open_bus` sprite memory and the bits the registers do not drive.
- The APU and DMA: `apu_test` and the 2005 frame counter tests check the length
  counters, the frame counter and its interrupt, and the DMC to the cycle;
  `apu_reset` the reset button; `dmc_dma_during_read4`, `sprdma_and_dmc_dma`
  and `read_joy3` what sample DMA does to register reads, sprite DMA and the
  controller. blargg also derived the mixer formulas the APU uses (via the
  NESdev Wiki's APU Mixer page).
- The MMC3: `mmc3_test_2` checks its scanline counter, its IRQ and its timing
  to the PPU dot; `4-scanline_timing` settled how long this emulator's A12
  filter waits.

#### Joel Yliluoma (Bisqwit): test ROMs

`cpu_dummy_writes` checks the extra writes read-modify-write instructions
make, `cpu_exec_space` running code from I/O space, and `test_ppu_read_buffer`
the `$2007` read buffer through every way of reaching it.

#### Damian Yerrick: Holy Mapperel

A test program for cartridge boards: it detects the board from how it behaves,
measures its ROM and RAM, walks every bank and checks the IRQ. Built for each
board and size, it checks every board this emulator runs that it covers
(mappers 0, 1, 2, 3, 4, 7, 9, 10, 11, 34, 66, 78, 118 and 180), and two it does
not yet (28 and 69). Release v0.02, zlib licence.

- <https://github.com/pinobatch/holy-mapperel>

### The Board Library's other sources

The library's history of each board also draws on Wikipedia's articles on the
NES, the Famicom, the CIC lockout chip, Nintendo's memory management
controllers, the publishers (Color Dreams, Camerica, American Video
Entertainment, Tengen, Konami, Namco, Sunsoft and others) and their games; on
MAME's NES software list (`hash/nes.xml`), for the boards, ROM sizes and years
of unlicensed cartridges; and on Marat Fayzullin's page for iNES, the emulator
whose file format numbered the mappers. Facts only, in our own words; each
entry links its sources.

- <https://en.wikipedia.org/wiki/Nintendo_Entertainment_System>
- <https://github.com/mamedev/mame/blob/master/hash/nes.xml>
- <http://fms.komkon.org/iNES/>

### Tricks' sources

The Learn dialog's Tricks describe what commercial games did about the
console's limits. Beyond the NESdev wiki (above all its pages on games that
are tricky to emulate, sprite overflow, sprite size, the MMC2, the MMC3 and
the APU's sample channel) they draw on threads of the NESdev forum, where
rainwarrior traced Rad Racer's road and members listed the games that draw
characters as background; on Wikipedia's articles on the games; on Nintendo's
*Iwata Asks* interview with Super Mario Bros.' developers; and on Mark Moxon's
annotated disassembly of Elite. The hardware rules that Gorlorn's sprite swap
follows (when rendering can be switched off without corrupting sprites, the
backdrop override, the MMC3 counter with rendering off) are from the wiki's
Errata, PPU palettes and MMC3 pages. Facts only, in our own words; each trick
links its sources.

- <https://www.nesdev.org/wiki/Tricky-to-emulate_games>
- <https://www.nesdev.org/wiki/Errata>
- <https://nesdev.nes.science/> (the forum's archive)
- <https://www.nintendo.co.uk/Iwata-Asks/Super-Mario-Bros-25th-Anniversary/>
- <https://elite.bbcelite.com/>

### Rodrigo Copetti: *NES Architecture*

The Hardware panel's drawing of the mainboard follows the photo of the
NES-CPU-07 board in his article: where each chip, connector and the RF
modulator sit. The drawing is our own; the photo is not copied.

- <https://www.copetti.org/writings/consoles/nes/>

### Evan-Amos: the NES-CPU-07's and a cartridge's photographs

The mainboard's copper (its pours and tracks), solder pads and printing were
traced from Evan-Amos's photograph of an NES-CPU-07, which he released into the
public domain on Wikimedia Commons, by `scripts/trace-board.sh`; its printed
labels were read from it (proposed by OCR, then checked by eye) and are drawn
in our own stroke font; its small parts (every resistor, capacitor,
transistor, resistor network, inductor and trimmer, and the footprints the
board leaves empty), with their designators, the values printed beside them
and their sizes, and the solder side of the RF modulator's board, were traced
from it by hand.
silvestron's component map of the NES-CPU-07 confirms the chips' designators
(U9 the 74HCU04, U10 the lockout chip). The drawing is our own.

The board tools are proved on other boards the same way, with no code of their
own, from his photographs of them, also public domain: the NES-SEROM-03
cartridge board of Tetris (`scripts/boards/nes-serom-03.json`) and the
NESN-CPU-01, the top-loading NES's mainboard
(`scripts/boards/nesn-cpu-01.json`).

- <https://commons.wikimedia.org/wiki/File:Nintendo-NES-Mk1-Motherboard-Top.jpg>
- <https://commons.wikimedia.org/wiki/File:Nintendo-NES-Mk2-Motherboard-Top.jpg>
- <https://commons.wikimedia.org/wiki/File:Nintendo-NES-Tetris-Cartridge-Board.jpg>
- <https://boardmaps.silvestron.com/nintendo-entertainment-system/NES-CPU-07>

### The mainboard's history

What the Hardware panel says of the NES-CPU-07 and the console it is in comes
from: Wikipedia's article on the NES (when it was on sale, its launch price,
who designed it); Nintendo's sales figures for the Famicom and the NES
together; silvestron's board map (that the revisions cut costs and do the same
work, the NES-CPU-07's years and its chips); and the NESdev forum's list of the
revisions, gathered by its users (that what is known to change between them is
mostly the lockout chip's wiring). The © 1987 is printed on the board in
Evan-Amos's photograph. In our own words.

- <https://en.wikipedia.org/wiki/Nintendo_Entertainment_System>
- <https://www.nintendo.co.jp/ir/en/sales/hard_soft/index.html>
- <https://boardmaps.silvestron.com/nintendo-entertainment-system/NES-CPU-07>
- <https://nesdev.nes.science/f9/t15985.xhtml>

### The RF modulator

What the Hardware panel says of the RF modulator: its parts are from the NESdev
wiki's MOD RF page, whose list of the Alps board's parts alphamule read off
Wyatt's photograph of one (the photograph itself is not used); that it is a
separate shielded box, bought from Alps or Mitsumi, soldered in by five pins
and its ground tabs, holding the rectifier, the 2200 µF reservoir and the
regulator, is from ConsoleArtisan's NES-001 repair reference, the NESdev
forum's recap thread (lidnariq: it regulates 9 V to 5 V and amplifies video and
audio) and ampli.fi's write-up of removing it; that the power adapter gives 9 V
AC is its label. That ours is the Alps one is the logo stamped on its can in
Evan-Amos's photograph of the board's underside, whose description also says
the mainboard faces down in the console. In our own words.

- <https://www.nesdev.org/wiki/MOD_RF>
- <https://consoleartisan.com/reference/nes-frontloader/>
- <https://forums.nesdev.org/viewtopic.php?t=13762>
- <https://blog.ampli.fi/nintendo-nes-rf-module-removal/>
- <https://commons.wikimedia.org/wiki/File:Nintendo-NES-Mk1-Motherboard-Bottom.jpg>
- <https://commons.wikimedia.org/wiki/File:Nintendo-Entertainment-System-NES-Motherboard-Bottom.jpg>

### RapidOCR and PaddleOCR: reading a board's labels

`scripts/label-board.sh BOARD propose` reads the words printed on a board's
photograph with RapidOCR (`rapidocr-onnxruntime`, Apache-2.0), which runs
PaddleOCR's PP-OCR detection and recognition models (Apache-2.0) with ONNX
Runtime (MIT). It only proposes: every label is checked by eye and committed
as text in `scripts/boards/BOARD.labels.json`, and the trace never runs OCR.
Neither the library nor its models are copied into the repository; the pinned
environment installs them.

- <https://github.com/RapidAI/RapidOCR>
- <https://github.com/PaddlePaddle/PaddleOCR>
- <https://github.com/microsoft/onnxruntime>

### Quietust, Breaking NES, Visual 6502 and Ken Shirriff: the dies

The CPU view draws the RP2A03G's die as its floor plan, and the APU view its
APU corner closer up. Where the APU's units and each channel's parts, the DMA
logic, the 6502 core and the 40 bond pads sit comes from Quietust's traced
layers of the RP2A03G (its region and label layers). The PPU view draws the
RP2C02G's die from Quietust's traced layers of it, with the Breaking NES
project's map of the die (emu-russia's `breaks`) for the units his regions
leave unnamed: sprite evaluation, the control registers, the multiplexer and
the video output. Where the 6502's own units sit, down to the order of the
datapath's registers, was measured from Visual 6502's layout data, and Ken
Shirriff's article describes how the PLA, random logic and datapath divide the
6502's die. The drawings are our own; no image or data of theirs is copied.

The NESdev Wiki's pages on the 4021 and the standard controller give the
4021's pins and which button each input takes, and its cartridge connector
page the edge connector's pins, which the controller and cartridge views draw.

- <https://www.qmtpro.com/~nes/chipimages/>
- <https://github.com/emu-russia/breaks>
- <https://www.nesdev.org/wiki/4021>
- <https://www.nesdev.org/wiki/Standard_controller>
- <https://www.nesdev.org/wiki/Cartridge_connector>
- <http://www.visual6502.org/> (layout data at <https://github.com/trebonian/visual6502>)
- <https://www.righto.com/2013/01/a-small-part-of-6502-chip-explained.html>

### Redherring32, Krzysiobal and Lockster: OpenTendo

OpenTendo's reverse-engineered schematics of the NES's mainboards say what each
of their small parts is for and what every pin is wired to. The Hardware
panel's netlist of the NES-CPU-07 (`web/src/views/netlist/`) states what its
schematics of the boards either side of it, the NES-CPU-04 and the NES-CPU-11,
agree on, in our own form and words; a test compares it with their board file,
which `scripts/fetch-netlist.sh` fetches and is never committed. OpenTendo is
under the TAPR Open Hardware License; nothing of theirs is copied. That some
unlicensed cartridges stun the lockout chip with a voltage below ground is
from the NESdev wiki and forum.

- <https://github.com/Redherring32/OpenTendo>
- <https://www.nesdev.org/wiki/CIC_lockout_chip>
- <https://www.nesdev.org/wiki/KC5373B-010_pinout>

### Fiskbit and the NESdev Wiki: DMA

The wiki's DMA page, built on Fiskbit's hardware tests and analysis, describes
cycle by cycle how sprite and sample DMA halt the CPU, share the bus and
repeat its reads. `cpu/dma.rs` follows it.

- <https://www.nesdev.org/wiki/DMA>

### lidnariq and the NESdev Wiki: NTSC video

The palette is decoded from the composite signal voltages lidnariq measured
on real hardware, using the method on the wiki's NTSC video page.

- <https://www.nesdev.org/wiki/NTSC_video>

### Tom Harte and contributors: SingleStepTests

The `nes6502` set checks every bus cycle of 10,000 randomised cases per opcode.
MIT licence. Fetched (not committed) by `scripts/fetch-test-data.sh`.

- <https://github.com/SingleStepTests/65x02>

### Rob Walsh: Gorlorn

The browser arcade shooter that `games/gorlorn/` ports to the NES. Its rules,
timings and screens are the port's specification, and its logo and death-screen
images were converted into the port's tiles.

- <https://github.com/robgwalsh/gorlorn> (MIT licence, © Rob Walsh)

### Rob Walsh and 9 Minute Productions: Shooterland

The puzzle game that `games/shooterland/` ports to the NES, through its
TypeScript rebuild, the `shooterland` npm package (a development dependency of
`web/`). The package's simulation is the port's specification, and its
oracle in `web/src/games/shooterland/oracle.test.ts`. The levels, their
messages and times, the map's level spots and the MIDI music were converted
from the package's `assets/`, and the port's tiles from its sprite sheets.
That game content belongs to the original's authors (9 Minute Productions,
2006); the package's code is MIT.

- <https://github.com/robgwalsh/shooterland> (MIT licence, © Rob Walsh)

### The MIDI Association: Standard MIDI Files

`web/src/games/shooterland/midi.ts` reads the music by the Standard MIDI
Files 1.0 specification.

- <https://midi.org/standard-midi-files>

### cc65's assembler and linker, in the browser

`scripts/build-cc65-wasm.sh` compiles **ca65** and **ld65** from the cc65
sources (zlib licence; Ullrich von Bassewitz and the cc65 contributors) to
WebAssembly, unchanged, with **wasi-sdk** (Apache-2.0 WITH LLVM-exception).
The modules contain wasi-sdk's C library, **wasi-libc** (used under the MIT
licence), which includes code from **musl** (MIT) and **cloudlibc** (Nuxi,
BSD-2-Clause). The script gathers all of their licence notices into
`NOTICES.txt`, which the built app serves and its home page links to.

- <https://cc65.github.io/>
- <https://github.com/cc65/cc65>
- <https://github.com/WebAssembly/wasi-sdk>
- <https://github.com/WebAssembly/wasi-libc>

## Trademarks

Nintendo, Nintendo Entertainment System, NES and Famicom are trademarks of
Nintendo. This project is not affiliated with or endorsed by Nintendo; its
drawings of the console's board and controllers are our own and carry no
Nintendo branding.
