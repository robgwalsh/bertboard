; The picture's scroll positions, line by line, and the sliding grid.
;
; The original draws a synthwave floor: a fan of lines from the horizon to
; the bottom of the screen, sliding sideways forever, and horizontal lines
; spaced wider toward the viewer. The NES cannot draw lines, but it can show
; any part of its nametables at any line, so the floor is cut into bands of
; scanlines, and each band shows a row of upright bars at its own spacing
; and scroll position. A bar further down is further apart from its
; neighbours (perspective) and moves faster, in proportion, so together the
; bands' bars make stair-stepped lines that slide like the original's.
;
; The MMC3's scanline counter raises an IRQ at a chosen line. Each IRQ sets
; the scroll for the next band and arms the next IRQ. The frame loop plans a
; frame's bands into a "raster table" (raster_build); the NMI hands the
; finished table to the IRQ handler (raster_start), so a late frame shows
; the previous table whole.
;
; References:
;   https://www.nesdev.org/wiki/MMC3#IRQ_Specifics
;   https://www.nesdev.org/wiki/PPU_scrolling#Split_X/Y_scroll

; ---------------------------------------------------------------------------
; Nametable layout. Nametables 0 and 1 sit side by side (vertical
; mirroring), making a playfield 512 pixels wide:
;   rows 0-11 of nametable 0: the top of the screen (the HUD, or the menu),
;   rows 0-11 of nametable 1: a starry sky, shown wherever there is sky,
;   rows 12-28 of both: the grid's bar rows ("templates"), 43 tiles wide,
;   row 29: blank.

HORIZON       = 112     ; the screen line where the grid starts
GRID_HEIGHT   = 128     ; and its height in lines
TEMPLATE_ROW  = 12      ; the nametable row of the first template
TEMPLATES     = 17
TEMPLATE_WIDTH = 43     ; tiles: 344 pixels, room for any band's scroll
SKY_LINES     = 96      ; nametable 1's 12 rows of sky
LAST_SPLIT    = 236     ; no scroll change after this line

; The horizon bar, where the sprites are changed (see "The sprite swap"
; below): the picture is off from SWAP_OFF, the background is back at
; SWAP_BG and the sprites at SWAP_ON. In between, the lines from the horizon
; on show one colour, the grid's.
SWAP_OFF      = HORIZON - 1
SWAP_BG       = HORIZON + 5
SWAP_ON       = HORIZON + 6
BAR_COLOUR    = PALETTE_RAM + 5     ; the grid's palette, colour 1
SWAP_BAND     = 2       ; the band that starts at SWAP_ON

; Each template row holds two bands' bars: one in its top 4 lines, one in
; its bottom 4 (or one band in all 8). A bar is 1 pixel wide at an even x,
; so a half-tile has 5 forms (no bar, or a bar at x = 0, 2, 4, 6), and a
; tile 25. Tiles $00-$18 are those; $19-$31 add a horizontal line on the
; tile's top row and $32-$4A on its fifth (world.png).
TILE_GRID      = $00
TILE_GRID_LINE_TOP    = $19
TILE_GRID_LINE_MIDDLE = $32

; The floor's perspective: a band at r lines below the horizon is
; k = 1 + 2.2 * r / 128 times nearer than the horizon, as in the original,
; whose lines spread 3.2 times wider at the bottom than at the horizon.
; Bars at the horizon are PERIOD_0 pixels apart (the original's 800-pixel
; screen had 10 lines; 256 / 10 rounds to 26).
PERIOD_0 = 26
; A band's phase steps per bar spacing.
PHASES   = 64

