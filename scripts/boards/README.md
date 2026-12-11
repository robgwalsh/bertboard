# Board configs

Each `BOARD.json` here describes one photograph of a circuit board. The tools
in `scripts/` turn it into `web/src/views/traced/BOARD.ts`: the board's copper,
pads, contacts, printing and labels, in the photograph's own pixels, which
`web/src/views/traced-board.ts` draws to scale. A config holds only facts
about the photograph. Tracing code is never written for one board: a need
found on one board becomes an option every board can use.

| Board | Photograph |
|---|---|
| `nes-cpu-07` | The NES's mainboard, by Evan-Amos (public domain) |
| `nes-serom-03` | Tetris's cartridge board, by Evan-Amos (public domain) |

## A new board

1. Pick a photograph that may be used (public domain or a licence that allows
   it), taken square-on, ideally on a plain background. Credit it in
   `CREDITS.md`.
2. Write `BOARD.json` with the photo's address and its SHA-256 (the fetch
   checks it), one region with its `board` box, and `places` round the parts
   the drawing draws over. Run `scripts/trace-board.sh BOARD --debug` and
   look at `target/trace-board/BOARD.png`: copper is drawn green and yellow,
   pads magenta, printing white, labels red, the edge blue, contacts
   orange and bare metal cyan. Tune `thresholds` (sample the photograph's Lab colours: copper,
   bare board, solder, ink) until it matches.
3. Mark what must not be drawn as printing: `unprinted` for places drawn
   over; `erased` for marks such as a maker's ©, which must stay out of the
   drawing. Bare metal traced with `plating` is left out by itself, and
   `edge_margin` keeps the glare along the board's edges from being read as
   printing. A reviewed label's box is always printed, even on metal or
   beside a part drawn over.
4. Labels: `scripts/label-board.sh BOARD propose` reads the words with OCR
   into `target/trace-board/labels/BOARD/labels.draft.json`, with contact
   sheets (`labels-N.png`, and `dropped-N.png` for what it set aside). Check
   every entry against the photograph: correct the text, box and angle,
   split words that are two labels, add what it missed, and drop misreadings
   and anything not to be drawn. Then `scripts/label-board.sh BOARD accept`
   writes `BOARD.labels.json`. The labels use only characters our stroke
   font has (`web/src/views/fonts/silkscreen.json`); add a glyph there if a
   board needs one.
5. Review it: `scripts/review-board.sh BOARD` writes
   `target/trace-board/review/BOARD/` (the drawing beside the photograph,
   copper and printing compared, the worst tiles and the scores). Look at
   `side.png`, and keep the scores in `history.jsonl` from falling.

## The config

```jsonc
{
  "name": "nes-serom-03",
  "photo": { "url": "…", "sha256": "…", "page": "…", "author": "…", "licence": "…" },
  "thresholds": { "copper_b": 150 },        // overrides DEFAULTS for every region
  "regions": {
    "main": {                                // named as the generated MAIN_TRACED
      "board": [x, y, width, height],        // the region's box in the photograph
      "not_board": [[x, y, width, height]],  // what in the box is not board
      "outline": true,                       // trace the edge against a plain background,
                                             // in the board box, or in [x, y, w, h] if given
      "trace": true,                         // trace copper, pads and printing
      "contacts": true,                      // trace gold contacts (edge fingers)
      "plating": ["shield", [x, y, w, h]],   // trace bare tinned metal in these places or boxes
      "thresholds": {},                      // this region's own overrides
      "places": { "board": [x, y, w, h], "chip": [x, y, w, h] },
      "marks": { "jack": [x, y] },           // named points
      "unprinted": ["chip", [x, y, w, h]],   // printing not drawn: places or boxes
      "erased": [[x, y, w, h]],              // marks left out, still ink under copper
      "holes": [[x, y]],                     // plated holes
      "screws": [[x, y, r]],                 // bare screw holes, r to their bevel's middle
      "parts": [{ "kind": "resistor", "ref": "R1", "at": [x, y], "vertical": true, "ohms": 1000 }],
      "pads": [[x, y]], "blobs": [], "gaps": []  // traced by hand, for a region not traced
    }
  }
}
```

Every point and box is in the photograph's pixels. `places.board` is the box
the drawing scales into its frame. `scripts/boardtrace/config.py` checks
every field and names the first one that is wrong. It also holds `DEFAULTS`,
every threshold with what it means. The ones a new board most often needs:

- `copper_b`, `copper_l`, `copper_a`: copper under soldermask, by Lab colour.
- `solder_*`, `pad_area`: solder pads. `solder_open` and `solder_hole` keep a
  gold legend, which is solder's colour, from being taken for solder.
- `silk_l`, `silk_a`, `silk_b`, `silk_stroke`: the printing's colour, and how
  thick a stroke can be (any thicker is a part's body).
- `text_height`: the height of printed text, for proposing labels.
- `contact_*`, `edge_*`: gold contacts and the board's edge.
- `metal_*`, `min_metal`: bare tinned metal, a neutral grey; `metal_a` keeps
  the board's green rim round it out, and `metal_edge` the line of grey
  where a traced edge blends with a light background. Copper, pads and printing are not
  traced on it. Its outline is squared like the printing's graphics
  (`metal_snap`, `metal_merge`, `metal_corner`), so a straight edge is drawn
  straight; a bump or notch up to `metal_bump` pixels deep (printing or a
  part's leg as shiny as the metal) is left out, and the ring round a hole or
  screw in the metal, out to `metal_ring` pixels, is metal too, so it does
  not notch the edge it nears.
- `edge_margin`: how far from the board's edge and its metal nothing but a
  label is printing.

`BOARD.labels.json` holds the reviewed labels, by region:
`{"main": [{"text": "C3", "box": [x, y, w, h], "angle": 0}]}`. The angle is the
way the text reads (0, 90, 180 or 270, clockwise; 270 reads upwards). The
trace fits each label's place, size, pitch and fine turn to the ink.

## The tools

- `scripts/trace-board.sh BOARD [--debug]`: traces the board.
- `scripts/label-board.sh BOARD propose|accept`: proposes the labels, then
  writes the reviewed ones.
- `scripts/review-board.sh BOARD`: traces and scores the drawing.
- `scripts/test-board-tools.sh`: the tools' unit tests.

All of them run in the pinned environment under `target/trace-board/venv`
(`scripts/board-env.sh`). The code is the package `scripts/boardtrace/`.
