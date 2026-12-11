; Popups: the points a kill scored, drifting down from where it happened.
; Big scores (over 32) are red and last longer.

MAX_POPUPS     = 2
POPUP_DIGITS   = 7      ; 2 to the 20th has 7
POPUP_SHORT    = 48     ; frames: 800 ms...
POPUP_LONG     = 75     ; ...or 1250 ms for big scores
POPUP_SLOW     = 102    ; 0.4 pixels a frame (8.8)
POPUP_FAST     = 205    ; 0.8
POPUP_BIG_CHAIN = 6     ; 2^6 = 64 is the first big score

.segment "ZEROPAGE"
popup_next: .res 1      ; the slot the next popup takes (the oldest)

.segment "BSS"
popup_timer:  .res MAX_POPUPS   ; 0: free
popup_x:      .res MAX_POPUPS
popup_y_low:  .res MAX_POPUPS
popup_y:      .res MAX_POPUPS
popup_speed:  .res MAX_POPUPS
popup_attr:   .res MAX_POPUPS
popup_length: .res MAX_POPUPS
popup_tiles:  .res MAX_POPUPS * POPUP_DIGITS

.segment "CODE"

.proc popups_reset
    lda #0
    sta popup_next
    ldx #MAX_POPUPS - 1
@slot:
    sta popup_timer, x
    dex
    bpl @slot
    rts
.endproc

; A popup at (fire_x, fire_y) for 2 to the chain in A, whose digits are
; at (pointer2).
.proc popup_add
    sta temp + 4
    clc
    jsr format_number
    ldx popup_next
    inx
    cpx #MAX_POPUPS
    bcc :+
    ldx #0
:
    stx popup_next
    lda fire_x
    sta popup_x, x
    lda fire_y
    sta popup_y, x
    lda #0
    sta popup_y_low, x
    lda temp + 4
    cmp #POPUP_BIG_CHAIN
    bcs @big
    lda #POPUP_SHORT
    sta popup_timer, x
    lda #POPUP_SLOW
    sta popup_speed, x
    lda #PALETTE_RED    ; its white
    sta popup_attr, x
    bne @digits
@big:
    lda #POPUP_LONG
    sta popup_timer, x
    lda #POPUP_FAST
    sta popup_speed, x
    lda #PALETTE_COMBO  ; its red
    sta popup_attr, x
@digits:
    lda number_length
    cmp #POPUP_DIGITS + 1
    bcc :+
    lda #POPUP_DIGITS
:
    sta popup_length, x
    ; The digits, as sprites.
    lda popup_offset, x
    tay
    ldx #0
@digit:
    lda number_text, x
    jsr sprite_glyph
    sta popup_tiles, y
    iny
    inx
    cpx #POPUP_DIGITS
    bne @digit
    rts
.endproc

.proc popups_update
    ldx #MAX_POPUPS - 1
@popup:
    lda popup_timer, x
    beq @next
    dec popup_timer, x
    clc
    lda popup_y_low, x
    adc popup_speed, x
    sta popup_y_low, x
    lda popup_y, x
    adc #0
    cmp #240 - 8
    bcc :+
    lda #0              ; at the bottom: gone
    sta popup_timer, x
:
    sta popup_y, x
@next:
    dex
    bpl @popup
    rts
.endproc

; Draws each popup left-aligned at its point, as far as the screen's edge.
.proc popups_draw
    lda #MAX_POPUPS - 1
    sta temp + 4
@popup:
    ldx temp + 4
    lda popup_timer, x
    beq @next
    lda popup_attr, x
    sta sprite_attr
    lda popup_length, x
    sta temp + 5
    lda popup_offset, x
    tay
    lda popup_x, x
    sta temp + 6
@digit:
    lda temp + 6
    sta sprite_x
    ldx temp + 4
    lda popup_y, x
    sta sprite_y
    lda popup_tiles, y
    sta sprite_tile
    jsr put_sprite
    iny
    lda temp + 6
    clc
    adc #8
    bcs @next           ; off the right edge
    sta temp + 6
    dec temp + 5
    bne @digit
@next:
    dec temp + 4
    bpl @popup
    rts
.endproc

.segment "RODATA"
popup_offset:
.repeat MAX_POPUPS, i
    .byte i * POPUP_DIGITS
.endrepeat
