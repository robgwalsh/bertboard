; Bullets: the hero's shots, and the bursts each kill sets off.
;
; A shot has a chain count of 1. A bullet that kills bursts into three
; bullets at random angles with a chain count one higher (to 20), which live
; 18 frames; a kill scores 2 to the power of the killing bullet's chain. A
; chain bullet cannot kill an enemy that appeared after it, so a burst can't
; catch enemies that weren't there to be aimed at.
;
; A long chain is dozens of kills and bursts within a second, so nothing
; here searches: free slots come off a stack, a bullet's velocity comes from
; a table made at power-on, and the enemy a bullet may have hit is looked up
; in the enemies' grid (enemies.s).

MAX_BULLETS     = 48
MAX_BURSTS      = 24    ; kills in one frame that burst
MAX_CHAIN       = 20
BURST_BULLETS   = 3
HIT_BULLETS     = 6     ; the burst when the hero is hit
CHAIN_LIFETIME  = 18    ; frames (300 ms)
BULLET_SPEED_X  = 12235 ; 2.99 pixels a frame (4.12): 0.8 of the original's
BULLET_SPEED_Y  = 15291 ; 3.73: (800 + 600) / 2 pixels a second, scaled
BULLET_HALF     = 3     ; hit box half-size
SHOT_ANGLE      = 192   ; straight up
TWINKLE_OVER    = 24    ; with more bullets than this, each is drawn every other frame

.segment "ZEROPAGE"
fire_x:      .res 1     ; bullet_fire's arguments
fire_y:      .res 1
fire_chain:  .res 1
fire_life:   .res 1
bullets_free: .res 1    ; free slots: the height of bullet_free
burst_count: .res 1     ; bursts waiting for the end of bullets_update
bullet_index: .res 1    ; the bullet bullets_update is on
kill_chain:  .res 1     ; the chain of the bullet that killed
heart_chain: .res 1     ; a kill by a chain longer than this drops a heart

.segment "FIELD"
bullet_chain: .res MAX_BULLETS  ; 0: a free slot
bullet_life:  .res MAX_BULLETS  ; frames left, or 0 for no limit
bullet_x_low: .res MAX_BULLETS
bullet_x:     .res MAX_BULLETS
bullet_y_low: .res MAX_BULLETS
bullet_y:     .res MAX_BULLETS
bullet_vx_low: .res MAX_BULLETS
bullet_vx:    .res MAX_BULLETS
bullet_vy_low: .res MAX_BULLETS
bullet_vy:    .res MAX_BULLETS
bullet_free:  .res MAX_BULLETS  ; a stack of the free slots' numbers
burst_slot:   .res MAX_BURSTS   ; the bullets that killed this frame
; A bullet's velocity (8.8) at each of the 256 angles.
angle_vx_low: .res 256
angle_vx:     .res 256
angle_vy_low: .res 256
angle_vy:     .res 256

.segment "CODE"

; Fills the velocity table. Once, at power-on: it is 512 multiplications.
.proc bullets_init
    lda #0
    sta temp + 4
@angle:
    lda #<BULLET_SPEED_X
    sta speed_x
    lda #>BULLET_SPEED_X
    sta speed_x + 1
    lda #<BULLET_SPEED_Y
    sta speed_y
    lda #>BULLET_SPEED_Y
    sta speed_y + 1
    lda temp + 4
    jsr velocity_from_angle
    ldx temp + 4
    lda velocity_x
    sta angle_vx_low, x
    lda velocity_x + 1
    sta angle_vx, x
    lda velocity_y
    sta angle_vy_low, x
    lda velocity_y + 1
    sta angle_vy, x
    inc temp + 4
    bne @angle
    rts
.endproc

; Clears every bullet.
.proc bullets_reset
    ldx #MAX_BULLETS - 1
@slot:
    lda #0
    sta bullet_chain, x
    txa
    sta bullet_free, x
    dex
    bpl @slot
    lda #MAX_BULLETS
    sta bullets_free
    lda #4
    sta heart_chain
    rts
.endproc

