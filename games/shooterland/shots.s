; Shots: firing a volley, moving each shot a cell per tick, and what happens
; where it stops (GameSession's fire, stepProjectiles, landShot, place,
; blast and weightStep; projectile.ts and weight.ts).

.segment "CODE"

; ---------------------------------------------------------------------------
; Firing

; Fires a volley if the rules allow (GameSession.fire).
.proc fire
    lda store_open
    bne @refused
    lda shots_live
    bne @refused
    ldx #0
    jsr bar_blocked
    bcs @refused
    ldx #1
    jsr bar_blocked
    bcs @refused
    inc stat_shots
    bne :+
    inc stat_shots + 1
:   lda #0
    sta volley_crushes
    sta shot_slots
    ldx #0
@lane:
    jsr lane_in_use
    bcs @next
    jsr queue_shift
    sta s_kind
    jsr queue_top_up
    lda s_kind
    cmp #T_EMPTY
    beq @next
    jsr spawn_shot
@next:
    inx
    cpx #LANES
    bne @lane
    lda sim_events
    ora #EVENT_FIRED
    sta sim_events
    rts
@refused:
    lda sim_events
    ora #EVENT_CANT_FIRE
    sta sim_events
    rts
.endproc

; Starts a shot of s_kind from lane X at its bar's muzzle, one cell outside
; the board (spawnProjectile), in the next slot. Keeps X.
.proc spawn_shot
    ldy shot_slots
    inc shot_slots
    inc shots_live
    lda #1
    sta shot_live, y
    txa
    sta shot_lane, y
    lda s_kind
    sta shot_ammo, y
    lda #0
    sta shot_path_length, y
    jsr muzzle
    lda nc_col
    sta shot_col, y
    lda nc_row
    sta shot_row, y
    lda nc_dir
    sta shot_dir, y
    rts
.endproc

; nc_col, nc_row and nc_dir for a shot from lane X: Mary's fire up from
; below row 12, Poindexter's left from beyond column 12. Keeps X and Y.
.proc muzzle
    cpx #3
    bcs @poindexter
    txa
    clc
    adc bar_lane
    sta nc_col
    lda #OFF_BOARD
    sta nc_row
    lda #DIR_UP
    sta nc_dir
    rts
@poindexter:
    txa
    sec
    sbc #3
    clc
    adc bar_lane + 1
    sta nc_row
    lda #OFF_BOARD
    sta nc_col
    lda #DIR_LEFT
    sta nc_dir
    rts
.endproc

; Carry set if every lane of bar X that holds a thingy, weight or ramp is
; blocked at the board's edge (shooterBlocked; bombs and blanks never
; count). Keeps X.
.proc bar_blocked
    stx s_temp + 1
    lda #0
    sta s_count         ; lanes blocked
    ldy #0
@lane:
    tya
    cmp bar_size, x
    bcs @counted
    sty s_temp + 3
    global_lane
    tax
    jsr queue_front
    cmp #T_EMPTY
    beq @next
    cmp #T_BOMB
    beq @next
    jsr muzzle
    lda #1
    sta nc_blocking
    jsr next_cell
    bcs @next
    inc s_count
@next:
    ldx s_temp + 1
    ldy s_temp + 3
    iny
    bne @lane
@counted:
    lda s_count
    cmp bar_size, x
    rts
.endproc

; ---------------------------------------------------------------------------
; Moving

; Moves every shot in flight by a cell, in the order they were fired
; (stepProjectiles).
.proc step_shots
    ldx #0
@slot:
    cpx shot_slots
    bcs @done
    stx s_slot
    lda shot_live, x
    beq @next
    ; A shot that entered a land mine last tick sets it off and is gone.
    lda shot_col, x
    cmp #GRID
    bcs @step
    lda shot_row, x
    cmp #GRID
    bcs @step
    jsr shot_cell
    lda board, y
    cmp #T_MINE
    bne @step
    lda dying_ticks, y
    bne @step
    lda #DESTROY_DESTROYED
    jsr start_dying
    jsr remove_shot
    jmp @next
@step:
    jsr step_shot
@next:
    ldx s_slot
    inx
    bne @slot
@done:
    rts
.endproc

; Y = the cell shot X is in (on the board). Keeps X.
.proc shot_cell
    ldy shot_row, x
    lda row_base, y
    clc
    adc shot_col, x
    tay
    rts
.endproc

; Moves shot s_slot one cell, or stops it (stepOne).
.proc step_shot
    ldx s_slot
    lda shot_col, x
    sta nc_col
    lda shot_row, x
    sta nc_row
    lda shot_dir, x
    sta nc_dir
    lda #1
    sta nc_blocking
    jsr next_cell
    bcc @stopped
    ldx s_slot
    jsr shot_redraw     ; the cell it leaves
    lda nc_col
    sta shot_col, x
    lda nc_row
    sta shot_row, x
    lda nc_dir
    sta shot_dir, x
    jsr path_push
    jmp shot_redraw     ; the cell it enters