; define_band index, first line below the horizon, lines, template row,
; half (0 top, 1 bottom: 4 lines from the row's fifth line). The band's bar
; spacing is PERIOD_0 * k at its middle line, rounded:
;   (26 * 2560 + 572 * (2r + h) + 1280) / 2560 = 26 * (1 + 2.2 (r + h/2) / 128)
.macro define_band index, start, height, row, half
    .ident(.sprintf("BAND_%d_START", index)) = start
    .ident(.sprintf("BAND_%d_ROW", index)) = row
    .ident(.sprintf("BAND_%d_HALF", index)) = half
    .ident(.sprintf("BAND_%d_PERIOD", index)) = (PERIOD_0 * 2560 + 572 * (2 * (start) + (height)) + 1280) / 2560
.endmacro

; Bands are 3 lines near the horizon, where the lines lean most, then 4,
; then 8: a band's lines step sideways by its height times their lean, and
; this keeps every step to about 8 pixels or less. Six bands start with a
; horizontal line, 12, 16, 20, 24 and 32 lines apart: the original's lines
; were 1.3 times further apart each time.
define_band  0,   0, 3,  0, 0      ; horizontal line
define_band  1,   3, 3,  0, 1
define_band  2,   6, 3,  1, 0
define_band  3,   9, 3,  1, 1
define_band  4,  12, 3,  2, 0      ; horizontal line
define_band  5,  15, 3,  2, 1
define_band  6,  18, 3,  3, 0
define_band  7,  21, 3,  3, 1
define_band  8,  24, 4,  4, 0
define_band  9,  28, 4,  4, 1      ; horizontal line
define_band 10,  32, 4,  5, 0
define_band 11,  36, 4,  5, 1
define_band 12,  40, 4,  6, 0
define_band 13,  44, 4,  6, 1
define_band 14,  48, 4,  7, 0      ; horizontal line
define_band 15,  52, 4,  7, 1
define_band 16,  56, 4,  8, 0
define_band 17,  60, 4,  8, 1
define_band 18,  64, 8,  9, 0
define_band 19,  72, 8, 10, 0      ; horizontal line
define_band 20,  80, 8, 11, 0
define_band 21,  88, 8, 12, 0
define_band 22,  96, 8, 13, 0
define_band 23, 104, 8, 14, 0      ; horizontal line
define_band 24, 112, 8, 15, 0
define_band 25, 120, 8, 16, 0
BANDS = 26

; define_template row, band in its top half, band in its bottom half, line
; (0: none, 1: on the top line, 2: on the fifth).
.macro define_template row, top, bottom, line
    .ident(.sprintf("TEMPLATE_%d_TOP", row)) = top
    .ident(.sprintf("TEMPLATE_%d_BOTTOM", row)) = bottom
    .ident(.sprintf("TEMPLATE_%d_LINE", row)) = line
.endmacro

define_template  0,  0,  1, 1
define_template  1,  2,  3, 0
define_template  2,  4,  5, 1
define_template  3,  6,  7, 0
define_template  4,  8,  9, 2
define_template  5, 10, 11, 0
define_template  6, 12, 13, 0
define_template  7, 14, 15, 1
define_template  8, 16, 17, 0
define_template  9, 18, 18, 0
define_template 10, 19, 19, 1
define_template 11, 20, 20, 0
define_template 12, 21, 21, 0
define_template 13, 22, 22, 0
define_template 14, 23, 23, 1
define_template 15, 24, 24, 0
define_template 16, 25, 25, 0

.segment "RODATA"

band_start:
.repeat BANDS, i
    .byte .ident(.sprintf("BAND_%d_START", i))
.endrepeat

; The nametable pixel row a band's first line shows.
band_y:
.repeat BANDS, i
    .byte (TEMPLATE_ROW + .ident(.sprintf("BAND_%d_ROW", i))) * 8 + .ident(.sprintf("BAND_%d_HALF", i)) * 4
.endrepeat

band_period:
.repeat BANDS, i
    .byte .ident(.sprintf("BAND_%d_PERIOD", i))
.endrepeat

; The IRQ count after each band: the lines to the next, less 1 (see
; raster_finish); none after the last.
band_latch:
.repeat BANDS - 1, i
    .byte .ident(.sprintf("BAND_%d_START", i + 1)) - .ident(.sprintf("BAND_%d_START", i)) - 1
.endrepeat
    .byte $FF

; Where a band's first bar is drawn: a bar sits at x = 128 at phase 0, so
; the middle line never leans.
band_first_bar:
.repeat BANDS, i
    .byte 128 .mod .ident(.sprintf("BAND_%d_PERIOD", i))
.endrepeat

; A band's horizontal scroll at each phase. Scrolling right by s pixels
; moves the bars s pixels left, so the scroll falls from the spacing to 0 as
; the phase rises, and the bars slide right. Each band's scroll is its own
; spacing's share of the phase, so the steps of a line stay in line.
band_scroll:
.repeat BANDS, band
    .repeat PHASES, phase
        .byte (.ident(.sprintf("BAND_%d_PERIOD", band)) - phase * .ident(.sprintf("BAND_%d_PERIOD", band)) / PHASES) .mod .ident(.sprintf("BAND_%d_PERIOD", band))
    .endrepeat
.endrepeat

; band_scroll's offset for each band.
band_scroll_low:
.repeat BANDS, band
    .byte <(band_scroll + band * PHASES)
.endrepeat
band_scroll_high:
.repeat BANDS, band
    .byte >(band_scroll + band * PHASES)
.endrepeat

template_top:
.repeat TEMPLATES, row
    .byte .ident(.sprintf("TEMPLATE_%d_TOP", row))
.endrepeat
template_bottom:
.repeat TEMPLATES, row
    .byte .ident(.sprintf("TEMPLATE_%d_BOTTOM", row))
.endrepeat
template_line_tiles:
.repeat TEMPLATES, row
    .byte .ident(.sprintf("TEMPLATE_%d_LINE", row)) * TILE_GRID_LINE_TOP
.endrepeat

; ---------------------------------------------------------------------------
; Drawing the templates

.segment "BSS"
template_tiles: .res TEMPLATE_WIDTH     ; one row, built by template_build

.segment "CODE"

; Builds template row A's tiles into template_tiles. Changes A, X and Y.
.proc template_build
    tax
    lda template_line_tiles, x
    sta temp + 4        ; the first tile of the row's kind
    lda template_bottom, x
    pha
    lda template_top, x
    tay
    lda #0
    ldx #TEMPLATE_WIDTH - 1
@clear:
    sta template_tiles, x
    dex
    bpl @clear
    lda #5              ; the top half's bar form counts 5 per step
    jsr add_bars
    pla
    tay
    lda #1              ; the bottom half's counts 1
    jsr add_bars
    ldx #TEMPLATE_WIDTH - 1
@base:
    lda template_tiles, x
    clc
    adc temp + 4
    sta template_tiles, x
    dex
    bpl @base
    rts
.endproc

; Adds band Y's bars to template_tiles: a bar at x puts form x % 8 / 2 + 1,
; times A, into tile x / 8. Changes A, X and Y.
.proc add_bars
    sta temp + 5        ; the half's weight
    lda band_period, y
    sta temp + 6
    lda band_first_bar, y
    sta temp            ; x, low byte...
    lda #0
    sta temp + 1        ; ...and high
@bar:
    ; tile = x / 8
    lda temp + 1
    lsr a
    lda temp
    ror a
    lsr a
    lsr a
    tax
    ; form = (x & 7) / 2 + 1
    lda temp
    and #7
    lsr a
    tay
    iny
    lda #0
@weight:
    clc
    adc temp + 5
    dey
    bne @weight
    clc
    adc template_tiles, x
    sta template_tiles, x
    ; the next bar
    lda temp
    clc
    adc temp + 6
    sta temp
    bcc :+
    inc temp + 1
:
    lda temp + 1        ; stop at x >= 344 ($158)
    beq @bar
    lda temp
    cmp #<(TEMPLATE_WIDTH * 8)
    bcc @bar
    rts
.endproc

; The PPU address of template row A in nametable 0, as X (high) and Y (low).
.proc template_address
    clc
    adc #TEMPLATE_ROW
    ldx #0
    stx temp + 2
    asl a               ; row * 32
    asl a
    asl a
    asl a
    rol temp + 2
    asl a
    rol temp + 2
    tay
    lda temp + 2
    ora #>NAMETABLE_0
    tax
    rts
.endproc

; Writes every template row into both nametables. Rendering must be off.
.proc templates_draw
    lda #0
@row:
    pha
    jsr template_build
    pla
    pha
    jsr template_address
    jsr ppu_address
    ldx #0
@left:
    lda template_tiles, x
    sta PPUDATA
    inx
    cpx #32
    bne @left
    pla
    pha
    jsr template_address
    txa
    ora #>(NAMETABLE_1 - NAMETABLE_0)
    tax
    jsr ppu_address
    ldx #32
@right:
    lda template_tiles, x
    sta PPUDATA
    inx
    cpx #TEMPLATE_WIDTH
    bne @right
    pla
    clc
    adc #1
    cmp #TEMPLATES
    bne @row
    rts
.endproc

; Queues template row A's nametable 0 part (where the stats and about text
; go; the right part, in nametable 1, is never overwritten). Returns carry
; set if the queue was full.
.proc template_queue
    pha
    jsr template_build
    pla
    jsr template_address
    lda #32
    jsr vram_begin
    bcs @done
    ldy #0