; Fires a bullet at angle A from (fire_x, fire_y) with fire_chain and
; fire_life. With every slot taken the bullet is not fired. Changes A, X
; and Y.
.proc bullet_fire
    ldx bullets_free
    beq @done
    tay
    dex
    stx bullets_free
    lda bullet_free, x
    tax
    lda angle_vx_low, y
    sta bullet_vx_low, x
    lda angle_vx, y
    sta bullet_vx, x
    lda angle_vy_low, y
    sta bullet_vy_low, x
    lda angle_vy, y
    sta bullet_vy, x
    lda #$80            ; the middle of the pixel
    sta bullet_x_low, x
    sta bullet_y_low, x
    lda fire_x
    sta bullet_x, x
    lda fire_y
    sta bullet_y, x
    lda fire_chain
    sta bullet_chain, x
    lda fire_life
    sta bullet_life, x
@done:
    rts
.endproc

; Frees bullet X's slot. Changes A and Y.
.proc bullet_remove
    lda #0
    sta bullet_chain, x
    ldy bullets_free
    txa
    sta bullet_free, y
    inc bullets_free
    rts
.endproc

; The hero's shot, straight up.
.proc bullets_fire_hero
    lda hero_x + 1
    sta fire_x
    lda #HERO_Y
    sta fire_y
    lda #1
    sta fire_chain
    lda #0
    sta fire_life
    lda #SHOT_ANGLE
    jsr bullet_fire
    lda #SFX_SHOT
    jsr sound_play
    point_at game_shots
    jmp digits_increment
.endproc

; The hero's burst when hit: 6 short-lived bullets fanned upward, between
; 1.1 and 1.9 pi (angles 141 to 242).
.proc bullets_spray_hero
    lda hero_x + 1
    sta fire_x
    lda #HERO_Y
    sta fire_y
    lda #1
    sta fire_chain
    lda #CHAIN_LIFETIME + 1
    sta fire_life
    lda #HIT_BULLETS
    sta temp + 5
@bullet:
    lda #102
    jsr rand_below
    clc
    adc #141
    jsr bullet_fire
    dec temp + 5
    bne @bullet
    rts
.endproc

; One frame of every bullet: expire, move, leave the screen, or kill.
.proc bullets_update
    lda #0
    sta burst_count
    ldx #MAX_BULLETS - 1
@bullet:
    lda bullet_chain, x
    bne @live
@next:
    dex
    bpl @bullet
    jmp @burst
@remove:
    jsr bullet_remove
    jmp @next
@live:
    lda bullet_life, x
    beq @move           ; no limit
    dec bullet_life, x
    beq @remove         ; its time is up
@move:
    clc
    lda bullet_x_low, x
    adc bullet_vx_low, x
    sta bullet_x_low, x
    lda bullet_x, x
    adc bullet_vx, x
    sta bullet_x, x
    ; Off the screen once its hit box is not wholly on it (and gone near the
    ; top, as in the original). The checks catch a wrap past 0 or 255 too.
    cmp #BULLET_HALF
    bcc @remove
    cmp #256 - BULLET_HALF
    bcs @remove
    lsr a
    lsr a
    lsr a
    lsr a
    sta temp            ; its column of the grid
    clc
    lda bullet_y_low, x
    adc bullet_vy_low, x
    sta bullet_y_low, x
    lda bullet_y, x
    adc bullet_vy, x
    sta bullet_y, x
    cmp #7
    bcc @remove
    cmp #240 - BULLET_HALF
    bcs @remove

    ; The enemy that was last near this cell, if any.
    and #$F0
    ora temp
    tay
    lda field_grid, y
    beq @missed
    tay
    dey
    lda enemy_state, y
    beq @missed
    ; A chain bullet fired before this enemy appeared passes through it.
    lda bullet_chain, x
    cmp #2
    bcc @test
    lda bullet_life, x
    cmp enemy_young, y
    bcc @missed
@test:
    lda bullet_x, x
    sec
    sbc enemy_x, y
    bcs :+
    eor #$FF
    adc #1
:
    cmp #BULLET_HALF + ENEMY_HALF_W
    bcs @missed
    lda bullet_y, x
    sec
    sbc enemy_y, y
    bcs :+
    eor #$FF
    adc #1
