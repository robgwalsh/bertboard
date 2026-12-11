; Text: which tile shows each character, and numbers shown in decimal.
;
; The font is tiles $80-$AB of both text banks (font.png). A space is tile
; 0, which is blank in every background bank. Strings end with $FF.

; (ASCII codes, not 'A': a character constant is itself translated by the
; charmap, which changes as this loop runs.)
.repeat 26, i
    .charmap $41 + i, $80 + i
.endrepeat
.repeat 10, i
    .charmap $30 + i, $9A + i
.endrepeat
.charmap ':', $A4
.charmap ',', $A5
.charmap '.', $A6
.charmap '!', $A7
.charmap '(', $A8
.charmap ')', $A9
.charmap '-', $AA
.charmap '/', $AB
.charmap ' ', $00

TILE_DIGIT_0 = $9A
TILE_COMMA   = $A5
TILE_COLON   = $A4
TEXT_END     = $FF

; A string to draw at a nametable row and column: its PPU address, then
; its tiles.
.macro text_at row, column, string
    .dbyt NAMETABLE_0 + (row) * 32 + (column)
    .byte string, TEXT_END
.endmacro

; The longest number format_number writes: 10 digits and 3 commas.
NUMBER_TEXT_MAX = 13

.segment "BSS"
number_text:   .res NUMBER_TEXT_MAX
number_length: .res 1

.segment "CODE"

; Writes the decimal counter at (pointer2) into number_text as tiles,
; without leading zeros (0 shows as "0"), with a comma every three digits
; if carry is set. Changes A, X and Y.
.proc format_number
    ror temp + 2        ; bit 7: commas wanted
    ldy #0
@skip_zeros:
    lda (pointer2), y
    bne @first
    iny
    cpy #DIGITS - 1     ; the units digit is always shown
    bne @skip_zeros
@first:
    ldx #0
@digit:
    lda (pointer2), y
    clc
    adc #TILE_DIGIT_0
    sta number_text, x
    inx
    iny
    cpy #DIGITS
    beq @done
    bit temp + 2
    bpl @digit
    ; A comma goes after a digit when the digits left are a multiple of 3.
    tya
    eor #$FF
    sec
    adc #DIGITS         ; A = DIGITS - Y, the digits still to come
@mod3:
    cmp #3
    bcc @remainder
    sbc #3
    bne @mod3
@remainder:
    cmp #0
    bne @digit
    lda #TILE_COMMA
    sta number_text, x
    inx
    bne @digit
@done:
    stx number_length
    rts
.endproc

; Queues number_text at PPU address (X high, Y low), padded with spaces to
; A tiles so a shorter number covers a longer one. Returns carry set if the
; queue was full.
.proc vram_number
    sta temp + 3
    jsr vram_begin
    bcs @done
    ldy #0
@tile:
    lda #0
    cpy number_length
    bcs :+
    lda number_text, y
:
    sta vram_queue, x
    inx
    iny
    cpy temp + 3
    bne @tile
    clc
@done:
    rts
.endproc

; Writes number_text at the PPU address set, padded to A tiles. Rendering
; must be off.
.proc ppu_number
    sta temp + 3
    ldy #0
@tile:
    lda #0
    cpy number_length
    bcs :+
    lda number_text, y
:
    sta PPUDATA
    iny
    cpy temp + 3
    bne @tile
    rts
.endproc
