# Painting a traced board

The boards in the Hardware panel are traced from photographs by
`scripts/boardtrace/`. Colour alone cannot settle everything: tracks under
white lettering, a shadow on bare board, a letter's bowl that looks like a
solder pad. Someone looking at the photograph can, so the tracer's reading
can be corrected by painting on it in an image editor.

How boards are traced, and everything else about a board's config, is in
[`scripts/boards/README.md`](../scripts/boards/README.md).

## The steps

```sh
sh scripts/paint-board.sh nes-cpu-07 export    # write the pictures to paint on
# ... paint on reading.png ...
sh scripts/paint-board.sh nes-cpu-07 accept    # keep what was painted
sh scripts/paint-board.sh nes-cpu-07 sheet     # see each painted place: photo, before, after
sh scripts/review-board.sh nes-cpu-07          # retrace, redraw and score the board
```

`nes-cpu-07` is the board's name: any config in `scripts/boards/`.

### 1. Export

`export` writes three pictures, all the photograph's size, to
`target/trace-board/paint/BOARD/`:

| File | What it is |
| --- | --- |
| `photo.png` | The photograph, set square. Put it on a layer underneath. |
| `reading.png` | The tracer's reading, with the paint kept so far. Paint on this one. |
| `base.png` | A copy of the reading. Leave it alone: the paint is what differs from it. |

### 2. Paint

The reading has three colours, and black where nothing is traced:

| | RGB | Hex |
| --- | --- | --- |
| Bare board | 20, 70, 46 | `#14462E` |
| Copper | 86, 150, 92 | `#56965C` |
| Metal (solder pads, plating) | 180, 190, 190 | `#B4BEBE` |

- Pick each colour from the picture itself with the eyedropper.
- Use a hard pencil, not a soft or anti-aliased brush. A blended pixel takes
  the nearest of the three colours, and `accept` says how many did.
- Keep the picture's size. Save over `reading.png` as a PNG holding the
  reading alone, without the photograph's layer.
- Do not paint on black: `accept` refuses paint where nothing is traced.

### 3. Accept

`accept` compares `reading.png` with `base.png` and keeps every pixel that
changed in `scripts/boards/BOARD.paint.png`, over the paint already there.
That file is the same size, black where the tracer's reading stands. It is
the only thing to commit.

Only the difference is kept, so a later improvement to the tracer loses no
paint, and paint the tracer no longer needs simply shows no change.

### 4. Look, then review

`sheet` writes `sheet-N.png` beside the exported pictures: a row for every
painted place, showing the photograph, the tracing without the paint, and
with it. `scripts/review-board.sh` then retraces the board into the web app
and scores it; the score is measured against the reading as painted.

## What the paint does

The paint corrects the tracer's **reading**, not the finished drawing, so
the tracer still tidies it:

- **Copper** is squared, split into pours and tracks, and routed at 0°, 45°
  and 90° like the rest. A track need only be painted about its width and
  about straight.
- **Bare board** removes copper, and a pad whose centre it covers.
- **Metal** in a small blob is a solder pad at the blob's middle, drawn at
  the board's pad size. A blob larger than a pad can be is plating. Copper
  painted over a pad's centre removes the pad and leaves copper.

Not in the picture, so not paintable: the white printing, the parts, and
metal outside the board's edge (the RF modulator's can).

## Taking paint back

`export` always shows the reading with the paint in it, so painting the old
colour back only adds more paint. To withdraw an edit, open
`scripts/boards/BOARD.paint.png` and black out that place; delete the file
to withdraw all of it.

## Why it works this way

Corrections made by the AI were tried first, as hand-drawn shapes and then
as rules for tracks under lettering, and all were wrong. The table under
"What was tried" in [`scripts/boards/README.md`](../scripts/boards/README.md)
says why each failed.
