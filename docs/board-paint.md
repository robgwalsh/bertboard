# Painting a traced board

The boards in the Hardware panel are traced from photographs by
`scripts/boardtrace/`. Colour alone cannot settle everything: tracks under
white lettering, a shadow on bare board, a letter's bowl that looks like a
solder pad. Someone looking at the photograph can, so the tracer's reading
can be corrected by painting on it: in the app's own Board Paint tool, or in
any image editor.

How boards are traced, and everything else about a board's config, is in
[`scripts/boards/README.md`](../scripts/boards/README.md).

## The steps

```sh
sh scripts/paint-board.sh nes-cpu-07 export    # write the pictures to paint on
# ... paint on reading.png, in the app's Board Paint or an image editor ...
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

They are listed once, in `web/src/views/paint/palette.json`, which the
tracer and the app both read.

#### In the app: Board Paint

Run the app (`cd web && pnpm dev`) and choose **Board Paint** from the Tools
menu, the spanner in the bar; it is there with no game open. Then **Open
pictures…** and pick `reading.png` and `photo.png` together, or drop both on
the editor. It tells them apart by their colours. The photograph is optional.

| To | Do |
| --- | --- |
| See the photograph through the reading | The Photograph slider |
| Choose what to paint | Bare board, Copper, Metal, or `1` `2` `3`; Alt+click picks the colour under the pointer |
| Paint freehand | Brush (`B`): a square of the Thickness |
| Paint a track | Line (`L`): drag from end to end. It runs at 0°, 45° or 90°; hold Shift for any angle |
| Fill an area of one colour | Fill (`F`) |
| Change the thickness | The Thickness box (1 to 64 pixels), or `[` and `]` |
| Undo, redo | Ctrl+Z; Ctrl+Y or Ctrl+Shift+Z |
| Zoom | The wheel, about the pointer; `+`, `-`, and `0` to see the whole board |
| Pan | Hold Space and drag, or drag with the middle button |
| Save | Ctrl+S, or Save |

The first save asks where: pick the exported `reading.png` and let it be
replaced. Later saves write the same file without asking. (A browser with no
save picker downloads `reading.png` instead: put it over the exported one.)

Black cannot be painted, and stops a fill: nothing is traced there. Closing
the editor, or the page, with paint not saved asks first.

#### In an image editor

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
