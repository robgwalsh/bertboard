; Random numbers: Mulberry32, the generator the shooterland package's
; simulation uses (rng.ts), so a level played from the same seed deals the
; same ammunition in both.
;
;   a += 0x6D2B79F5
;   t = imul(a ^ (a >>> 15), a | 1)
;   t ^= t + imul(t ^ (t >>> 7), t | 61)
;   out = t ^ (t >>> 14)
;
; imul keeps the low 32 bits of the product. Numbers are 4 bytes, least
; significant first.
;
; A thingy takes two numbers, and a volley can want six thingies, more than
; a frame has time for. The items do not depend on the game, only on the
; seed, so they are drawn ahead into a queue a frame at a time (rng_refill)
; and rng_draw takes them from there.
;
; Multiplying uses quarter squares: a * b = f(a + b) - f(a - b), with
; f(n) = n * n / 4 from tables (the remainders cancel, as a + b and a - b
; are both odd or both even).

RNG_AHEAD = 16          ; items drawn ahead

.segment "ZEROPAGE"
rng_t:     .res 4
rng_x:     .res 4       ; mul32's factors and its product
rng_y:     .res 4
rng_p:     .res 4
rng_out:   .res 5       ; the output, and a byte above it for draw's sums
square_low:   .res 2    ; f(a + y), from the multiplicand a's place in the tables
square_high:  .res 2
less_low:     .res 2    ; f(y - a)
less_high:    .res 2
mul_high:     .res 1

.segment "PLAY"
rng_items:  .res RNG_AHEAD ; the next items, a ring
rng_first:  .res 1      ; the ring's oldest
rng_count:  .res 1

.segment "CODE"

; Starts the item queue for the generator's state. sim_start calls it.
.proc rng_start
    lda #0
    sta rng_first
    sta rng_count
    lda #>squares_low
    sta square_low + 1
    lda #>squares_high
    sta square_high + 1
    lda #>lesser_low
    sta less_low + 1
    lda #>lesser_high
    sta less_high + 1
    rts
.endproc

; Draws one more item ahead, if the queue has room.
.proc rng_refill
    lda rng_count
    cmp #RNG_AHEAD
    bcs @done
    jsr rng_item
    pha
    lda rng_first
    clc
    adc rng_count
    and #RNG_AHEAD - 1
    tax
    pla
    sta rng_items, x
    inc rng_count
@done:
    rts
.endproc

; A lane's next item in A (GameSession.draw): the oldest drawn ahead, or a
; new one.
.proc rng_draw
    lda rng_count
    bne :+
    jmp rng_item
:   dec rng_count
    ldx rng_first
    lda rng_items, x
    pha
    inx
    txa
    and #RNG_AHEAD - 1
    sta rng_first
    pla
    rts
.endproc

; Steps the generator: rng_out = its next 32 bits.
.proc rng_next
    clc                 ; a += 0x6D2B79F5
    lda rng_state
    adc #$F5
    sta rng_state
    sta rng_t
    lda rng_state + 1
    adc #$79
    sta rng_state + 1
    sta rng_t + 1
    lda rng_state + 2
    adc #$2B
    sta rng_state + 2
    sta rng_t + 2
    lda rng_state + 3
    adc #$6D
    sta rng_state + 3
    sta rng_t + 3
    ; t = imul(t ^ (t >>> 15), t | 1)
    lda rng_t + 2       ; t >>> 16...
    sta rng_x
    lda rng_t + 3
    sta rng_x + 1
    lda #0
    sta rng_x + 2
    sta rng_x + 3
    lda rng_t + 1       ; ...<< 1, bringing in bit 15
    asl a
    rol rng_x
    rol rng_x + 1
    rol rng_x + 2
    jsr xor_t
    lda rng_t
    ora #1
    sta rng_y
    lda rng_t + 1
    sta rng_y + 1
    lda rng_t + 2
    sta rng_y + 2
    lda rng_t + 3
    sta rng_y + 3
    jsr mul32
    ldx #3
:   lda rng_p, x
    sta rng_t, x
    dex
    bpl :-
    ; t ^= t + imul(t ^ (t >>> 7), t | 61)
    lda rng_t + 1       ; t >>> 8...
    sta rng_x
    lda rng_t + 2
    sta rng_x + 1
    lda rng_t + 3
    sta rng_x + 2
    lda #0
    sta rng_x + 3
    lda rng_t           ; ...<< 1, bringing in bit 7
    asl a
    rol rng_x
    rol rng_x + 1
    rol rng_x + 2
    rol rng_x + 3
    jsr xor_t
    lda rng_t
    ora #61
    sta rng_y
    lda rng_t + 1
    sta rng_y + 1
    lda rng_t + 2
    sta rng_y + 2
    lda rng_t + 3
    sta rng_y + 3
    jsr mul32
    clc
    ldx #0
