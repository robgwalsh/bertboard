; Arithmetic the 6502 does not have: random numbers, sines, multiplying,
; and decimal counters.
;
; Fixed point. Positions and velocities are 8.8: a high byte of whole
; pixels and a low byte of 256ths. Speeds are 4.12 (4096ths of a pixel per
; frame), fine enough that the enemies' slow speed-up still adds up. Angles
; are a byte: 256 steps to the circle, 0 pointing right and 64 down, because
; the screen's y grows downward.

.segment "ZEROPAGE"
rng_seed:  .res 2       ; the random generator's state; never 0
factor:    .res 2       ; mul16x8's 16-bit factor
product:   .res 3       ; mul16x8's result
speed_x:   .res 2       ; velocity_from_angle's speeds (4.12)
speed_y:   .res 2
velocity_x: .res 2      ; velocity_from_angle's result (8.8, signed)
velocity_y: .res 2

.segment "CODE"

; Returns a random byte in A, from a 16-bit Galois linear-feedback shift
; register stepped 8 times. Changes Y.
; https://www.nesdev.org/wiki/Random_number_generator
.proc rand
    ldy #8
    lda rng_seed
@bit:
    asl a
    rol rng_seed + 1
    bcc :+
    eor #$39
:
    dey
    bne @bit
    sta rng_seed
    rts
.endproc

; Returns a random number from 0 to A - 1 in A, as the high byte of a random
; byte times A. Changes X and Y.
.proc rand_below
    sta factor
    lda #0
    sta factor + 1
    jsr rand
    jsr mul16x8
    lda product + 1
    rts
.endproc

; product (24 bits) = factor (16 bits) * A (8 bits), unsigned. Changes X.
.proc mul16x8
    sta temp + 7        ; the multiplier, consumed from its top bit
    lda #0
    sta product
    sta product + 1
    sta product + 2
    ldx #8
@bit:
    asl product
    rol product + 1
    rol product + 2
    asl temp + 7
    bcc @next
    clc
    lda product
    adc factor
    sta product
    lda product + 1
    adc factor + 1
    sta product + 1
    bcc @next
    inc product + 2
@next:
    dex
    bne @bit
    rts
.endproc

; Splits a speed into a velocity along the angle in A:
;   velocity_x = speed_x * cos(angle), velocity_y = speed_y * sin(angle),
; from 4.12 speeds to 8.8 velocities. The speeds are separate because the
; original game ran on an 800x600 canvas: scaling to 256x240 shrinks x by
; 0.32 and y by 0.40. Changes A, X and Y.
.proc velocity_from_angle
    pha
    clc
    adc #64             ; cos(a) = sin(a + 90 degrees)
    tay
    lda speed_x
    sta factor
    lda speed_x + 1
    sta factor + 1
    jsr scale_by_sine
    lda product + 1
    sta velocity_x
    lda product + 2
    sta velocity_x + 1
    pla
    tay
    lda speed_y
    sta factor
    lda speed_y + 1
    sta factor + 1
    jsr scale_by_sine
    lda product + 1
    sta velocity_y
    lda product + 2
    sta velocity_y + 1
    rts
.endproc

; product + 1 (16 bits, 8.8) = factor (4.12) * sine[Y] (a signed 1.7), with
; the sign applied. Changes A and X.
.proc scale_by_sine
    lda sine, y
    php                 ; keep the sign for the end
    bpl :+
    eor #$FF
    clc
    adc #1
:
    jsr mul16x8         ; 4.12 * 0.7 = 4.19 in 24 bits...
    ldx #3
@shift:                 ; ...and 4.19 >> 3 = 4.16, whose top 16 bits are 8.8
    lsr product + 2
    ror product + 1
    ror product
    dex
    bne @shift
    plp
    bpl @done
    sec                 ; negate the 16 bits that are kept
    lda #0
    sbc product + 1
    sta product + 1
    lda #0
    sbc product + 2
    sta product + 2
@done:
    rts
.endproc