@tile:
    lda template_tiles, y
    sta vram_queue, x
    inx
    iny
    cpy #32
    bne @tile
    clc
@done:
    rts
.endproc

; ---------------------------------------------------------------------------
; Planning a frame's raster table
;
; A frame is planned top to bottom as regions: sky, part of nametable 0
; (the HUD, the menu, text) or the grid's bands. Each region after the first
; starts with a split: a change of scroll at that line.

; What the top of the screen shows (lines 0 to the horizon).
TOP_HUD   = 0           ; the HUD, then sky
TOP_MENU  = 1           ; sky, then nametable 0's rows 0-11 from line 16
TOP_LOGO  = 2           ; sky, the logo (rows 0-5) from line 16, sky
TOP_SKY   = 3           ; only sky
TOP_PLAIN = 4           ; nametable 0 from its top, all the way down, no splits

; Each table holds up to SPLITS changes. The two tables sit side by side in
; each array: entry i of table t is at t * SPLITS + i.
SPLITS = 40

.segment "ZEROPAGE"
irq_next:     .res 1    ; the next entry the IRQ handler applies
irq_stage:    .res 1    ; bit 7 set: the next IRQ is the sprite swap's second
swap_at:      .res 1    ; the entry where the shown table swaps sprites, or $FF
swap_page:    .res 1    ; the sprite swap's page, mask and last scroll byte, ready
swap_mask:    .res 1
swap_low:     .res 1
raster_shown: .res 1    ; the table the NMI shows (0 or 1); the other is planned
raster_base:  .res 1    ; the planned table's first entry
raster_count: .res 1    ; entries planned so far
top_mode:     .res 1
grid_drop:    .res 1    ; how far the grid has slid down; GRID_HEIGHT is gone
grid_phase:   .res 2    ; 8.8: the high byte counts PHASES per bar spacing
sky_sway:     .res 1    ; how far the sky has drifted left, 0-15
text_line:    .res 1    ; nonzero: the line where template row 0's text shows
split_nt:     .res 1    ; a scroll position: nametable 0 or 1...
split_x:      .res 1    ; ...x...
split_y:      .res 1    ; ...and y
region_end:   .res 1    ; where the region being planned ends
raster_counted: .res 1  ; entries at the planned table's end with IRQ counts set
rest_was:     .res 1    ; raster_rest_at for the planned table, before this frame

