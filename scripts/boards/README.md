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
| `nesn-cpu-01` | The top-loading NES's mainboard, by Evan-Amos (public domain) |

## A new board

1. Pick a photograph that may be used (public domain or a licence that allows
   it), on a plain background, lit from the front. A board lit from behind
   will not do: where light comes through the board, copper on its far side
   shades it just as copper on the near side does, and the two cannot be
   told apart by colour (the NES-JOINT-01 adapter's photograph on Commons is
   one such). Tall parts shade the board beside them, and what is in their
   shade may be too dark to tell copper from board: leave it out with
   `not_board`, as the NESN-CPU-01's power supply is. Credit it in
   `CREDITS.md`.
2. Start its config: `scripts/start-board.sh BOARD PAGE`, with the
   photograph's page. For a file on Wikimedia Commons that is all: its
   address, author and licence are read from Commons (for any other page,
   give `--url`, `--author` and `--licence`). It fetches the photograph and
   writes `BOARD.json` with its SHA-256 and what the photograph shows by
   itself: the `turn` that sets a board lying off square upright, the
   `board` box, the `scale`, and the colours of its copper, solder and
   printing as `thresholds`. A board photographed from one side needs
   `photo.square` instead of a turn (below); set it by hand, then run
   `scripts/start-board.sh BOARD` alone, which measures the squared
   photograph again and prints what to copy into the config.
