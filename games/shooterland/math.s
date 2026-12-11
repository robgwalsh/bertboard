; Arithmetic the 6502 does not have: multiplying and dividing.

.segment "ZEROPAGE"
factor:    .res 2       ; mul16x8's 16-bit factor
product:   .res 3       ; mul16x8's result
dividend:  .res 3       ; div24's dividend, then its quotient
divisor:   .res 2
remainder: .res 2
number:    .res 3       ; format_number's input
long_n:    .res 4       ; div32: the dividend, then the quotient
long_d:    .res 4       ; the divisor
long_r:    .res 4       ; the remainder

.segment "CODE"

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

; dividend (24 bits) /= divisor (16 bits), unsigned, leaving the remainder
; in `remainder`. Changes A, X and Y.
.proc div24
    lda #0
    sta remainder
    sta remainder + 1
    ldx #24
@bit:
    asl dividend
    rol dividend + 1
    rol dividend + 2
    rol remainder
    rol remainder + 1
    lda remainder
    sec
    sbc divisor
    tay
    lda remainder + 1
    sbc divisor + 1
    bcc @next
    sta remainder + 1
    sty remainder
    inc dividend        ; the quotient's new bit
@next:
    dex
    bne @bit
    rts
.endproc

; long_n (32 bits) /= long_d, unsigned, leaving the remainder in long_r.
; Changes A, X and Y.
.proc div32
    lda #0
    sta long_r
    sta long_r + 1
    sta long_r + 2
    sta long_r + 3
    ldx #32
@bit:
    asl long_n
    rol long_n + 1
    rol long_n + 2
    rol long_n + 3
    rol long_r
    rol long_r + 1
    rol long_r + 2
    rol long_r + 3
    lda long_r
    sec
    sbc long_d
    tay
    lda long_r + 1
    sbc long_d + 1
    sta s_temp
    lda long_r + 2
    sbc long_d + 2
    sta s_temp + 1
    lda long_r + 3
    sbc long_d + 3
    bcc @next
    sta long_r + 3
    lda s_temp + 1
    sta long_r + 2
    lda s_temp
    sta long_r + 1
    sty long_r
    inc long_n          ; the quotient's new bit
@next:
    dex
    bne @bit
    rts
.endproc

; long_n *= A (8 bits), keeping 32 bits. Changes A, X and Y.
.proc mul32x8
    sta s_temp + 2
    ldx #3
@copy:
    lda long_n, x
    sta long_r, x
    lda #0
    sta long_n, x
    dex
    bpl @copy
    ldy #8
@bit:
    asl long_n
    rol long_n + 1
    rol long_n + 2
    rol long_n + 3
    asl s_temp + 2
    bcc @next
    clc
    ldx #0
@add:
    lda long_n, x
    adc long_r, x
    sta long_n, x
    inx
    txa
    eor #4
    bne @add
@next:
    dey
    bne @bit
    rts
.endproc

; Sets pointer to an address.
.macro point_at address
    lda #<(address)
    sta pointer
    lda #>(address)
    sta pointer + 1
.endmacro