:
    cmp #BULLET_HALF + ENEMY_HALF_H
    bcs @missed
    lda #ENEMY_FREE
    sta enemy_state, y
    stx bullet_index
    jsr bullet_killed
    ldx bullet_index
@missed:
    jmp @next

    ; The bursts, now that the loop is done with the slots: each bullet
    ; that killed gives up its slot, and three more leave from where it was.
@burst:
    ldy burst_count
    beq @done
    dey
    sty burst_count
    ldx burst_slot, y
    lda bullet_x, x
    sta fire_x
    lda bullet_y, x
    sta fire_y
    lda bullet_chain, x
    sta fire_chain
    jsr bullet_remove
    lda #CHAIN_LIFETIME + 1
    sta fire_life
    lda #BURST_BULLETS
    sta temp + 5
@burst_bullet:
    jsr rand
    jsr bullet_fire
    dec temp + 5
    bne @burst_bullet
    beq @burst
@done:
    rts
.endproc

; Bullet X (bullet_index) killed an enemy: score it, maybe drop a heart,
; and plan its burst.
.proc bullet_killed
    lda bullet_chain, x
    sta kill_chain
    ; Points: 2 to the chain, with a popup where the bullet was.
    lda bullet_x, x
    sta fire_x
    lda bullet_y, x
    sta fire_y
    lda kill_chain
    jsr hud_add_points
    ; A long enough chain drops a heart, and the next needs one more.
    ldx bullet_index
    lda kill_chain
    cmp heart_chain
    beq :+
    bcc :+
    lda bullet_x, x
    sta fire_x
    lda bullet_y, x
    sta fire_y
    jsr hearts_spawn
    inc heart_chain
    ldx bullet_index
:
    ; The burst: one link longer, to MAX_CHAIN. The bullet keeps its slot,
    ; with the burst's chain and where it was, until bullets_update's loop
    ; is over; past MAX_BURSTS kills in a frame it only goes.
    lda kill_chain
    cmp #MAX_CHAIN
    bcs :+
    adc #1
:
    sta bullet_chain, x
    ; The best combo: the burst's chain.
    cmp game_combo
    bcc :+
    sta game_combo
:
    ldy burst_count
    cpy #MAX_BURSTS
    bcc :+
    jsr bullet_remove
    jmp @sound
:
    txa
    sta burst_slot, y
    inc burst_count
@sound:
    lda kill_chain
    asl a
    asl a
    sta sound_pitch     ; a longer chain, a higher note
    lda #SFX_KILL
    jsr sound_play
    point_at game_kills
    jmp digits_increment
.endproc

; Draws the bullets: red stars for shots, purple for chains. A screen full
; of them twinkles: the even slots are drawn on one frame and the odd on
; the next, which halves the sprites and the time they take.
.proc bullets_draw
    lda #0
    sta temp            ; bit 0 set: the slots left out this frame
    lda bullets_free
    cmp #MAX_BULLETS - TWINKLE_OVER
    bcs :+
    lda frame_count
    ora #2
    sta temp            ; bit 1: twinkling
:
    ldx #MAX_BULLETS - 1
@bullet:
    lda bullet_chain, x
    bne @draw
@next:
    dex
    bpl @bullet
    rts
@draw:
    ldy #PALETTE_RED
    cmp #2
    bcc :+
    ldy #PALETTE_COMBO
:
    sty sprite_attr
    lda temp
    beq :+
    stx temp + 1
    eor temp + 1
    lsr a
    bcc @next           ; not this frame
:
    lda bullet_x, x
    sec
    sbc #4
    bcc @next           ; its sprite would wrap round to the right edge
    sta sprite_x
    lda bullet_y, x
    sec
    sbc #4              ; its top line
    tay
    dey
    sty oam_y
    cmp zone_top_end    ; the star's 8 lines are in one zone or the other
    bcs @bottom
    oam_entry oam_top, top_next, top_free, oam_y, #SPRITE_STAR, sprite_attr, sprite_x
    jmp @next
@bottom:
    oam_entry oam_bottom, bottom_next, bottom_free, oam_y, #SPRITE_STAR, sprite_attr, sprite_x
    jmp @next
.endproc
