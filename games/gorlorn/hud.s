; The HUD: the high score and score on the left, the health bar on the
; right, in nametable 0's top three rows. Stars fill the cells nothing else
; uses, as the original drew its HUD over the night sky.

HUD_HIGH_ROW     = 1
HUD_SCORE_ROW    = 2
HUD_NUMBER_WIDTH = DIGITS
HUD_HIGH_COLUMN  = 12   ; after "HIGH SCORE "
HUD_SCORE_COLUMN = 7    ; after "SCORE "
HUD_TEXT_END     = 22   ; text and numbers stay left of this column
HUD_BAR_COLUMN   = 19   ; the bar's left cap, then 9 segments, then its right cap
HUD_BAR_SEGMENTS = 9

TILE_BAR_LEFT  = $B0    ; hud.png, after the font in the text bank
TILE_BAR_RIGHT = $B1
TILE_BAR_EMPTY = $B2    ; a segment holding 0 pixels of health; $BA holds 8

; The HUD's attributes (nametable 0's first attribute row): the bar's
; cells, columns 18-29 of rows 2-3, use background palette 2.
.define HUD_ATTRIBUTES $00, $00, $00, $00, $80, $A0, $A0, $20

.segment "ZEROPAGE"
hud_score_dirty:  .res 1        ; nonzero: the score needs redrawing
hud_health_dirty: .res 1

.segment "BSS"
row_buffer: .res 32             ; a nametable row being built
bar_tiles:  .res HUD_BAR_SEGMENTS

.segment "CODE"

; Adds 2 to the chain in A to the score, with a popup at (fire_x, fire_y).
.proc hud_add_points
    pha
    tax
    lda pow2_low, x
    sta pointer2
    lda pow2_high, x
    sta pointer2 + 1
    point_at game_score
    jsr digits_add
    lda #1
    sta hud_score_dirty
    pla
    jmp popup_add
.endproc

; Queues what changed in the HUD, as far as the queue has room; the rest
; waits for the next frame.
.proc hud_update
    lda hud_score_dirty
    beq @health
    point2_at game_score
    clc
    jsr format_number
    ldx #>(NAMETABLE_0 + HUD_SCORE_ROW * 32 + HUD_SCORE_COLUMN)
    ldy #<(NAMETABLE_0 + HUD_SCORE_ROW * 32 + HUD_SCORE_COLUMN)
    lda #HUD_NUMBER_WIDTH
    jsr vram_number
    bcs @health
    lda #0
    sta hud_score_dirty
@health:
    lda hud_health_dirty
    beq @done
    ldx #>(NAMETABLE_0 + HUD_SCORE_ROW * 32 + HUD_BAR_COLUMN + 1)
    ldy #<(NAMETABLE_0 + HUD_SCORE_ROW * 32 + HUD_BAR_COLUMN + 1)
    lda #HUD_BAR_SEGMENTS
    jsr vram_begin
    bcs @done
    jsr bar_build
    ldy #0
@segment:
    lda bar_tiles, y
    sta vram_queue, x
    inx
    iny
    cpy #HUD_BAR_SEGMENTS
    bne @segment
    lda #0
    sta hud_health_dirty
@done:
    rts
.endproc

; Builds the health bar's segments in bar_tiles: each holds what is left of
; the health after the segments before it, up to 8 pixels.
.proc bar_build
    lda hero_health
    sta temp + 4
    ldy #0
@segment:
    lda temp + 4
    cmp #8
    bcc :+
    lda #8
:
    sta temp + 5
    clc
    adc #TILE_BAR_EMPTY
    sta bar_tiles, y
    lda temp + 4
    sec
    sbc temp + 5
    sta temp + 4
    iny
    cpy #HUD_BAR_SEGMENTS
    bne @segment
    rts
.endproc

; Builds HUD row A (0-2) in row_buffer.
.proc hud_build_row
    sta temp + 4
    jsr star_row
    lda temp + 4
    beq @done           ; row 0: only stars
    ldx #HUD_TEXT_END - 1
    lda #0
@clear:
    sta row_buffer, x
    dex
    bpl @clear
    lda temp + 4
    cmp #HUD_HIGH_ROW
    bne @score
    ldx #0
@high_label:
    lda high_score_label, x
    sta row_buffer + 1, x
    inx
    cpx #high_score_label_end - high_score_label
    bne @high_label
    point2_at save_high_score
    clc
    jsr format_number
    ldx #HUD_HIGH_COLUMN
    jmp copy_number
@score:
    ldx #0