.segment "BSS"
; Per entry: the screen line of the change, the four bytes written there
; (PPUADDR, PPUSCROLL Y, PPUSCROLL X, PPUADDR), and the MMC3 counter's next
; reload value.
raster_line:   .res SPLITS * 2
raster_addr_1: .res SPLITS * 2
raster_y:      .res SPLITS * 2
raster_x:      .res SPLITS * 2
raster_addr_2: .res SPLITS * 2
raster_latch:  .res SPLITS * 2
; Per table: the scroll and nametable for line 0, and the first IRQ's count
; (0: no IRQ).
raster_top_x:  .res 2
raster_top_y:  .res 2
raster_top_nt: .res 2
raster_first:  .res 2
raster_swap_at: .res 2  ; the sprite swap's first entry, or $FF
raster_rest_at: .res 2  ; the entry from which rest_plan's bands are in place, or 0

.segment "CODE"

; Plans the next frame's raster table from top_mode, grid_drop, text_line,
; grid_phase and sky_sway.
.proc raster_build
    lda raster_shown
    eor #1
    beq :+
    lda #SPLITS
:
    sta raster_base
    lda #0
    sta raster_count
    sta raster_counted
    ; One zone of sprites, unless the horizon bar is planned below.
    lda raster_shown
    eor #1
    tax
    lda raster_rest_at, x
    sta rest_was
    lda #0
    sta raster_rest_at, x
    lda #$FF
    sta raster_swap_at, x
    sta zone_top_end
    sta zone_bottom_start

    ; Where the lower part begins: text, or the horizon.
    lda text_line
    bne :+
    lda #HORIZON
:
    sta region_end

    lda top_mode
    cmp #TOP_PLAIN
    bne @hud
    jsr set_nametable_0
    jsr raster_top
    jmp raster_finish
@hud:
    cmp #TOP_HUD
    bne @menu
    jsr set_nametable_0
    jsr raster_top      ; the HUD's three rows...
    lda #24
    jsr sky_from        ; ...then sky
    jmp @lower
@menu:
    lda region_end      ; sky first, until line 16 or all the way down
    pha
    lda top_mode
    cmp #TOP_SKY
    beq :+
    lda #16
    sta region_end
:
    lda #0
    jsr sky_from
    pla
    sta region_end
    lda top_mode
    cmp #TOP_SKY
    beq @lower
    jsr set_nametable_0 ; the menu, or the logo...
    lda #16
    jsr raster_split
    lda top_mode
    cmp #TOP_MENU
    beq @lower
    lda #64             ; ...and only the logo's rows, then sky
    jsr sky_from

@lower:
    lda text_line
    beq @grid
    jsr set_nametable_0 ; text written over the template rows' left half
    lda #TEMPLATE_ROW * 8
    sta split_y
    lda text_line
    jsr raster_split
    lda #240
    sta region_end
    lda text_line
    clc
    adc #TEMPLATES * 8
    bcs @done
    jsr sky_from
    jmp raster_finish

@grid:
    lda #240
    sta region_end
    lda #0
    sta split_nt
    lda grid_drop
    bne @dropped
    ; At rest. The horizon bar, as far as SWAP_BAND, on a frame of the game
    ; with more sprites than one set holds (swap_decide)...
    lda swap_wanted
    beq @whole
    lda screen
    cmp #SCREEN_PLAY
    bcc @whole
    cmp #SCREEN_DEATH + 1
    bcs @whole
    jsr swap_plan
    jmp @rest
@whole:
    ; ...and otherwise those bands as they are, under one set of sprites.
    ldx #0
