; Levels: loading one from its program bank (levels.s) into the sim's
; state, and each world's colours.

.segment "ZEROPAGE"
level_number: .res 1    ; 0 to LEVEL_COUNT - 1, in world order
level_world:  .res 1    ; 0 to WORLD_COUNT - 1
level_in_world: .res 1  ; 0 to 24
text_pointer: .res 2    ; the level's message, in bank text_bank
text_bank:    .res 1

.segment "BSS"
piece_palette: .res 32  ; the background palette of each board piece, this world

.segment "CODE"

; Puts program bank A at $8000 (R6).
.proc bank_data
    sta bank_r6
    lda #MMC3_R6
    sta bank_select     ; the NMI puts this back if it changes the select
    sta MMC3_BANK_SELECT
    lda bank_r6
    sta MMC3_BANK_DATA
    rts
.endproc

; Sets level_world and level_in_world from level_number.
.proc level_place
    ldx #WORLD_COUNT - 1
@world:
    lda level_number
    cmp world_first, x
    bcs @found
    dex
    bne @world
@found:
    stx level_world
    sec
    sbc world_first, x
    sta level_in_world
    rts
.endproc

; Loads level level_number: the bars' sizes, Rosco's constants, the time to
; beat and the board, and points text_pointer at its message.
.proc level_load
    jsr level_place
    ldx level_number
    lda level_bank, x
    sta text_bank
    jsr bank_data
    lda level_lo, x
    sta pointer
    lda level_hi, x
    sta pointer + 1
    ldy #0
@header:
    lda (pointer), y
    sta level_header, y
    iny
    cpy #LEVEL_HEADER_SIZE
    bne @header
    ; The board, as runs of (run - 1) << 5 | tile id (31 for empty).
    ldx #0
@run:
    lda (pointer), y
    iny
    sta s_temp
    and #%00011111
    cmp #31
    bne :+
    lda #T_EMPTY
:   sta s_temp + 1
    lda s_temp
    lsr a
    lsr a
    lsr a
    lsr a
    lsr a
    sta s_temp          ; run less one
    lda s_temp + 1
@cell:
    sta board, x
    inx
    dec s_temp
    bpl @cell
    cpx #CELLS
    bcc @run
    tya
    clc
    adc pointer
    sta text_pointer
    lda pointer + 1
    adc #0
    sta text_pointer + 1
    ; This world's piece palettes.
    lda level_world
    asl a
    asl a
    asl a
    asl a
    asl a
    tax
    ldy #0
@palette:
    lda world_piece_palette, x
    sta piece_palette, y
    inx
    iny
    cpy #32
    bne @palette
    rts
.endproc

; The record's header, copied in field order (levels.s): sizes, Rosco's
; constants, the time to beat.
level_header      = bar_size
LEVEL_HEADER_SIZE = 14
.assert lair_ticks = bar_size + 2 && period_ms = bar_size + 4 && period_ticks = bar_size + 6 && interval_ticks = bar_size + 8 && steal_amount = bar_size + 10 && speedup_percent = bar_size + 11 && time_to_beat = bar_size + 12, error, "level_header's fields are out of order"

.segment "RODATA"

; Each world's background palettes. P0 (yellows: Crony, Fatty, the brown
; block) and P3 (greys: Skully, blocks, ramps, the mine, weights, the bomb)
; are the same everywhere; P1 keeps Crazy's green and P2 Fangie's red and
; white, beside the colours of the world's thingies. Then the sprites:
; cursor and bars, Rosco, the map's marks, the stump and bank.
world_palettes:
    .byte $0F, $27, $38, $17,  $0F, $2A, $1A, $26,  $0F, $16, $30, $13,  $0F, $00, $10, $30
    .byte $0F, $30, $16, $12,  $0F, $00, $10, $30,  $0F, $30, $27, $2A,  $0F, $30, $16, $27
    .byte $0F, $27, $38, $17,  $0F, $2A, $21, $11,  $0F, $16, $30, $24,  $0F, $00, $10, $30
    .byte $0F, $30, $16, $12,  $0F, $00, $10, $30,  $0F, $30, $27, $2A,  $0F, $30, $16, $27
    .byte $0F, $27, $38, $17,  $0F, $2A, $1A, $12,  $0F, $16, $30, $24,  $0F, $00, $10, $30
    .byte $0F, $30, $16, $12,  $0F, $00, $10, $30,  $0F, $30, $27, $2A,  $0F, $30, $16, $27
    .byte $0F, $27, $38, $17,  $0F, $2A, $1A, $21,  $0F, $16, $30, $24,  $0F, $00, $10, $30
    .byte $0F, $30, $16, $12,  $0F, $00, $10, $30,  $0F, $30, $27, $2A,  $0F, $30, $16, $27
    .byte $0F, $27, $38, $17,  $0F, $2A, $1A, $11,  $0F, $16, $30, $14,  $0F, $00, $10, $30
    .byte $0F, $30, $16, $12,  $0F, $00, $10, $30,  $0F, $30, $27, $2A,  $0F, $30, $16, $27
    .byte $0F, $27, $38, $17,  $0F, $2A, $1A, $11,  $0F, $16, $30, $26,  $0F, $00, $10, $30
    .byte $0F, $30, $16, $12,  $0F, $00, $10, $30,  $0F, $30, $27, $2A,  $0F, $30, $16, $27

; Each world's palette per board piece (piece n is tile id n for 1-27, 0
; the empty cell, 28 the bomb), as art/pieces<world>.png is drawn.
world_piece_palette:
    .byte 3,0,2,1,1,2,0, 0,1,0,2,3, 3,3,3,3, 3,3,3,3, 3,0,3, 3,3,3,3,3, 3,3,3,3
    .byte 3,1,2,0,0,0,2, 0,1,0,2,3, 3,3,3,3, 3,3,3,3, 3,0,3, 3,3,3,3,3, 3,3,3,3
    .byte 3,1,2,0,1,2,2, 0,1,0,2,3, 3,3,3,3, 3,3,3,3, 3,0,3, 3,3,3,3,3, 3,3,3,3
    .byte 3,1,3,2,2,2,1, 0,1,0,2,3, 3,3,3,3, 3,3,3,3, 3,0,3, 3,3,3,3,3, 3,3,3,3
    .byte 3,1,1,0,3,2,2, 0,1,0,2,3, 3,3,3,3, 3,3,3,3, 3,0,3, 3,3,3,3,3, 3,3,3,3
    .byte 3,1,3,1,2,2,0, 0,1,0,2,3, 3,3,3,3, 3,3,3,3, 3,0,3, 3,3,3,3,3, 3,3,3,3
