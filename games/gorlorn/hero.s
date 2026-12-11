; The hero: slides along the floor, fires straight up while A is held, and
; is frozen and then blinks for a while after a hit.
;
; Speeds are the original's, scaled from its 800-pixel width (x 0.32) and
; counted per frame at 60 frames a second.

HERO_Y         = 225    ; the hero's centre line (the original: 93.9% down)
HERO_MIN_X     = 8      ; how far the hero's centre may go to each side
HERO_MAX_X     = 248
HERO_MAX_SPEED = 983    ; 3.84 pixels a frame (8.8)
HERO_ACCEL     = 146    ; 0.57 pixels a frame, each frame (8.8)
HERO_HEALTH    = 70     ; pixels of health bar (the original: 140 points)
HERO_DAMAGE    = 10     ; an enemy's hit (20 points)
HEART_HEALTH   = 20     ; a heart's cure (40 points)
HERO_BLINK     = 180    ; frames of blinking after a hit, during which...
HERO_FROZEN    = 120    ; ...the first so many leave the hero unable to act
SHOT_INTERVAL  = 15     ; frames between shots while A is held (250 ms)
HERO_HALF_W    = 6      ; the hit box's half-width and half-height
HERO_HALF_H    = 7

DIRECTION_NONE  = 0
DIRECTION_LEFT  = 1
DIRECTION_RIGHT = 2

.segment "ZEROPAGE"
hero_x:      .res 2     ; 8.8
hero_vx:     .res 2     ; 8.8, signed
hero_ax:     .res 2     ; 8.8, signed
hero_direction: .res 1
hero_health: .res 1
hero_blink:  .res 1     ; frames of blinking left
hero_reload: .res 1     ; frames until the next shot
hero_dead:   .res 1     ; set when health runs out

.segment "CODE"

; Puts the hero in the middle of the floor, healthy.
.proc hero_reset
    lda #0
    sta hero_x
    sta hero_vx
    sta hero_vx + 1
    sta hero_ax
    sta hero_ax + 1
    sta hero_direction
    sta hero_blink
    sta hero_reload
    sta hero_dead
    lda #128
    sta hero_x + 1
    lda #HERO_HEALTH
    sta hero_health
    rts
.endproc

; Returns carry set while the hero is frozen by a hit: for the first
; HERO_FROZEN frames of its blinking.
.proc hero_frozen
    lda hero_blink
    cmp #HERO_BLINK - HERO_FROZEN + 1
    rts
.endproc

; One frame of the hero: input, movement and shooting.
.proc hero_update
    jsr hero_frozen
    bcs @stop           ; frozen
    lda buttons
    and #BUTTON_LEFT
    beq @not_left
    lda hero_direction
    cmp #DIRECTION_RIGHT
    bne :+
    jsr stop_sliding    ; turning round stops at once
:
    lda #<(-HERO_ACCEL)
    sta hero_ax
    lda #>(-HERO_ACCEL)
    sta hero_ax + 1
    lda #DIRECTION_LEFT
    sta hero_direction
    jmp @move
@not_left:
    lda buttons
    and #BUTTON_RIGHT
    beq @stop
    lda hero_direction
    cmp #DIRECTION_LEFT
    bne :+
    jsr stop_sliding
:
    lda #<HERO_ACCEL
    sta hero_ax
    lda #>HERO_ACCEL
    sta hero_ax + 1
    lda #DIRECTION_RIGHT
    sta hero_direction
    jmp @move
@stop:
    jsr stop_sliding
    lda #0
    sta hero_ax
    sta hero_ax + 1
    sta hero_direction