; round(127 * sin(2 pi i / 256)): a whole turn in 256 steps.
.segment "RODATA"
sine:
    .lobytes    0,    3,    6,    9,   12,   16,   19,   22,   25,   28,   31,   34,   37,   40,   43,   46
    .lobytes   49,   51,   54,   57,   60,   63,   65,   68,   71,   73,   76,   78,   81,   83,   85,   88
    .lobytes   90,   92,   94,   96,   98,  100,  102,  104,  106,  107,  109,  111,  112,  113,  115,  116
    .lobytes  117,  118,  120,  121,  122,  122,  123,  124,  125,  125,  126,  126,  126,  127,  127,  127
    .lobytes  127,  127,  127,  127,  126,  126,  126,  125,  125,  124,  123,  122,  122,  121,  120,  118
    .lobytes  117,  116,  115,  113,  112,  111,  109,  107,  106,  104,  102,  100,   98,   96,   94,   92
    .lobytes   90,   88,   85,   83,   81,   78,   76,   73,   71,   68,   65,   63,   60,   57,   54,   51
    .lobytes   49,   46,   43,   40,   37,   34,   31,   28,   25,   22,   19,   16,   12,    9,    6,    3
    .lobytes    0,   -3,   -6,   -9,  -12,  -16,  -19,  -22,  -25,  -28,  -31,  -34,  -37,  -40,  -43,  -46
    .lobytes  -49,  -51,  -54,  -57,  -60,  -63,  -65,  -68,  -71,  -73,  -76,  -78,  -81,  -83,  -85,  -88
    .lobytes  -90,  -92,  -94,  -96,  -98, -100, -102, -104, -106, -107, -109, -111, -112, -113, -115, -116
    .lobytes -117, -118, -120, -121, -122, -122, -123, -124, -125, -125, -126, -126, -126, -127, -127, -127
    .lobytes -127, -127, -127, -127, -126, -126, -126, -125, -125, -124, -123, -122, -122, -121, -120, -118
    .lobytes -117, -116, -115, -113, -112, -111, -109, -107, -106, -104, -102, -100,  -98,  -96,  -94,  -92
    .lobytes  -90,  -88,  -85,  -83,  -81,  -78,  -76,  -73,  -71,  -68,  -65,  -63,  -60,  -57,  -54,  -51
    .lobytes  -49,  -46,  -43,  -40,  -37,  -34,  -31,  -28,  -25,  -22,  -19,  -16,  -12,   -9,   -6,   -3

; ---------------------------------------------------------------------------
; Decimal counters: DIGITS bytes, each 0-9, most significant first. Adding
; digit by digit costs a little more than binary, but showing a number on
; screen is then just a copy, with no division by 10.

DIGITS = 10

.segment "CODE"

; (pointer) += (pointer2), both decimal counters. Changes A and Y.
.proc digits_add
    ldy #DIGITS - 1
    clc
@digit:
    lda (pointer), y
    adc (pointer2), y
    cmp #10             ; carry: this digit overflowed...
    bcc @store
    sbc #10             ; ...so keep the units (the carry stays set)
@store:
    sta (pointer), y
    dey
    bpl @digit
    rts
.endproc

; (pointer) += 1, a decimal counter. Changes A and Y.
.proc digits_increment
    ldy #DIGITS - 1
@digit:
    lda (pointer), y
    clc
    adc #1
    cmp #10
    bcc @store
    lda #0
    sta (pointer), y
    dey
    bpl @digit
    rts
@store:
    sta (pointer), y
    rts
.endproc

; Carry set if the counter at (pointer) is greater than the one at
; (pointer2). Changes A and Y.
.proc digits_greater
    ldy #0
@digit:
    lda (pointer2), y
    cmp (pointer), y    ; carry clear when (pointer2) < (pointer) here
    bne @differs
    iny
    cpy #DIGITS
    bne @digit
    clc                 ; equal
    rts
@differs:
    lda #0              ; carry = not carry
    rol a
    eor #1
    lsr a
    rts
.endproc

; Copies the counter at (pointer2) to (pointer). Changes A and Y.
.proc digits_copy
    ldy #DIGITS - 1
@digit:
    lda (pointer2), y
    sta (pointer), y
    dey
    bpl @digit
    rts
.endproc

; Clears the counter at (pointer). Changes A and Y.
.proc digits_clear
    ldy #DIGITS - 1
    lda #0
@digit:
    sta (pointer), y
    dey
    bpl @digit
    rts
.endproc

; Sets the counter at (pointer) to A (0-255). Changes A, X and Y.
.proc digits_from_byte
    tax
    jsr digits_clear
    ldy #DIGITS - 3     ; hundreds
@hundreds:
    cpx #100
    bcc @tens
    txa
    sbc #100            ; carry is set
    tax
    lda (pointer), y
    adc #0              ; + carry (set): one more hundred
    sta (pointer), y
    jmp @hundreds
@tens:
    iny
@tens_loop:
    cpx #10
    bcc @units
    txa
    sbc #10
    tax
    lda (pointer), y
    adc #0
    sta (pointer), y
    jmp @tens_loop
@units:
    iny
    txa
    sta (pointer), y
    rts
.endproc

; Sets pointer, or pointer2, to an address.
.macro point_at address
    lda #<(address)
    sta pointer
    lda #>(address)
    sta pointer + 1
.endmacro

.macro point2_at address
    lda #<(address)
    sta pointer2
    lda #>(address)
    sta pointer2 + 1
.endmacro