@stopped:
    ldx s_slot
    lda shot_ammo, x
    cmp #T_WEIGHT1
    bcc land_shot
    cmp #T_HEAVY + 1
    bcs land_shot
    jmp weight_step
.endproc

; A = shot X's first path slot (X * PATH_MAX), carry clear. Keeps X.
.proc path_base
    lda path_start, x
    clc
    rts
.endproc

.segment "RODATA"
path_start:
.repeat LANES, i
    .byte i * PATH_MAX
.endrepeat

.segment "CODE"

; Adds nc_idx to shot X's path. A full path forgets its oldest cell: a shot
; only ever backs up over its newest. Keeps X.
.proc path_push
    lda shot_path_length, x
    cmp #PATH_MAX
    bcc @room
    jsr path_base
    tay
    lda #PATH_MAX - 1
    sta s_temp
@forget:
    lda shot_path + 1, y
    sta shot_path, y
    iny
    dec s_temp
    bne @forget
    dec shot_path_length, x
@room:
    jsr path_base
    adc shot_path_length, x
    tay
    lda nc_idx
    sta shot_path, y
    inc shot_path_length, x
    rts
.endproc

; Marks the cell shot X is in for drawing, if it is on the board. Keeps X.
.proc shot_redraw
    lda shot_col, x
    cmp #GRID
    bcs @off
    lda shot_row, x
    cmp #GRID
    bcs @off
    jsr shot_cell
    jmp cell_mark
@off:
    rts
.endproc

; Takes shot X out of flight. Keeps X.
.proc remove_shot
    lda #0
    sta shot_live, x
    dec shots_live
    jmp shot_redraw
.endproc

; ---------------------------------------------------------------------------
; Stopping

; Shot s_slot has stopped: it lands where it is, or backs up along its path
; to the last free cell if another shot took this one, or goes back to its
; lane (landShot).
.proc land_shot
    ldx s_slot
    lda shot_col, x
    cmp #GRID
    bcs @outside
    lda shot_row, x
    cmp #GRID
    bcs @outside
    jsr shot_cell
    jsr is_free
    bcc @taken
    jmp place
@taken:
    ; Back along the path, newest cell first, past the one it is in.
    lda shot_path_length, x
    beq @back_to_lane
    dec shot_path_length, x
@back:
    lda shot_path_length, x
    beq @back_to_lane
    jsr path_base
    adc shot_path_length, x
    tay
    lda shot_path - 1, y
    tay
    jsr is_free
    bcs place
    dec shot_path_length, x
    jmp @back
@outside:
    ; It never entered: a bomb still blasts the lane's first cell.
    lda shot_ammo, x
    cmp #T_BOMB
    bne @back_to_lane
    jsr blast
    ldx s_slot
    jmp remove_shot
@back_to_lane:
    lda shot_ammo, x
    pha
    lda shot_lane, x
    tax
    pla
    jsr queue_unshift
    ldx s_slot
    jmp remove_shot
.endproc