3. Run `scripts/trace-board.sh BOARD --debug` and look at
   `target/trace-board/BOARD.png`: copper is drawn green and yellow, pads
   magenta, printing white, labels red, the edge blue, contacts orange and
   bare metal cyan. Correct what is off: `not_board` for what lies on the
   board that is not it, `places` round the parts the drawing draws over,
   `plating`, and the `thresholds` the start got wrong (sample the
   photograph's Lab colours: copper, bare board, solder, ink).
4. Mark what must not be drawn as printing: `unprinted` for places drawn
   over; `erased` for marks such as a maker's ©, which must stay out of the
   drawing. Bare metal traced with `plating` is left out by itself, and
   `edge_margin` keeps the glare along the board's edges from being read as
   printing. A reviewed label's box is always printed, even on metal or
   beside a part drawn over.
5. Labels: `scripts/label-board.sh BOARD propose` reads the words with OCR
   into `target/trace-board/labels/BOARD/labels.draft.json`, with contact
   sheets (`labels-N.png`, and `dropped-N.png` for what it set aside). Check
   every entry against the photograph: correct the text, box and angle,
   split words that are two labels, add what it missed, and drop misreadings
   and anything not to be drawn. Then `scripts/label-board.sh BOARD accept`
   writes `BOARD.labels.json`. The labels use only characters our stroke
   font has (`web/src/views/fonts/silkscreen.json`); add a glyph there if a
   board needs one. A box holds its label's ink and no other: the label is
   fitted to all the ink in it, and nothing found in it is a solder pad.
   Each label in the generated file has its `fit`, the mean distance between
   its strokes and the ink in capital heights: look at the ones over 0.15.
6. Review it: `scripts/review-board.sh BOARD` writes
   `target/trace-board/review/BOARD/` (the drawing beside the photograph,
   copper and printing compared, the worst tiles and the scores). Look at
   `side.png` and the tiles close up, part by part, at the size a
   zoomed-in reader sees: the scores are measured against the tracer's own
   reading of the photograph and cannot see what it misreads. For the
   NES-CPU-07, which the app draws with its chips, capacitors and wires
   over the tracing, look at the app too: `node scripts/shoot-board.mjs
   OUT.png [X Y WIDTH HEIGHT]` photographs the running app's board, whole
   or the box given in the photograph's pixels. When the drawing is right, `scripts/review-board.sh BOARD
   --accept` records its scores in `scores.json` as the ones it must keep.

## Accepted scores

`scores.json` holds each board's accepted scores: an F1 for its copper
(where the board shows: under parts, solder and printing the copper is
carried on by the tracer and cannot be checked), one for its printing where
it has any, and `square`, the share of the drawn copper's edges that run
level, upright or at 45 degrees, as a board's are laid out (edges that run
every way score 0.27; ragged copper scores low however well it covers). A
review that scores lower fails, so a
change to the tools, a config, the font or the layout cannot cost a board
its likeness unnoticed; `scripts/review-board.sh all` reviews every board.
`--accept` records a review's scores: a new board's first, a better score,
or a fall that was looked at and is right (a measure made stricter, say).
Never edit the file by hand.

## The config

```jsonc
{
  "name": "nes-serom-03",
  "photo": { "url": "…", "sha256": "…", "page": "…", "author": "…", "licence": "…",
             "turn": -2.5,                   // degrees clockwise, to set the board upright
             "square": [[x, y], …],          // or: four corners of a rectangle on the board,
                                             // clockwise from the top left, to undo a view from one side
             "aspect": 3.28 },               // with square: that rectangle's width over its height
  "scale": 1.9,                              // how big the photograph shows things: sizes every
                                             // threshold that is a length or an area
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
      "patches": [[x, y, w, h]],             // printing that is a filled shape, traced filled
      "holes": [[x, y]],                     // plated holes
      "screws": [[x, y, r]],                 // bare screw holes, r to their bevel's middle
      "parts": [{ "kind": "resistor", "ref": "R1", "at": [x, y], "vertical": true, "ohms": 1000 }],
      "pads": [[x, y]], "blobs": [], "gaps": []  // traced by hand, for a region not traced; in a traced one, pads the tracer misses (dull solder)
    }
  }
}
```

Every point and box is in the photograph's pixels: the photograph as the
tools see it, set square by `photo.turn` or `photo.square`
(`scripts/boardtrace/photo.py`), on a canvas grown to hold all of it. The
corners in `photo.square` alone are in the photograph as it was taken. Take
them from things the board makes exactly: its rows of holes, its edge
fingers, a row of pins; and check `aspect` against two known pitches, one
each way. `places.board` is the box the drawing scales into its frame, and
an `outline` box must have its corners off the board, as their colour is
taken for the background's.

`scale` is the size of the photograph's solder pads over those of the
NES-CPU-07's photograph, on which the default thresholds were tuned; every
threshold that is a length follows it, and every area its square (`LENGTHS`
and `AREAS` in `config.py`), so a new photograph needs no sizes of its own
unless one is wrong. `scripts/boardtrace/config.py` checks
every field and names the first one that is wrong. It also holds `DEFAULTS`,
every threshold with what it means. The ones a new board most often needs:

- `copper_b`, `copper_l`, `copper_a`: copper under soldermask, by Lab colour.
- `board_a`: the least green (highest Lab a) the board is, copper or bare,
  in shade as well as light. Everything less green lies over the board and
  hides it (parts, legs, solder, ink), and the copper is carried on under
  it from the copper seen round it, up to `hidden_reach` in (broad copper
  only where it joins broad copper that shows). Set it in the
  valley between the board's greens and the neutral colours of what is on
  it; too low and shaded board is taken for hidden, too high and dark
  parts are taken for bare board, and bite their shapes out of the copper.
- `solder_*`, `pad_area`: solder pads. `solder_open` and `solder_hole` keep a
  gold legend, which is solder's colour, from being taken for solder; so
  does white ink as neutral as solder (the NESN-CPU-01's), whose strokes'
  joints `solder_open` must be wider than.
- `leg_near`, `leg_reach`, `leg_across`: where a listed part's solder joints
  are looked for: the two blobs of solder it lies between, each `leg_near`
  to `leg_reach` from its `at`, the line through them within `leg_across`
  of it, and a ceramic disc's at most `leg_disc` apart; a part gets both
  or none, so `at` must be its body's middle. Look at every part's legs
  in the app: where a joint is under a leaning body or run into a metal
  plate, give the part its `legs`, the two joints' places, which it
  keeps.
- `edge_snap`, `edge_merge`, `edge_corner`, `edge_bump`: how a traced board
  edge is squared; `edge_bump` is the deepest jog taken for a part
  overhanging the edge, so keep it under the board's real notches.
- `silk_cut`: a mark shorter than this beside a part's body is what the part
  leaves showing of a symbol under it, left out; `silk_gap`: pieces of
  printing this near each other are one mark (a capacitor symbol's halves).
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

- `scripts/start-board.sh BOARD PAGE`: starts a new board's config from its
  photograph; with `BOARD` alone, measures an existing board's again.
- `scripts/trace-board.sh BOARD [--debug]`: traces the board.
- `scripts/label-board.sh BOARD propose|accept`: proposes the labels, then
  writes the reviewed ones.
- `scripts/review-board.sh BOARD [--accept]`, or `all`: traces and scores
  the drawing, and fails if it scores lower than accepted.
- `scripts/test-board-tools.sh`: the tools' unit tests.

All of them run in the pinned environment under `target/trace-board/venv`
(`scripts/board-venv.sh`; `scripts/board-env.sh` fetches a board's
photograph as well). The code is the package `scripts/boardtrace/`.
