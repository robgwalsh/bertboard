; Hearts: dropped by long chains. A heart falls to the floor, rests there
; for 3 seconds, blinks for 2 more, and is gone; the hero picks it up by
; touching it, for some health back.

MAX_HEARTS    = 2
HEART_SPEED   = 358     ; 1.4 pixels a frame, down (8.8)
HEART_FLOOR   = 230     ; where it rests (96% down)
HEART_REST    = 180     ; frames resting...
HEART_BLINK   = 120     ; ...and then blinking
HEART_HALF    = 4       ; hit box half-size

HEART_FREE     = 0
HEART_FALLING  = 1
HEART_RESTING  = 2
HEART_BLINKING = 3

.segment "BSS"
heart_phase: .res MAX_HEARTS
heart_timer: .res MAX_HEARTS
heart_x:     .res MAX_HEARTS
heart_y_low: .res MAX_HEARTS
heart_y:     .res MAX_HEARTS

.segment "CODE"

.proc hearts_reset
    lda #HEART_FREE
    ldx #MAX_HEARTS - 1
@slot:
    sta heart_phase, x
    dex
    bpl @slot
    rts
.endproc

; A heart at (fire_x, fire_y), if there is room for one.
.proc hearts_spawn
    ldx #MAX_HEARTS - 1
@find:
    lda heart_phase, x
    beq @found
    dex
    bpl @find
    rts
@found:
    lda #HEART_FALLING
    sta heart_phase, x
    lda fire_x
    sta heart_x, x
    lda fire_y
    sta heart_y, x
    lda #0
    sta heart_y_low, x
    rts
.endproc

.proc hearts_update
    ldx #MAX_HEARTS - 1
@heart:
    lda heart_phase, x
    beq :+
    jsr heart_update
    ldx temp + 4
:
    dex
    bpl @heart
    rts
.endproc

; One frame of heart X. Leaves X in temp + 4.
.proc heart_update
    stx temp + 4
    cmp #HEART_FALLING
    bne @touch
    clc
    lda heart_y_low, x
    adc #<HEART_SPEED
    sta heart_y_low, x
    lda heart_y, x
    adc #>HEART_SPEED
    sta heart_y, x
@touch:
    lda heart_x, x
    sta temp
    lda heart_y, x
    sta temp + 1
    lda #HEART_HALF
    sta temp + 2
    sta temp + 3
    jsr hero_touches
    bcc @phase
    lda #HEART_FREE
    sta heart_phase, x
    jsr hero_heal
    point_at game_hearts
    jsr digits_increment
    lda #SFX_HEART
    jmp sound_play
@phase:
    lda heart_phase, x
    cmp #HEART_FALLING
    bne @waiting
    lda heart_y, x
    cmp #HEART_FLOOR + 1
    bcc @next
    lda #HEART_FLOOR
    sta heart_y, x
    lda #HEART_RESTING
    sta heart_phase, x
    lda #HEART_REST
    sta heart_timer, x
    bne @next
@waiting:
    dec heart_timer, x
    bne @next
    lda heart_phase, x
    cmp #HEART_RESTING
    bne @gone
    lda #HEART_BLINKING
    sta heart_phase, x
    lda #HEART_BLINK
    sta heart_timer, x
    bne @next
@gone:
    lda #HEART_FREE
    sta heart_phase, x
@next:
    rts
.endproc

.proc hearts_draw
    ldy #MAX_HEARTS - 1
@heart:
    lda heart_phase, y
    beq @next
    cmp #HEART_BLINKING
    bne @draw
    lda heart_timer, y
    and #4
    bne @next
@draw:
    lda heart_x, y
    sta sprite_x
    lda heart_y, y
    sta sprite_y
    lda #SPRITE_HEART
    sta sprite_tile
    lda #PALETTE_RED
    sta sprite_attr
    jsr put_sprite_8
@next:
    dey
    bpl @heart
    rts
.endproc