; Puts shot s_slot's item in cell Y (place): a weight lands and vanishes, a
; bomb blasts.
.proc place
    sty s_idx
    ldx s_slot
    jsr remove_shot
    ldy s_idx
    jsr enemy_leaving   ; (a dying enemy's cell is free to land in)
    lda shot_ammo, x
    sta board, y
    lda #0
    sta dying_ticks, y
    sta dying_code, y
    jsr cell_changed
    lda sim_events
    ora #EVENT_LANDED
    sta sim_events
    lda shot_ammo, x
    cmp #T_BOMB
    beq @bomb
    cmp #T_WEIGHT1
    bcc @done
    cmp #T_HEAVY + 1
    bcs @done
    lda #DESTROY_POP
    jmp start_dying
@bomb:
    lda #DESTROY_BLAST
    jsr start_dying
    lda cell_col, y
    sta shot_col, x
    lda cell_row, y
    sta shot_row, x
    jmp blast
@done:
    rts
.endproc

; A bomb (shot s_slot, at its position) destroys the next cell in its
; direction unless what is there resists (blast, bombDestroys).
.proc blast
    ldx s_slot
    lda shot_col, x
    sta nc_col
    lda shot_row, x
    sta nc_row
    lda shot_dir, x
    sta nc_dir
    lda #0
    sta nc_blocking
    lda sim_events
    ora #EVENT_BOMB
    sta sim_events
    jsr next_cell
    bcc @done
    ldy nc_idx
    lda board, y
    cmp #T_EMPTY
    beq @done
    cmp #T_GREY
    beq @done
    cmp #T_CRONY_BLOCK
    bcs @done           ; enemy blocks (23-27)
    cmp #T_FATTY
    bcc @destroy        ; thingies, Cronies and Crazies
    cmp #T_SKULLY + 1
    bcc @done           ; Fatties, Fangies and Skullies
@destroy:
    cmp #T_CRONY
    bcc :+
    cmp #T_SKULLY + 1
    bcs :+
    lda sim_events
    ora #EVENT_KILL
    sta sim_events
:   lda #DESTROY_DESTROYED
    jmp start_dying
@done:
    rts
.endproc

; ---------------------------------------------------------------------------
; Weights

; Weight s_slot cannot move (weightStep): it shoves the run of objects ahead
; if it can, or crushes the first enemy in reach, or lands and vanishes.
.proc weight_step
    ldx s_slot
    lda shot_ammo, x
    sec
    sbc #T_WEIGHT1 - 1
    cmp #4
    bne :+
    lda #$FF            ; the strength-998 weight: more than any board
:   sta s_count         ; strength
    lda volley_crushes
    cmp s_count
    bcs @land
    lda shot_col, x
    cmp #GRID
    bcs @land
    lda shot_row, x
    cmp #GRID
    bcs @land
    jsr walk_weight_path
    lda volley_crushes
    bne @crush
    lda walk_run
    cmp #$FF
    beq @crush          ; the run reaches the edge or an enemy block
    lda s_count
    cmp walk_run
    bcc @crush          ; the run is longer than the weight's strength
    lda walk_length
    jmp shift_run
@crush:
    ; The first enemy within strength + 2 cells that a weight crushes, with
    ; something beyond it to crush it against.
    ldx #0
@cell:
    cpx walk_length
    bcs @land
    txa
    sec
    sbc #2
    bcc :+              ; cells 0 and 1 are always in reach
    cmp s_count
    bcs @land           ; past strength + 1
:   ldy walk_path, x
    lda board, y
    cmp #T_CRONY
    bcc @next
    cmp #T_SKULLY + 1
    bcs @next
    cmp #T_FANGIE
    bcs @next           ; an enemy a weight cannot crush (Fangie, Skully)
    lda volley_crushes
    cmp s_count
    bcs @next
    ; Crush it if the cell beyond holds something.
    inx
    cpx walk_length
    bcs @land
    ldy walk_path, x
    lda board, y
    cmp #T_EMPTY
    beq @land
    inc volley_crushes
    lda sim_events
    ora #EVENT_KILL
    sta sim_events
    txa                 ; shift the cells before the enemy into it
    jmp shift_run
@next:
    inx
    bne @cell
@land:
    jmp land_shot
.endproc

; Walks ahead of weight s_slot (walkWeightPath): its own cell, then cell
; after cell until a free one (mines count), the board's edge or an enemy
; block. Leaves the cells in walk_path (walk_length of them) and in
; walk_run the occupied cells before the free one ($FF if none).
.proc walk_weight_path
    ldx s_slot
    lda shot_col, x
    sta nc_col
    lda shot_row, x
    sta nc_row
    lda shot_dir, x
    sta nc_dir
    jsr shot_cell
    sty walk_path
    lda #1
    sta walk_length
    lda #0
    sta nc_blocking
@step:
    jsr next_cell
    bcs @moved
    ldy nc_row          ; it cannot move: the path ends with its cell again
    lda row_base, y
    clc
    adc nc_col
    jsr walk_push
    jmp @no_run
@moved:
    lda nc_idx
    jsr walk_push
    ldy nc_idx
    lda board, y
    cmp #T_CRONY_BLOCK
    bcc :+
    cmp #T_SKULLY_BLOCK + 1
    bcc @no_run
:   jsr is_free
    bcs @free
    lda walk_length
    cmp #WALK_MAX
    bcc @step
@no_run:
    lda #$FF
    sta walk_run
    rts
@free:
    lda walk_length
    sec
    sbc #2
    sta walk_run
    rts
.endproc

; Appends cell A to walk_path.
.proc walk_push
    ldx walk_length
    sta walk_path, x
    inc walk_length
    rts
.endproc

; Shifts walk_path's first A cells one along (shiftRun): from the far end,
; each takes what the cell before it holds, with its destroy animation. A
; land mine takes nothing: it goes off, and destroys what would have
; entered it.
.proc shift_run
    sta s_temp + 2
    ldx s_temp + 2
    dex                 ; i = count - 1
    beq @done
    lda #1              ; a mine, or the run's end, may take an enemy
    sta blocks_dirty
@cell:
    ldy walk_path, x    ; destination
    lda board, y
    cmp #T_MINE
    bne @move
    lda dying_ticks, y
    bne @move
    lda #DESTROY_DESTROYED
    jsr start_dying
    jmp @next
@move:
    sty s_idx
    ldy walk_path - 1, x ; source
    lda board, y
    sta s_temp
    lda dying_ticks, y
    sta s_temp + 1
    lda dying_code, y
    ldy s_idx
    sta dying_code, y
    lda s_temp + 1
    sta dying_ticks, y
    beq :+
    jsr dying_list_add  ; the animation moves with what is dying
:   lda s_temp
    sta board, y
    jsr cell_changed
@next:
    dex
    bne @cell
@done:
    rts
.endproc
