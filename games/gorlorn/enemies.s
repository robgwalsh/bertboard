; Enemies: they drop in from the top at an angle, bounce around the screen,
; and die on reaching the hero (hurting it) or a bullet. They come a little
; faster and a little more often every second.
;
; Bullets find them through a grid of 16-pixel cells (field_grid): each
; enemy writes its number over the cells a bullet could hit it from, so a
; bullet looks in its own cell and tests the one enemy named there, however
; many enemies there are. A cell names the last enemy to write it, which may
; have moved on or died since, so the bullet's test is always against where
; that enemy is now. An enemy writes its cells every other frame, the even
; enemies on one frame and the odd on the next: its cells reach a frame's
; movement further than a bullet's touch, and of two enemies in one cell
; neither hides the other for long.

MAX_ENEMIES      = 32
ENEMY_SPEED_X    = 10703 ; 2.61 pixels a frame (4.12): 0.7 of (800 + 600) / 2
ENEMY_SPEED_Y    = 13380 ; 3.27              pixels a second, scaled
ENEMY_SPEED_UP_X = 13   ; added each second: the original's 0.0008...
ENEMY_SPEED_UP_Y = 16
SPAWN_INTERVAL   = 24 * 256 ; frames between enemies (8.8): 400 ms...
SECOND           = 60   ; ...each second times 0.995
ENEMY_HALF_W     = 6    ; hit box half-sizes
ENEMY_HALF_H     = 7
ENEMY_MIN        = 8    ; centre limits once on screen
ENEMY_MAX_X      = 248
ENEMY_MAX_Y      = 232
ENEMY_START_Y    = 6    ; 2.5% down
ENEMY_ENTERED_Y  = 16   ; on screen: bouncing off the top from here on

ENEMY_FREE     = 0      ; enemy_state
ENEMY_ARRIVING = 1      ; not yet ENEMY_ENTERED_Y down
ENEMY_INSIDE   = 2

; The grid: 16 cells a row, so a cell's number is a position's y with its
; low four bits replaced by x's high four. An enemy writes the 3 by 3 cells
; from the one GRID_REACH up and left of its centre, 32 pixels each way
; from there at the least. A bullet touches it from up to GRID_TOUCH away,
; so the cells cover every touching bullet with GRID_SLACK to spare for the
; enemy's own movement until it writes again.
GRID_TOUCH_X = ENEMY_HALF_W + BULLET_HALF - 1
GRID_TOUCH_Y = ENEMY_HALF_H + BULLET_HALF - 1
GRID_SLACK   = 6        ; pixels: more than an enemy moves in a frame
GRID_REACH_X = GRID_TOUCH_X + GRID_SLACK
GRID_REACH_Y = GRID_TOUCH_Y + GRID_SLACK
GRID_SLICE   = 32       ; cells cleared each frame: the whole grid in 8
.assert GRID_REACH_X + GRID_TOUCH_X + GRID_SLACK <= 32, error, "an enemy's cells do not cover its reach"
.assert GRID_REACH_Y + GRID_TOUCH_Y + GRID_SLACK <= 32, error, "an enemy's cells do not cover its reach"

.segment "ZEROPAGE"
enemy_speed_x:  .res 2  ; the current speeds (4.12)
enemy_speed_y:  .res 2
spawn_interval: .res 2  ; frames (8.8)
spawn_clock:    .res 2  ; frames since the last enemy (8.8)
speed_clock:    .res 1  ; frames since the last speed-up
enemy_index:    .res 1
grid_slice:     .res 1  ; the next cell to clear

.segment "ZEROPAGE"
enemies_live:   .res 1  ; enemies on the field at the last update