@upper:
    stx temp + 4
    jsr band_position
    ldx temp + 4
    lda band_start, x
    clc
    adc #HORIZON
    jsr raster_split
    ldx temp + 4
    inx
    cpx #SWAP_BAND + 1
    bne @upper
@rest:
    jsr rest_plan       ; the bands below
    jmp raster_finish
@dropped:
    clc
    adc #HORIZON
    sta region_end
    lda #HORIZON        ; sky above the dropped grid
    jsr sky_from
    lda #240
    sta region_end
    lda #0
    sta split_nt
    ldx #0
@band:
    lda band_start, x
    clc
    adc grid_drop
    bcs @done
    adc #HORIZON
    bcs @done
    cmp #LAST_SPLIT + 1
    bcs @done
    pha                 ; the band's first line
    jsr band_position
    pla
    stx temp + 4
    jsr raster_split
    ldx temp + 4
    inx
    cpx #BANDS
    bne @band
@done:
    jmp raster_finish
.endproc

; split_x and split_y: band X's scroll at this frame's phase. Changes A
; and Y.
.proc band_position
    lda band_y, x
    sta split_y
    lda band_scroll_low, x
    sta pointer
    lda band_scroll_high, x
    sta pointer + 1
    ldy grid_phase + 1
    lda (pointer), y
    sta split_x
    rts
.endproc

; Plans the horizon bar: four entries, which the IRQ handler takes together
; (see "The sprite swap"), and the sprites' two zones. The first two only
; time the handler's two IRQs, for SWAP_OFF less 2 and SWAP_OFF; the third
; is the scroll for the one line of background before the sprites return,
; the last line of the band the bar covers; the fourth is SWAP_BAND's.
.proc swap_plan
    lda #SWAP_OFF - 2
    jsr raster_split
    lda raster_shown
    eor #1
    tay
    lda raster_base
    clc
    adc raster_count
    sec
    sbc #1
    sta raster_swap_at, y
    lda #SWAP_OFF
    jsr raster_append
    ldx #SWAP_BAND - 1
    jsr band_position
    lda split_y
    clc
    adc #SWAP_BG - HORIZON - .ident(.sprintf("BAND_%d_START", ::SWAP_BAND - 1))
    sta split_y
    lda #SWAP_BG
    jsr raster_append
    ldx #SWAP_BAND
    jsr band_position
    lda #SWAP_ON
    jsr raster_append
    lda #SWAP_OFF       ; sprites above the bar: top lines before it
    sta zone_top_end
    lda #SWAP_ON - 15   ; below: any 16-line sprite that reaches SWAP_ON
    sta zone_bottom_start
    rts
.endproc
.assert .ident(.sprintf("BAND_%d_START", SWAP_BAND)) = SWAP_ON - HORIZON, error, "SWAP_BAND must start at SWAP_ON"

; Plans the bands below the horizon bar while the grid is at rest, which is
; nearly every frame, and so is written to cost as little as it can. Only a
; band's horizontal scroll changes from frame to frame: its line, its row
; and its IRQ count are the same every time, so they are written once, when
; the table last held something else there (raster_rest_at), and each
; frame's part is one short run of instructions per band, with the band's
; own numbers assembled in.
REST_BANDS = BANDS - SWAP_BAND - 1

.proc rest_plan
    lda raster_shown
    eor #1
    tay
    lda raster_count
    cmp #SPLITS - REST_BANDS + 1
    bcc :+
    rts                 ; no room (no layout comes near)
:
    clc
    adc raster_base
    tax
    cmp rest_was
    beq @scroll
    ; What never changes.
    stx temp
    ldy #SWAP_BAND + 1
@band:
    lda band_start, y
    clc
    adc #HORIZON
    sta raster_line, x
    lda #0
    sta raster_addr_1, x    ; nametable 0
    lda band_y, y
    sta raster_y, x
    lda band_latch, y
    sta raster_latch, x
    inx
    iny
    cpy #BANDS
    bne @band
    ldx temp
    lda raster_shown
    eor #1
    tay
@scroll:
    txa
    sta raster_rest_at, y
    ldy grid_phase + 1
.repeat ::REST_BANDS, i
    lda band_scroll + (SWAP_BAND + 1 + i) * PHASES, y
    sta raster_x + i, x
    lsr a
    lsr a
    lsr a
    ora #(((TEMPLATE_ROW + .ident(.sprintf("BAND_%d_ROW", ::SWAP_BAND + 1 + i))) * 8) & $38) << 2
    sta raster_addr_2 + i, x
.endrepeat
    lda raster_count
    clc
    adc #REST_BANDS
    sta raster_count
    lda #REST_BANDS
    sta raster_counted
    rts
.endproc