:   lda rng_t, x
    adc rng_p, x
    sta rng_p, x
    inx
    txa                 ; (keeps the carry)
    eor #4
    bne :-
    ldx #3
:   lda rng_t, x
    eor rng_p, x
    sta rng_t, x
    dex
    bpl :-
    ; out = t ^ (t >>> 14)
    lda rng_t + 2       ; t >>> 16...
    sta rng_x
    lda rng_t + 3
    sta rng_x + 1
    lda #0
    sta rng_x + 2
    sta rng_x + 3
    lda rng_t + 1       ; ...<< 2, bringing in bits 15 and 14
    asl a
    rol rng_x
    rol rng_x + 1
    rol rng_x + 2
    asl a
    rol rng_x
    rol rng_x + 1
    rol rng_x + 2
    jsr xor_t
    ldx #3
:   lda rng_x, x
    sta rng_out, x
    dex
    bpl :-
    lda #0
    sta rng_out + 4
    rts
.endproc

; rng_x ^= rng_t.
.proc xor_t
    ldx #3
@xor:
    lda rng_x, x
    eor rng_t, x
    sta rng_x, x
    dex
    bpl @xor
    rts
.endproc

; Adds a byte product (X low, A high) to rng_p at byte k, carrying up to
; its top byte.
.macro add_product k
  .if k = 3
    txa
    clc
    adc rng_p + 3
    sta rng_p + 3
  .else
    sta mul_high
    txa
    clc
    adc rng_p + k
    sta rng_p + k
    lda mul_high
    adc rng_p + k + 1
    sta rng_p + k + 1
    .if k + 2 <= 3
      bcc :+
      inc rng_p + k + 2
      .if k + 3 <= 3
        bne :+
        inc rng_p + k + 3
      .endif
:
    .endif
  .endif
.endmacro

; The product of the multiplicand byte and rng_y's byte j, added at byte k.
.macro partial j, k
    ldy rng_y + j
    sec
    lda (square_low), y
    sbc (less_low), y
    tax
  .if k < 3
    lda (square_high), y
    sbc (less_high), y
  .endif
    add_product k
.endmacro

; Takes rng_x's byte i as the multiplicand: points the tables at it.
.macro multiplicand i
    lda rng_x + i
    sta square_low
    sta square_high
    eor #$FF
    sta less_low
    sta less_high
.endmacro

; rng_p = the low 32 bits of rng_x * rng_y.
.proc mul32
    lda #0
    sta rng_p
    sta rng_p + 1
    sta rng_p + 2
    sta rng_p + 3
    multiplicand 0
    partial 0, 0
    partial 1, 1
    partial 2, 2
    partial 3, 3
    multiplicand 1
    partial 0, 1
    partial 1, 2
    partial 2, 3
    multiplicand 2
    partial 0, 2
    partial 1, 3
    multiplicand 3
    partial 0, 3
    rts
.endproc

.segment "TABLES"
; f(n) = n * n / 4 for n = 0-511, and the same of n - 255 (indexed by
; 255 - a + b, f(b - a)).
squares_low:
.repeat 512, n
    .byte <((n * n) / 4)
.endrepeat
squares_high:
.repeat 512, n
    .byte >((n * n) / 4)
.endrepeat
lesser_low:
.repeat 512, n
    .byte <(((n - 255) * (n - 255)) / 4)
.endrepeat
lesser_high:
.repeat 512, n
    .byte >(((n - 255) * (n - 255)) / 4)
.endrepeat

.segment "CODE"
; A newly drawn item in A (GameSession.draw): a bomb one time in twenty
; (next() < 1/20, which for a 32-bit output is out < 214748365), otherwise
; thingy 1 + int(6), from a second number: floor(out * 6 / 2^32), the byte
; above out * 6.
.proc rng_item
    jsr rng_next
    lda rng_out
    cmp #<214748365
    lda rng_out + 1
    sbc #>214748365
    lda rng_out + 2
    sbc #^214748365
    lda rng_out + 3
    sbc #(214748365 >> 24)
    bcs @thingy
    lda #T_BOMB
    rts
@thingy:
    jsr rng_next
    asl rng_out         ; out * 2...
    rol rng_out + 1
    rol rng_out + 2
    rol rng_out + 3
    rol rng_out + 4
    lda rng_out         ; ...+ out * 4: the doubled value doubled again
    asl a
    sta rng_t
    lda rng_out + 1
    rol a
    sta rng_t + 1
    lda rng_out + 2
    rol a
    sta rng_t + 2
    lda rng_out + 3
    rol a
    sta rng_t + 3
    lda rng_out + 4
    rol a
    sta rng_x
    clc
    lda rng_out
    adc rng_t
    lda rng_out + 1
    adc rng_t + 1
    lda rng_out + 2
    adc rng_t + 2
    lda rng_out + 3
    adc rng_t + 3
    lda rng_out + 4
    adc rng_x           ; the byte above: 0-5
    clc
    adc #T_THING1
    rts
.endproc