@move:
    ; As the original: move by the velocity, then accelerate, to at most
    ; the top speed either way.
    clc
    lda hero_x
    adc hero_vx
    sta hero_x
    lda hero_x + 1
    adc hero_vx + 1
    sta hero_x + 1
    clc
    lda hero_vx
    adc hero_ax
    sta hero_vx
    lda hero_vx + 1
    adc hero_ax + 1
    sta hero_vx + 1
    bmi @leftward
    lda hero_vx
    cmp #<HERO_MAX_SPEED
    lda hero_vx + 1
    sbc #>HERO_MAX_SPEED
    bcc @clamp_x
    lda #<HERO_MAX_SPEED
    sta hero_vx
    lda #>HERO_MAX_SPEED
    sta hero_vx + 1
    jmp @clamp_x
@leftward:
    lda hero_vx
    cmp #<(-HERO_MAX_SPEED)
    lda hero_vx + 1
    sbc #>(-HERO_MAX_SPEED)
    bcs @clamp_x
    lda #<(-HERO_MAX_SPEED)
    sta hero_vx
    lda #>(-HERO_MAX_SPEED)
    sta hero_vx + 1

@clamp_x:
    ; A move past an edge can wrap the 8-bit pixel, so the side it went
    ; past is the side it was moving toward.
    lda hero_x + 1
    cmp #HERO_MIN_X
    bcc @past_edge
    cmp #HERO_MAX_X + 1
    bcc @shoot
@past_edge:
    ldx #HERO_MAX_X
    lda hero_vx + 1
    bpl :+
    ldx #HERO_MIN_X
:
    stx hero_x + 1
    lda #0
    sta hero_x

@shoot:
    lda hero_blink
    beq :+
    dec hero_blink
:
    jsr hero_frozen
    bcs @done
    lda hero_reload
    beq @loaded
    dec hero_reload
    bne @done
@loaded:
    lda buttons
    and #BUTTON_A
    beq @done
    lda #SHOT_INTERVAL
    sta hero_reload
    jsr bullets_fire_hero
@done:
    rts
.endproc

.proc stop_sliding
    lda #0
    sta hero_vx
    sta hero_vx + 1
    rts
.endproc

; An enemy reached the hero. Unless blinking from the last hit, the hero
; loses health, is frozen and blinks, and sprays bullets upward.
.proc hero_hit
    lda hero_blink
    bne @done
    lda #HERO_BLINK
    sta hero_blink
    lda #SFX_HIT
    jsr sound_play
    lda hero_health
    sec
    sbc #HERO_DAMAGE
    bcs :+
    lda #0
:
    sta hero_health
    bne :+
    lda #1
    sta hero_dead
:
    lda #1
    sta hud_health_dirty
    jsr bullets_spray_hero
@done:
    rts
.endproc

; A heart reached the hero.
.proc hero_heal
    lda hero_health
    clc
    adc #HEART_HEALTH
    cmp #HERO_HEALTH
    bcc :+
    lda #HERO_HEALTH
:
    sta hero_health
    lda #1
    sta hud_health_dirty
    rts
.endproc

; Returns carry set if a box centred on (temp, temp + 1) with half-sizes
; temp + 2 and temp + 3 overlaps the hero's. Changes A.
.proc hero_touches
    lda temp
    sec
    sbc hero_x + 1
    bcs :+
    eor #$FF
    adc #1
:
    sec
    sbc temp + 2
    bcc :+              ; |dx| < its half-width: may touch...
    cmp #HERO_HALF_W
    bcs @no
:
    lda temp + 1
    sec
    sbc #HERO_Y
    bcs :+
    eor #$FF
    adc #1
:
    sec
    sbc temp + 3
    bcc @yes
    cmp #HERO_HALF_H
    bcs @no
@yes:
    sec
    rts
@no:
    clc
    rts
.endproc

; Draws the hero, which blinks after a hit: hidden 4 frames in every 8.
.proc hero_draw
    lda hero_blink
    and #4
    bne @done
    lda hero_x + 1
    sta sprite_x
    lda #HERO_Y
    sta sprite_y
    lda #SPRITE_HERO
    sta sprite_tile
    lda #PALETTE_HERO
    sta sprite_attr
    jsr put_sprite_16
@done:
    rts
.endproc