@score_label:
    lda score_label, x
    sta row_buffer + 1, x
    inx
    cpx #score_label_end - score_label
    bne @score_label
    lda #TILE_BAR_LEFT
    sta row_buffer + HUD_BAR_COLUMN
    lda #TILE_BAR_RIGHT
    sta row_buffer + HUD_BAR_COLUMN + HUD_BAR_SEGMENTS + 1
    jsr bar_build
    ldy #HUD_BAR_SEGMENTS - 1
@segment:
    lda bar_tiles, y
    sta row_buffer + HUD_BAR_COLUMN + 1, y
    dey
    bpl @segment
    point2_at game_score
    clc
    jsr format_number
    ldx #HUD_SCORE_COLUMN
    jmp copy_number
@done:
    rts
.endproc

; Copies number_text into row_buffer from column X.
.proc copy_number
    ldy #0
@tile:
    cpy number_length
    beq @done
    lda number_text, y
    sta row_buffer, x
    inx
    iny
    bne @tile
@done:
    rts
.endproc

; Fills row_buffer with the stars of nametable row A.
.proc star_row
    sta temp + 3
    ldy #31
@cell:
    lda temp + 3
    jsr star_at
    sta row_buffer, y
    dey
    bpl @cell
    rts
.endproc

; Returns the sky's tile for nametable row A, column Y: the same wherever
; that cell is drawn, from a scattered table indexed by
; (13 row + 7 column) mod 64. Keeps Y; changes X.
.proc star_at
    sta temp + 7
    asl a               ; 13 row = (2 row + row) * 4 + row
    clc
    adc temp + 7
    asl a
    asl a
    clc
    adc temp + 7
    sta temp + 7
    sty temp + 6        ; 7 column = 8 column - column
    tya
    asl a
    asl a
    asl a
    sec
    sbc temp + 6
    clc
    adc temp + 7
    and #63
    tax
    lda star_table, x
    rts
.endproc

; Writes HUD row A to nametable 0. Rendering must be off.
.proc hud_draw_row
    pha
    jsr hud_build_row
    pla
    jmp ppu_row_buffer
.endproc

; Writes row_buffer to nametable 0's row A. Rendering must be off.
.proc ppu_row_buffer
    jsr row_address
    jsr ppu_address
    ldx #0
@tile:
    lda row_buffer, x
    sta PPUDATA
    inx
    cpx #32
    bne @tile
    rts
.endproc

; Queues row_buffer for nametable 0's row A. Returns carry set if the queue
; was full.
.proc queue_row_buffer
    jsr row_address
    lda #32
    jsr vram_begin
    bcs @done
    ldy #0
@tile:
    lda row_buffer, y
    sta vram_queue, x
    inx
    iny
    cpy #32
    bne @tile
    clc
@done:
    rts
.endproc

; The PPU address of nametable 0's row A, as X (high) and Y (low).
.proc row_address
    ldx #0
    stx temp + 2
    asl a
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

.segment "RODATA"
high_score_label: .byte "HIGH SCORE"
high_score_label_end:
score_label: .byte "SCORE"
score_label_end:

hud_attributes: .byte HUD_ATTRIBUTES

; Stars ($4B-$52 in world.png) among blank cells.
star_table:
    .byte $00, $00, $4B, $00, $00, $00, $00, $4F, $00, $00, $00, $4D, $00, $00, $00, $00
    .byte $4C, $00, $00, $00, $00, $51, $00, $00, $00, $00, $4E, $00, $00, $00, $4B, $00
    .byte $00, $52, $00, $00, $00, $00, $00, $4D, $00, $00, $00, $00, $50, $00, $00, $00
    .byte $00, $4C, $00, $00, $00, $00, $4E, $00, $00, $00, $00, $4B, $00, $00, $00, $51

; 2 to the n, for n = 0-20, as decimal counters. POW10_i is 10 to the i.
POW10_0 = 1
.repeat DIGITS - 1, i
    .ident(.sprintf("POW10_%d", i + 1)) = .ident(.sprintf("POW10_%d", i)) * 10
.endrepeat
pow2_digits:
.repeat MAX_CHAIN + 1, n
    .repeat DIGITS, d
        .byte ((1 << n) / .ident(.sprintf("POW10_%d", DIGITS - 1 - d))) .mod 10
    .endrepeat
.endrepeat
pow2_low:
.repeat MAX_CHAIN + 1, n
    .byte <(pow2_digits + n * DIGITS)
.endrepeat
pow2_high:
.repeat MAX_CHAIN + 1, n
    .byte >(pow2_digits + n * DIGITS)
.endrepeat