.segment "FIELD"
enemy_state:   .res MAX_ENEMIES
enemy_young:   .res MAX_ENEMIES ; frames until every chain bullet was fired after it came
enemy_x_low:   .res MAX_ENEMIES
enemy_x:       .res MAX_ENEMIES
enemy_y_low:   .res MAX_ENEMIES
enemy_y:       .res MAX_ENEMIES
enemy_vx_low:  .res MAX_ENEMIES
enemy_vx:      .res MAX_ENEMIES
enemy_vy_low:  .res MAX_ENEMIES
enemy_vy:      .res MAX_ENEMIES
; Each cell: 0, or 1 more than the number of an enemy that was near. The 35
; cells past the end take the writes of enemies in the last rows.
field_grid:    .res 256 + 35

.segment "CODE"

; No enemies, at the starting speed and rate.
.proc enemies_reset
    lda #ENEMY_FREE
    ldx #MAX_ENEMIES - 1
@slot:
    sta enemy_state, x
    dex
    bpl @slot
    tax                 ; 0
@cell:
    sta field_grid, x
    sta field_grid + 35, x
    inx
    bne @cell
    sta grid_slice
    lda #<ENEMY_SPEED_X
    sta enemy_speed_x
    lda #>ENEMY_SPEED_X
    sta enemy_speed_x + 1
    lda #<ENEMY_SPEED_Y
    sta enemy_speed_y
    lda #>ENEMY_SPEED_Y
    sta enemy_speed_y + 1
    lda #<SPAWN_INTERVAL
    sta spawn_interval
    lda #>SPAWN_INTERVAL
    sta spawn_interval + 1
    ; Both clocks start run out, as in the original, whose first update
    ; spawned an enemy and sped them up at once.
    lda #$FF
    sta spawn_clock
    sta spawn_clock + 1
    sta speed_clock
    rts
.endproc

; One frame of the enemies: arrivals, speed-ups, movement, and hits on the
; hero.
.proc enemies_update
    ; An enemy each spawn_interval frames.
    inc spawn_clock + 1
    bne :+
    dec spawn_clock + 1 ; stays run out
:
    lda spawn_interval
    cmp spawn_clock
    lda spawn_interval + 1
    sbc spawn_clock + 1
    bcs @no_spawn       ; interval >= clock
    lda #0
    sta spawn_clock
    sta spawn_clock + 1
    jsr enemy_spawn
@no_spawn:

    ; Once a second, quicker and more often.
    inc speed_clock
    lda speed_clock
    cmp #SECOND + 1
    bcc @move_all
    lda #0
    sta speed_clock
    jsr enemies_speed_up

@move_all:
    ; Forget an eighth of the grid: what the enemies still near it write
    ; below is all that is true of it now.
    ldx grid_slice
    ldy #GRID_SLICE
    lda #0
@cell:
    sta field_grid, x
    inx
    dey
    bne @cell
    stx grid_slice

    lda #0
    sta enemies_live
    ldx #MAX_ENEMIES - 1
@enemy:
    lda enemy_state, x
    beq :+
    inc enemies_live
    stx enemy_index
    jsr enemy_move
    ldx enemy_index
:
    dex
    bpl @enemy
    rts
.endproc

; interval *= 0.995 (as x - x/256 - x/1024) and speeds += the speed-up.
.proc enemies_speed_up
    lda spawn_interval + 1  ; x / 256
    sta temp
    lda spawn_interval
    sec
    sbc temp
    sta spawn_interval
    bcs :+
    dec spawn_interval + 1
:
    lda spawn_interval + 1  ; x / 1024
    lsr a
    lsr a
    sta temp
    lda spawn_interval
    sec
    sbc temp
    sta spawn_interval
    bcs :+
    dec spawn_interval + 1
:
    clc
    lda enemy_speed_x
    adc #ENEMY_SPEED_UP_X
    sta enemy_speed_x
    bcc :+
    inc enemy_speed_x + 1
:
    clc
    lda enemy_speed_y
    adc #ENEMY_SPEED_UP_Y
    sta enemy_speed_y
    bcc :+
    inc enemy_speed_y + 1
