; Text: which tile shows each character, and numbers shown in decimal.
;
; The font is in the shared background bank (common.png), tiles $80-$C9:
; capitals, small letters, digits, then ! " $ ' ( ) , - . : ? /. A space is
; tile 0, which is blank in every background bank. A string ends with
; TEXT_END, a line of a level's message with LINE_END.

; (ASCII codes, not 'A': a character constant is itself translated by the
; charmap, which changes as these loops run.)
.repeat 26, i
    .charmap $41 + i, $80 + i
    .charmap $61 + i, $9A + i
.endrepeat
.repeat 10, i
    .charmap $30 + i, $B4 + i
.endrepeat
.charmap $21, $BE       ; !
.charmap $22, $BF       ; "
.charmap $24, $C0       ; $
.charmap $27, $C1       ; '
.charmap $28, $C2       ; (
.charmap $29, $C3       ; )
.charmap $2C, $C4       ; ,
.charmap $2D, $C5       ; -
.charmap $2E, $C6       ; .
.charmap $3A, $C7       ; :
.charmap $3F, $C8       ; ?
.charmap $2F, $C9       ; /
.charmap $25, $D8       ; %
.charmap $2B, $D9       ; +
.charmap $20, $00       ; space

TILE_DIGIT_0 = $B4
TILE_MINUS   = $C5
TILE_TIMES   = $CA      ; the "x" of a count
TILE_POINTER = $CB
TILE_STAR    = $CC
TILE_CHECK   = $CD
TILE_DOT     = $CE      ; Rosco's track
TILE_FRAME   = $D0      ; a panel's frame: corners and edges, $D0-$D7
LINE_END     = $FE
TEXT_END     = $FF

; The frame's tiles, by part.
FRAME_TOP_LEFT     = TILE_FRAME
FRAME_TOP          = TILE_FRAME + 1
FRAME_TOP_RIGHT    = TILE_FRAME + 2
FRAME_LEFT         = TILE_FRAME + 3
FRAME_RIGHT        = TILE_FRAME + 4
FRAME_BOTTOM_LEFT  = TILE_FRAME + 5
FRAME_BOTTOM       = TILE_FRAME + 6
FRAME_BOTTOM_RIGHT = TILE_FRAME + 7

; A string to draw at a nametable row and column: its PPU address, then
; its tiles.
.macro text_at row, column, string
    .dbyt NAMETABLE_0 + (row) * 32 + (column)
    .byte string, TEXT_END
.endmacro

; The same, on nametable 1 (the pause screen, the level preview).
.macro text_on_1 row, column, string
    .dbyt NAMETABLE_1 + (row) * 32 + (column)
    .byte string, TEXT_END
.endmacro

NUMBER_TEXT_MAX = 9     ; a sign and eight digits

.segment "BSS"
number_text:   .res NUMBER_TEXT_MAX
number_length: .res 1

.segment "CODE"

; Writes `number` (24 bits), unsigned, into number_text as tiles without
; leading zeros (0 shows as "0"). Changes A, X and Y; `number` ends as 0.
.proc format_number
    ldx #0              ; tiles written
    ldy #0              ; power of ten
@power:
    lda #0
    sta temp            ; this digit
@subtract:
    lda number
    sec
    sbc power_lo, y
    sta temp + 1
    lda number + 1
    sbc power_mid, y
    sta temp + 2
    lda number + 2
    sbc power_high, y
    bcc @digit
    sta number + 2
    lda temp + 2
    sta number + 1
    lda temp + 1
    sta number
    inc temp
    bne @subtract
@digit:
    lda temp
    bne @show
    cpx #0
    bne @show           ; a zero inside the number
    cpy #POWERS - 1
    bne @next           ; a leading zero
@show:
    clc
    adc #TILE_DIGIT_0
    sta number_text, x
    inx
@next:
    iny
    cpy #POWERS
    bne @power
    stx number_length
    rts
.endproc

; Writes `number`'s low 16 bits into number_text (format_number).
.proc format_word
    lda #0
    sta number + 2
    jmp format_number
.endproc

; Writes A (0-255) into number_text (format_number).
.proc format_byte
    sta number
    lda #0
    sta number + 1
    sta number + 2
    jmp format_number
.endproc

; Writes `number` as a signed 16-bit value: format_number with a minus sign.
; (Its third byte is cleared.)
.proc format_signed
    lda #0
    sta number + 2
    lda number + 1
    bpl format_number
    lda #0
    sec
    sbc number
    sta number
    lda #0
    sbc number + 1
    sta number + 1
    jsr format_number
    ldx number_length
@shift:
    lda number_text - 1, x
    sta number_text, x
    dex
    bne @shift
    lda #TILE_MINUS
    sta number_text
    inc number_length
    rts
.endproc

.segment "RODATA"
POWERS = 8
power_lo:   .lobytes 10000000, 1000000, 100000, 10000, 1000, 100, 10, 1
power_mid:  .hibytes 10000000, 1000000, 100000, 10000, 1000, 100, 10, 1
power_high: .bankbytes 10000000, 1000000, 100000, 10000, 1000, 100, 10, 1

.segment "CODE"

; Queues number_text at PPU address (X high, Y low), padded with spaces to
; A tiles so a shorter number covers a longer one. Carry set if the frame
; had no room.
.proc vram_number
    sta temp + 5
    jsr vram_begin
    bcs @done
    ldy #0
@tile:
    lda #0
    cpy number_length
    bcs :+
    lda number_text, y
:
    sta text_queue, x
    inx
    iny
    cpy temp + 5
    bne @tile
    clc
@done:
    rts
.endproc

; Writes number_text at the PPU address set, padded to A tiles. Rendering
; must be off.
.proc ppu_number
    sta temp + 5
    ldy #0
@tile:
    lda #0
    cpy number_length
    bcs :+
    lda number_text, y
:
    sta PPUDATA
    iny
    cpy temp + 5
    bne @tile
    rts
.endproc