; split_nt, split_x and split_y: nametable 0's top.
.proc set_nametable_0
    lda #0
    sta split_nt
    sta split_x
    sta split_y
    rts
.endproc

; split_nt and split_x: the sky's horizontal scroll. The sky is nametable 1,
; drifted left by sky_sway into nametable 0's last two columns, which hold
; sky in every layout of the top rows.
.proc sky_scroll
    lda sky_sway
    beq @still
    eor #$FF
    clc
    adc #1              ; 256 - sway, in nametable 0
    sta split_x
    lda #0
    sta split_nt
    rts
@still:
    sta split_x
    lda #1
    sta split_nt
    rts
.endproc

; Plans sky from line A (0: the top of the screen) to region_end. The sky's
; row at line L is L mod 96 wherever it shows, so its stars stay put, and
; at each multiple of 96 it starts again, before reaching the templates.
.proc sky_from
    cmp region_end
    bcs @done
    sta temp + 5        ; this split's line
    jsr sky_scroll
    lda temp + 5
@mod:
    cmp #SKY_LINES
    bcc :+
    sbc #SKY_LINES
    bcs @mod
:
    sta split_y
    lda temp + 5
    bne :+
    jsr raster_top
    jmp @next
:
    jsr raster_split
@next:
    lda temp + 5        ; the next multiple of 96
    sec
    sbc split_y
    clc
    adc #SKY_LINES
    bcs @done
    cmp #LAST_SPLIT + 1
    bcs @done
    jmp sky_from
@done:
    rts
.endproc

; Sets the planned table's scroll for line 0 to split_nt, split_x, split_y.
.proc raster_top
    lda raster_shown
    eor #1
    tax
    lda split_nt
    sta raster_top_nt, x
    lda split_x
    sta raster_top_x, x
    lda split_y
    sta raster_top_y, x
    rts
.endproc

; Plans a change to split_nt, split_x and split_y at line A. A change less
; than 3 lines after the last replaces it (the IRQ handler needs that long), and
; past the table's end changes are dropped. Changes A, X and Y.
.proc raster_split
    sta temp + 6
    lda raster_count
    beq @append
    clc
    adc raster_base
    tax
    dex                 ; the last entry
    lda raster_line, x
    clc
    adc #2
    cmp temp + 6
    bcs @store          ; under 3 lines apart: replace it
@append:
    lda temp + 6
    jmp raster_append
@store:
    jmp raster_store
.endproc

; Plans a change at line A like raster_split, however close the last one
; is: for the sprite swap's entries, which the IRQ handler times itself.
.proc raster_append
    sta temp + 6
    lda raster_count
    cmp #SPLITS
    bcs @done
    inc raster_count
    clc
    adc raster_base
    tax
    jmp raster_store
@done:
    rts
.endproc

; Stores split_nt, split_x and split_y for line temp + 6 in entry X.
.proc raster_store
    lda temp + 6
    sta raster_line, x
    lda split_nt
    asl a
    asl a
    sta raster_addr_1, x    ; the nametable bits, in the address's high byte
    lda split_y
    sta raster_y, x
    lda split_x
    sta raster_x, x
    ; The address's low byte: coarse y's low 3 bits, then coarse x.
    lsr a
    lsr a
    lsr a
    sta temp + 7
    lda split_y
    and #$38
    asl a
    asl a
    ora temp + 7
    sta raster_addr_2, x
    rts
.endproc

; Fills in the planned table's IRQ counts. The IRQ for a change at line S
; comes at line S - 2 (handler time to reach the end of line S - 1), and the
; counter reloads one line after an IRQ, so each count is the gap to the
; next change less 1. The first IRQ is counted from the pre-render line.
.proc raster_finish
    lda raster_shown
    eor #1
    tay                 ; the planned table
    lda raster_count
    bne @changes
    sta raster_first, y ; 0: no IRQ
    rts
@changes:
    ldx raster_base
    lda raster_line, x
    sec
    sbc #1
    sta raster_first, y
    lda raster_count
    clc
    adc raster_base
    sec
    sbc raster_counted  ; rest_plan's entries have their counts already
    sta temp
    lda raster_counted
    bne @entry
    dec temp            ; the last entry
@entry:
    cpx temp
    beq @last
    lda raster_line + 1, x
    clc
    sbc raster_line, x  ; with carry clear: next - this - 1
    sta raster_latch, x
    inx
    bne @entry
@last:
    lda raster_counted
    bne :+
    lda #$FF            ; after the last change: no IRQ this frame
    sta raster_latch, x
:
    rts
.endproc

; Shows the table the frame loop has just finished. Runs in the NMI.
.proc raster_swap
    lda raster_shown
    eor #1
    sta raster_shown
    rts
.endproc