:
    rts
.endproc

; A new enemy near the top, between 20% and 80% across, heading down at
; 36-72 degrees to either side.
.proc enemy_spawn
    ldx #MAX_ENEMIES - 1
@find:
    lda enemy_state, x
    beq @found
    dex
    bpl @find
    rts                 ; full
@found:
    stx enemy_index
    lda #154
    jsr rand_below
    clc
    adc #51
    ldx enemy_index
    sta enemy_x, x
    lda #ENEMY_START_Y
    sta enemy_y, x
    lda #$80
    sta enemy_x_low, x
    sta enemy_y_low, x
    lda #26             ; 0.2 pi of spread
    jsr rand_below
    sta temp + 4
    jsr rand
    asl a               ; a coin
    lda temp + 4
    bcs @leftward
    adc #26             ; 0.2 to 0.4 pi: down and right
    jmp @angle
@leftward:
    adc #77 - 1         ; 0.6 to 0.8 pi: down and left (the carry adds 1)
@angle:
    pha
    lda enemy_speed_x
    sta speed_x
    lda enemy_speed_x + 1
    sta speed_x + 1
    lda enemy_speed_y
    sta speed_y
    lda enemy_speed_y + 1
    sta speed_y + 1
    pla
    jsr velocity_from_angle
    ldx enemy_index
    lda velocity_x
    sta enemy_vx_low, x
    lda velocity_x + 1
    sta enemy_vx, x
    lda velocity_y
    sta enemy_vy_low, x
    lda velocity_y + 1
    sta enemy_vy, x
    ; Chain bullets already flying pass through it: their frames left are
    ; fewer than its count, which this frame's move makes CHAIN_LIFETIME + 1,
    ; a new chain bullet's.
    lda #CHAIN_LIFETIME + 2
    sta enemy_young, x
    lda #ENEMY_ARRIVING
    sta enemy_state, x
    rts
.endproc

; Moves enemy X, hurts the hero if it got there, and otherwise writes it
; into the grid.
.proc enemy_move
    lda enemy_young, x
    beq :+
    dec enemy_young, x
:
    clc
    lda enemy_x_low, x
    adc enemy_vx_low, x
    sta enemy_x_low, x
    lda enemy_x, x
    adc enemy_vx, x
    sta enemy_x, x
    clc
    lda enemy_y_low, x
    adc enemy_vy_low, x
    sta enemy_y_low, x
    lda enemy_y, x
    adc enemy_vy, x
    sta enemy_y, x

    cmp #HERO_Y - HERO_HALF_H - ENEMY_HALF_H + 1
    bcs @low
    ; Most enemies, most frames: on the field and clear of its edges, with
    ; nothing to do but the grid.
    cmp #ENEMY_MIN + 1
    bcc @bounce
    ldy enemy_state, x
    cpy #ENEMY_INSIDE
    bne @bounce
    lda enemy_x, x
    cmp #ENEMY_MIN + 1
    bcc @bounce
    cmp #ENEMY_MAX_X
    bcs @bounce
    jmp @mark

@low:
    ; Low enough to touch the hero.
    lda enemy_x, x
    sta temp
    lda enemy_y, x
    sta temp + 1
    lda #ENEMY_HALF_W
    sta temp + 2
    lda #ENEMY_HALF_H
    sta temp + 3
    jsr hero_touches
    bcc @bounce
    lda #ENEMY_FREE
    sta enemy_state, x
    jmp hero_hit

@bounce:
    ; Off the side walls, turning only when heading into them.
    lda enemy_x, x
    cmp #ENEMY_MIN + 1
    bcs :+
    lda enemy_vx, x
    bmi @turn_x
:
    lda enemy_x, x
    cmp #ENEMY_MAX_X
    bcc @walls_done
    lda enemy_vx, x
    bmi @walls_done
@turn_x:
    jsr turn_x