; Sets the scroll for the top of the picture and arms the first IRQ. Runs
; in the NMI, after everything else has written to the PPU.
.proc raster_start
    ldx raster_shown
    bit PPUSTATUS
    lda raster_top_x, x
    sta PPUSCROLL
    lda raster_top_y, x
    sta PPUSCROLL
    lda raster_top_nt, x
    ora #CTRL_GAME
    sta PPUCTRL
    sta MMC3_IRQ_DISABLE
    lda #0
    sta irq_stage
    lda raster_swap_at, x
    sta swap_at
    lda raster_first, x
    beq @done
    sta MMC3_IRQ_LATCH
    sta MMC3_IRQ_RELOAD
    sta MMC3_IRQ_ENABLE
    lda #0
    cpx #0
    beq :+
    lda #SPLITS
:
    sta irq_next
@done:
    rts
.endproc

; ---------------------------------------------------------------------------
; The IRQ: a change of scroll, timed to land in the horizontal blank at the
; end of the line before the change.
;
; The MMC3 raises the IRQ at dot 260 or so of line S - 2, when the PPU
; fetches the first sprite pattern. The handler arms the next IRQ at once
; (the counter reloads at the next line's dot 260), then prepares the
; scroll in the PPU's temporary address register, which nothing reads
; mid-line. Then it waits, so that its last two writes land in the next
; line's horizontal blank (dots 257-320): PPUSCROLL's x sets the fine x
; scroll at once, and the second PPUADDR write copies the whole address
; into the PPU's current address, so line S shows the new position from its
; first pixel.
;
; IRQ_DELAY was set by tracing the writes' dots (nes trace): the x write
; lands between dots 277 and 295 and the address between 289 and 307, as
; the instruction the IRQ interrupts moves its start by up to 18 dots.
IRQ_DELAY = 7

; The handlers below count cycles, and a taken branch costs one more when
; it lands in another 256-byte page than the instruction after it. So they
; have a segment of their own that starts on a page, where code added
; elsewhere cannot move them, and each loop checks that it is in one page.
.segment "TIMED"

; Burns 5 * count + 1 cycles. Changes Y.
.macro wait_y count
    .local turn, past
    ldy #count
turn:
    dey
    bne turn
past:
    .assert >turn = >past, error, "a timed loop crosses a page: move it"
.endmacro

.proc irq
    bit irq_stage
    bpl :+
    jmp swap_blank          ; the sprite swap's second IRQ
:
    pha
    txa
    pha
    tya
    pha
    ldx irq_next
    cpx swap_at
    bne :+
    jmp swap_arm
:
    lda raster_latch, x
    sta MMC3_IRQ_LATCH
    sta MMC3_IRQ_DISABLE    ; acknowledge...
    sta MMC3_IRQ_ENABLE     ; ...and stay on
    lda raster_addr_1, x
    sta PPUADDR             ; the nametable
    lda raster_y, x
    sta PPUSCROLL           ; y
    ldy raster_addr_2, x
    lda raster_x, x
    inx
    stx irq_next
    ldx #IRQ_DELAY
@wait:
    dex
    bne @wait
@waited:
    .assert >@wait = >@waited, error, "a timed loop crosses a page: move it"
    sta PPUSCROLL           ; x: the fine scroll changes now...
    sty PPUADDR             ; ...and the address is complete
    pla
    tay
    pla
    tax
    pla
    rti
.endproc

; ---------------------------------------------------------------------------
; The sprite swap: 64 more sprites for the lower part of the picture, on
; the frames that want them (swap_decide in sprites.s).
;
; OAM holds 64 sprites, and the PPU reads it on every line it draws, so it
; can only be written while the picture is off. Here it is switched off in
; the middle of the frame, at the horizon, for as long as a second sprite
; DMA takes (513 cycles, four and a half lines), and those lines become a
; bar of one colour between the sky and the grid:
;
;   SWAP_OFF - 1  the last line with the upper sprites; the picture goes
;                 off as it ends
;   SWAP_OFF      black: the backdrop, like the sky around it
;   HORIZON...    the bar: with the picture off the PPU shows the backdrop,
;                 unless its address register points into the palette, when
;                 it shows that colour; so the handler points it at the
;                 grid's. The sprite DMA runs under these lines
;   SWAP_BG       the background is back, a line of the grid, without
;                 sprites: the PPU chooses a line's sprites during the line
;                 before, which it did not draw
;   SWAP_ON       the lower sprites, and the grid's scroll goes on as usual
;
; Switching the picture off in mid-frame can corrupt OAM, and later the
; sprites, unless it happens while both of the PPU's OAM pointers are 0:
; about dots 320-340 of a line, a window of 7 CPU cycles. An IRQ alone
; cannot hit it, because the CPU finishes its instruction first, up to 7
; cycles. So the swap takes two IRQs. The first, two lines early, arms the
; second and then runs nothing but 2-cycle NOPs with interrupts enabled; the
; second therefore arrives within one cycle of the same moment every frame,
; and every write after it is timed from there by counting cycles.
;
; While the picture is off the MMC3's counter is not clocked by the PPU's
; fetches, and can be by the address register's changes, so the handler
; turns the MMC3's IRQ off for the bar and reloads the counter once the
; picture is back, after the line's last sprite fetch.
;
; The delays were set by tracing the writes' dots (the swap's test in
; crates/nes-trace/tests/gorlorn_raster.rs holds them to their windows);
; retime them if anything before them in the handler changes.
;
; References:
;   https://www.nesdev.org/wiki/Errata#Sprites
;   https://www.nesdev.org/wiki/PPU_palettes#Backdrop_override
;   https://www.nesdev.org/wiki/PPU_registers#OAMDMA
;   https://www.nesdev.org/wiki/MMC3#IRQ_Specifics

SWAP_DELAY_OFF     = 18
SWAP_DELAY_BAR     = 10
SWAP_DELAY_COUNTER = 1
SWAP_DELAY_ON      = 12
SWAP_NOPS = 100             ; 200 cycles: until the second IRQ and past it

; The first IRQ, at SWAP_OFF - 3, reached from irq with the registers saved
; and X the swap's first entry.
.proc swap_arm
    lda raster_latch, x     ; 1: the next IRQ comes two lines on
    sta MMC3_IRQ_LATCH
    sta MMC3_IRQ_DISABLE
    sta MMC3_IRQ_ENABLE
    lda #$80
    sta irq_stage
    cli
    .res ::SWAP_NOPS, $EA     ; nop
    ; The second IRQ never came (it always does): carry on without the bar.
    sei
    lda #0
    sta irq_stage
    sta MMC3_IRQ_DISABLE
    jmp swap_leave
.endproc

; The second IRQ, at SWAP_OFF - 1: everything else, in one go.
.proc swap_blank
    pla                     ; drop this IRQ's return into the NOPs: the
    pla                     ; registers the first IRQ saved are next on
    pla                     ; the stack
    lda #0
    sta irq_stage
    sta MMC3_IRQ_DISABLE    ; acknowledge, and no IRQ during the bar
    wait_y SWAP_DELAY_OFF
    nop
    nop
    sta PPUMASK             ; off, as the line ends (dots 320-340)

    ; While that line goes by: what the picture's return will need, put
    ; where it costs the least time to fetch, because the sprite DMA has
    ; to end before the horizontal blank the picture returns in.
    sta OAMADDR             ; 0, for the DMA
    ldx irq_next
    ldy raster_shown
    lda oam_bottom_page, y
    sta swap_page
    lda mask_shown
    and #<~MASK_SPRITES
    sta swap_mask
    lda raster_addr_2 + 2, x
    sta swap_low
    wait_y SWAP_DELAY_BAR
    nop
    lda #>BAR_COLOUR
    ldy #<BAR_COLOUR
    sta PPUADDR             ; in the next line's horizontal blank: the bar
    sty PPUADDR             ; starts with the line after

    ; The scroll for SWAP_BG (the third entry), all but its last write,
    ; which would end the bar: only the PPU's temporary address changes.
    lda raster_addr_1 + 2, x
    sta PPUADDR
    lda raster_y + 2, x
    sta PPUSCROLL
    lda raster_x + 2, x
    sta PPUSCROLL

    ; The lower sprites.
    ldy swap_mask
    ldx swap_low
    lda swap_page
    sta OAMDMA
    nop
    nop
    nop
    nop
    nop
    stx PPUADDR             ; in the horizontal blank: the bar ends...
    sty PPUMASK             ; ...and the background is on for the next line
    ldx irq_next
    ; The counter again, once this line's sprite fetches are over: it
    ; reloads on the next line and counts to the next change from there.
    wait_y SWAP_DELAY_COUNTER
    lda raster_latch + 3, x
    sta MMC3_IRQ_LATCH
    sta MMC3_IRQ_RELOAD
    sta MMC3_IRQ_ENABLE

    ; The sprites on for SWAP_ON, at its scroll (the fourth entry).
    lda raster_addr_1 + 3, x
    sta PPUADDR
    lda raster_y + 3, x
    sta PPUSCROLL
    wait_y SWAP_DELAY_ON
    ldy raster_addr_2 + 3, x
    lda raster_x + 3, x
    sta PPUSCROLL           ; in the horizontal blank, like any change
    sty PPUADDR
    lda mask_shown
    sta PPUMASK
    txa
    clc
    adc #4
    sta irq_next
.endproc

; Back from the first IRQ, to the frame loop.
.proc swap_leave
    pla
    tay
    pla
    tax
    pla
    rti
.endproc

.segment "CODE"