@walls_done:
    lda enemy_state, x
    cmp #ENEMY_INSIDE
    beq @inside
    lda enemy_y, x
    cmp #ENEMY_ENTERED_Y + 1
    bcc @mark
    lda #ENEMY_INSIDE
    sta enemy_state, x
    bne @mark
@inside:
    ; Off the top and bottom, and kept on screen.
    lda enemy_y, x
    cmp #ENEMY_MIN + 1
    bcs :+
    lda enemy_vy, x
    bmi @turn_y
:
    lda enemy_y, x
    cmp #ENEMY_MAX_Y
    bcc @clamp
    lda enemy_vy, x
    bmi @clamp
@turn_y:
    jsr turn_y
@clamp:
    lda enemy_x, x
    jsr clamp_x
    sta enemy_x, x
    lda enemy_y, x
    cmp #ENEMY_MIN
    bcs :+
    lda #ENEMY_MIN
:
    cmp #ENEMY_MAX_Y + 1
    bcc :+
    lda #ENEMY_MAX_Y
:
    sta enemy_y, x
@mark:
    ; The grid, every other frame: the even enemies on one and the odd on
    ; the next. From the cell GRID_REACH above and left of it, 3 by 3 cells.
    txa
    eor frame_count
    lsr a
    bcs @done
    lda enemy_y, x
    sec
    sbc #GRID_REACH_Y
    bcs :+
    lda #0
:
    and #$F0
    sta temp
    lda enemy_x, x
    sec
    sbc #GRID_REACH_X
    bcs :+
    lda #0
:
    lsr a
    lsr a
    lsr a
    lsr a
    ora temp
    tay
    inx
    txa                 ; the enemy's number, plus 1
    dex
    sta field_grid, y
    sta field_grid + 1, y
    sta field_grid + 2, y
    sta field_grid + 16, y
    sta field_grid + 17, y
    sta field_grid + 18, y
    sta field_grid + 32, y
    sta field_grid + 33, y
    sta field_grid + 34, y
@done:
    rts
.endproc

; Keeps A between ENEMY_MIN and ENEMY_MAX_X.
.proc clamp_x
    cmp #ENEMY_MIN
    bcs :+
    lda #ENEMY_MIN
:
    cmp #ENEMY_MAX_X + 1
    bcc :+
    lda #ENEMY_MAX_X
:
    rts
.endproc

; Negates enemy X's horizontal velocity.
.proc turn_x
    sec
    lda #0
    sbc enemy_vx_low, x
    sta enemy_vx_low, x
    lda #0
    sbc enemy_vx, x
    sta enemy_vx, x
    rts
.endproc

; Negates enemy X's vertical velocity.
.proc turn_y
    sec
    lda #0
    sbc enemy_vy_low, x
    sta enemy_vy_low, x
    lda #0
    sbc enemy_vy, x
    sta enemy_vy, x
    rts
.endproc

; Draws every enemy.
.proc enemies_draw
    ldx #MAX_ENEMIES - 1
@enemy:
    lda enemy_state, x
    bne @draw
@next:
    dex
    bpl @enemy
    rts
@draw:
    lda enemy_y, x
    sec
    sbc #8
    bcc @next           ; not yet wholly on the screen
    beq @next
    sta sprite_y        ; its top line
    tay
    dey
    sty oam_y
    lda enemy_x, x
    sec
    sbc #8
    bcs :+
    lda #0
:
    sta sprite_x
    clc
    adc #8
    sta temp            ; the right half's x
    lda sprite_y
    cmp zone_bottom_start
    bcc @top
    oam_figure oam_bottom, bottom_next, bottom_free, SPRITE_ENEMY, PALETTE_ENEMY
    lda sprite_y
    cmp zone_top_end
    bcs @drawn
@top:
    oam_figure oam_top, top_next, top_free, SPRITE_ENEMY, PALETTE_ENEMY
@drawn:
    jmp @next
.endproc
