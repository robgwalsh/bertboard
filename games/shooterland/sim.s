; The rules: one level's simulation, a tick per frame.
;
; This is a port of the shooterland package's GameSession (and its
; projectile, match, weight and rosco modules), whose rules were read from
; the disassembled original. It keeps the same state, makes the same
; decisions in the same order and draws the same random numbers, so a test
; can run the package's simulation beside the ROM and compare them tick by
; tick (web/src/games/shooterland/oracle.test.ts). Comments name the
; package function each routine follows.
;
; A tick (sim_tick, GameSession.tick): apply the frame's command, count the
; tick, lose if Rosco took the bank below zero, move the shots, clear combos
; when no shot is in flight, pop the blocks of extinct enemies and win when
; none are left, walk Rosco, and age the destroy animations.

GRID         = 13
CELLS        = GRID * GRID
OFF_BOARD    = 13       ; a shot's row or column before it enters

; Tile ids, as the original's level files use them.
T_EMPTY      = $FF
T_BOMB       = 0
T_THING1     = 1        ; to 6
T_CRONY      = 7
T_CRAZY      = 8
T_FATTY      = 9
T_FANGIE     = 10
T_SKULLY     = 11
T_WEIGHT1    = 12       ; to 14; 15 is the unsold strength-998 weight
T_HEAVY      = 15
T_RAMP_TL    = 16       ; ramps, named by their open edges: TL TR BL BR
T_RAMP_BR    = 19
T_GREY       = 20
T_BROWN      = 21
T_MINE       = 22
T_CRONY_BLOCK = 23      ; to 27: one per enemy kind
T_SKULLY_BLOCK = 27

DIR_UP       = 0
DIR_DOWN     = 1
DIR_LEFT     = 2
DIR_RIGHT    = 3

; Destroy animations (the original's cell states).
DESTROY_BLAST     = 3
DESTROY_DESTROYED = 4
DESTROY_POP       = 8
DESTROY_TICKS     = 37  ; 11 frames of 56 ms

STATUS_PLAYING = 0
STATUS_WON     = 1
STATUS_LOST    = 2

; Commands, one per frame (GameSession's Command): the aim, then an action.
ACTION_NONE  = 0
ACTION_FIRE  = 1
ACTION_OPEN  = 2
ACTION_CLOSE = 3
ACTION_BUY   = 4

; Events for the presentation (sounds, the HUD), one bit each, gathered
; over a tick.
EVENT_FIRED     = %00000001
EVENT_LANDED    = %00000010
EVENT_COMBO     = %00000100
EVENT_BOMB      = %00001000
EVENT_KILL      = %00010000
EVENT_STOLE     = %00100000
EVENT_CANT_FIRE = %01000000
EVENT_POP       = %10000000

QUEUE_MAX    = 32       ; items a lane can hold (blanks the store adds included)
PATH_MAX     = 40       ; cells a shot remembers entering (the newest)
WALK_MAX     = 65       ; a weight looks this many cells ahead, its own included
LANES        = 6        ; Mary's three, then Poindexter's three
STORE_PARK   = 11       ; bars park at STORE_PARK - size while the store is open
MIN_PERIOD_MS = 1000    ; Rosco's trip never gets shorter

.segment "ZEROPAGE"
; The sim's own scratch, so it never shares `temp` with the drawing code.
nc_col:      .res 1     ; next_cell's position and direction, in and out
nc_row:      .res 1
nc_dir:      .res 1
nc_idx:      .res 1     ; the cell it moved into
nc_blocking: .res 1     ; nonzero: only enter free cells
nc_start:    .res 3     ; the position it started from
nc_guard:    .res 1
s_slot:      .res 1     ; the shot being moved
s_idx:       .res 1
s_kind:      .res 1
s_count:     .res 1
s_temp:      .res 4

.segment "PLAY"
; The level, in the order of its record in levels.s (level_load copies it):
; the bars' sizes (0 Mary's, at the bottom; 1 Poindexter's, at the right),
; Rosco's timings and the seconds to beat. Rosco's trip changes in play.
bar_size:       .res 2
lair_ticks:     .res 2
period_ms:      .res 2
period_ticks:   .res 2
interval_ticks: .res 2
steal_amount:   .res 1
speedup_percent: .res 1
time_to_beat:   .res 2
bar_lane:       .res 2  ; each bar's first lane
; The board: tile ids, and each cell's destroy animation (ticks left, 0 for
; none, and which animation).
board:          .res CELLS
dying_ticks:    .res CELLS
dying_code:     .res CELLS
; Ammunition per lane, loaded item first ($FF a blank).
queue:          .res LANES * QUEUE_MAX
queue_length:   .res LANES
; Shots in flight, in the order they were fired.
shot_live:      .res LANES
shot_lane:      .res LANES
shot_ammo:      .res LANES
shot_col:       .res LANES
shot_row:       .res LANES
shot_dir:       .res LANES
shot_path_length: .res LANES
shot_path:      .res LANES * PATH_MAX
shot_slots:     .res 1  ; slots the last volley used
shots_live:     .res 1
money:          .res 2  ; signed
ticks:          .res 3
status:         .res 1
store_open:     .res 1
volley_crushes: .res 1  ; enemies the volley's weights have crushed
combo_min:      .res 1
stat_shots:     .res 2
stat_combos:    .res 2
stat_pieces:    .res 2
stat_earned:    .res 2
stat_stolen:    .res 2
rng_state:      .res 4  ; Mulberry32's state
level_seed:     .res 4  ; the seed the level started from
; Rosco (the package's Rosco class).
rosco_emerged:  .res 1
rosco_cycle:    .res 2  ; ticks into the current trip
rosco_since:    .res 2  ; ticks since the last speed-up (or since he emerged)
rosco_steal_armed: .res 1
rosco_speedup_armed: .res 1
rosco_countdown: .res 2 ; whole seconds to the next speed-up
rosco_speedups: .res 1
; Elapsed time, for the HUD and the star.
seconds:        .res 2
seconds_ticks:  .res 1  ; ticks into the current second
enemy_count:    .res 5  ; per kind, dying ones included
; What the board needs recomputed, cleared by the consumer: the combos after
; any change of a cell's tile or of whether it is dying, the enemy counts
; and blocks after an enemy leaves the board.
combos_dirty:   .res 1
blocks_dirty:   .res 1
; The cells that may be dying, for advance_dying, and whether each is listed.
dying_list:     .res CELLS
dying_listed:   .res CELLS
dying_count:    .res 1
heavy_tick:     .res 1  ; nonzero when the tick looked for combos: a long one
sim_events:     .res 1
; The frame's command.
cmd_bottom:     .res 1  ; first lane of Mary's bar (signed)
cmd_right:      .res 1  ; first lane of Poindexter's
cmd_action:     .res 1
cmd_item:       .res 1  ; buy: the item, the bar (0, 1), its lane, how many
cmd_bar:        .res 1
cmd_lane:       .res 1
cmd_quantity:   .res 1
; Scratch for flood fills and weights.
visit_mark:     .res CELLS
visit_gen:      .res 1
flag_mark:      .res CELLS
flag_gen:       .res 1
fill_stack:     .res CELLS
combo_list:     .res CELLS
combo_count:    .res 1
walk_path:      .res WALK_MAX
walk_length:    .res 1
walk_run:       .res 1  ; occupied cells before the free one; $FF for none
; Cells whose picture changed, for the drawing code (cell_mark).
cell_dirty:     .res CELLS

.segment "CODE"

; ---------------------------------------------------------------------------
; Cells

; Marks cell Y changed: its picture, and the combos. Keeps A, X, Y.
.proc cell_changed
    pha
    lda #1
    sta combos_dirty
    pla
    jmp cell_mark
.endproc

; Before cell Y loses what it holds: if that is an enemy, the enemies are
; recounted (update_blocks), which only an enemy leaving the board can
; change. Keeps X and Y.
.proc enemy_leaving
    lda board, y
    sec
    sbc #T_CRONY
    cmp #5
    bcs @done
    lda #1
    sta blocks_dirty
@done:
    rts
.endproc

; Starts destroy animation A in cell Y (startDying). Keeps X and Y.
.proc start_dying
    sta dying_code, y
    lda #DESTROY_TICKS
    sta dying_ticks, y
    jsr dying_list_add
    lda sim_events
    ora #EVENT_POP
    sta sim_events
    jmp cell_changed
.endproc

; Cell Y is free to enter (isFree, land mines count): empty, dying or a
; mine. Carry set if so. Keeps X and Y.
.proc is_free
    lda dying_ticks, y
    bne @free
    lda board, y
    cmp #T_EMPTY
    beq @free
    cmp #T_MINE
    beq @free
    clc
    rts
@free:
    sec
    rts
.endproc

; The cell a shot at (nc_col, nc_row) moving nc_dir enters in one step
; (nextCell): ramps are crossed within the step, entering an open edge and
; leaving by the other; with nc_blocking set it moves only into a free cell.
; Carry set if it moves, with nc_col, nc_row, nc_dir and nc_idx the new
; cell; clear if not, with the position unchanged.
.proc next_cell
    lda nc_col
    sta nc_start
    lda nc_row
    sta nc_start + 1
    lda nc_dir
    sta nc_start + 2
    lda #32             ; ramps a step can cross (a ring of them never ends)
    sta nc_guard
@step:
    ldx nc_dir
    lda nc_row
    cpx #DIR_UP
    bne :+
    cmp #0
    beq @fail
:   cpx #DIR_DOWN
    bne :+
    cmp #GRID - 1
    bcs @fail
:   lda nc_col
    cpx #DIR_LEFT
    bne :+
    cmp #0
    beq @fail
:   cpx #DIR_RIGHT
    bne :+
    cmp #GRID - 1
    bcs @fail
:   clc
    adc dir_dcol, x
    sta nc_col
    lda nc_row
    clc
    adc dir_drow, x
    sta nc_row
    tay
    lda row_base, y
    clc
    adc nc_col
    sta nc_idx
    tay
    lda board, y
    cmp #T_RAMP_TL
    bcc @plain
    cmp #T_RAMP_BR + 1
    bcs @plain
    sbc #T_RAMP_TL - 1  ; carry is clear: subtracts T_RAMP_TL
    asl a
    asl a
    ora nc_dir
    tax
    lda deflect, x
    bmi @plain          ; a flat side: the ramp is just in the way
    sta nc_dir
    dec nc_guard
    beq @fail
    jmp @step
@plain:
    lda nc_blocking
    beq @moved
    jsr is_free
    bcc @fail
@moved:
    sec
    rts
@fail:
    lda nc_start
    sta nc_col
    lda nc_start + 1
    sta nc_row
    lda nc_start + 2
    sta nc_dir
    clc
    rts
.endproc

.segment "RODATA"
dir_dcol: .byte 0, 0, <-1, 1
dir_drow: .byte <-1, 1, 0, 0
; deflect[ramp * 4 + direction]: the direction a shot leaves, or $FF where
; it meets a flat side (RAMP_SHAPES): up, down, left, right.
deflect:
    .byte $FF, DIR_LEFT, $FF, DIR_UP        ; top+left
    .byte $FF, DIR_RIGHT, DIR_UP, $FF       ; top+right
    .byte DIR_LEFT, $FF, $FF, DIR_DOWN      ; bottom+left
    .byte DIR_RIGHT, $FF, DIR_DOWN, $FF     ; bottom+right
row_base:
.repeat GRID, r
    .byte r * GRID
.endrepeat
cell_col:
.repeat CELLS, i
    .byte i .mod GRID
.endrepeat
cell_row:
.repeat CELLS, i
    .byte i / GRID
.endrepeat

.segment "CODE"

; ---------------------------------------------------------------------------
; Ammunition

; The global lane of lane Y of bar X (0 Mary's, 1 Poindexter's) in A.
.macro global_lane
    tya
    cpx #0
    beq :+
    clc
    adc #3
:
.endmacro

; Sets s_temp+2 to lane X's first queue slot. Keeps X.
.proc queue_base
    txa
    asl a
    asl a
    asl a
    asl a
    asl a               ; x QUEUE_MAX (32)
    sta s_temp + 2
    rts
.endproc

; Removes lane X's front item into A ($FF if the lane is empty). Keeps X.
.proc queue_shift
    jsr queue_base
    lda queue_length, x
    bne :+
    lda #T_EMPTY
    rts
:
    stx s_temp + 3
    ldy s_temp + 2
    lda queue, y
    pha
    lda queue_length, x
    sta s_temp + 1      ; items to keep, less one
    dec s_temp + 1
    beq @moved
@move:
    lda queue + 1, y
    sta queue, y
    iny
    dec s_temp + 1
    bne @move
@moved:
    ldx s_temp + 3
    dec queue_length, x
    pla
    rts
.endproc

; Puts A in front of lane X's queue. Keeps X.
.proc queue_unshift
    sta s_temp
    jsr queue_base
    lda queue_length, x
    cmp #QUEUE_MAX
    bcs @full
    clc
    adc s_temp + 2
    tay                 ; the slot after the last
    lda queue_length, x
    beq @place
    sta s_temp + 1
@move:
    lda queue - 1, y
    sta queue, y
    dey
    dec s_temp + 1
    bne @move
@place:
    lda s_temp
    sta queue, y
    inc queue_length, x
@full:
    rts
.endproc

; Fills lane X's queue to two items from the random generator (topUp).
; Keeps X.
.proc queue_top_up
@more:
    lda queue_length, x
    cmp #2
    bcs @done
    stx s_temp + 3
    jsr rng_draw
    ldx s_temp + 3
    pha
    jsr queue_base
    lda queue_length, x
    clc
    adc s_temp + 2
    tay
    pla
    sta queue, y
    inc queue_length, x
    bne @more
@done:
    rts
.endproc

; Lane X's front item in A ($FF if none). Keeps X.
.proc queue_front
    lda queue_length, x
    beq @none
    jsr queue_base
    ldy s_temp + 2
    lda queue, y
    rts
@none:
    lda #T_EMPTY
    rts
.endproc


; Carry clear if lane X (0-5) is on its bar: Mary's lanes 0 to her size
; less one, Poindexter's 3 on. Keeps X and Y.
.proc lane_in_use
    txa
    cmp #3
    bcs @poindexter
    cmp bar_size
    rts
@poindexter:
    sbc #3
    cmp bar_size + 1
    rts
.endproc

; ---------------------------------------------------------------------------
; A level

; Starts the loaded level (level.s has filled board, the bars' sizes and
; Rosco's constants) with the random generator at level_seed: the
; GameSession constructor.
.proc sim_start
    ldx #3
@seed:
    lda level_seed, x
    sta rng_state, x
    dex
    bpl @seed
    jsr rng_start
    lda #0
    ldx #CELLS - 1
@cells:
    sta dying_ticks, x
    sta dying_code, x
    sta dying_listed, x
    dex
    cpx #$FF
    bne @cells
    ldx #LANES - 1
@lanes:
    sta queue_length, x
    sta shot_live, x
    dex
    bpl @lanes
    sta shot_slots
    sta shots_live
    sta bar_lane
    sta bar_lane + 1
    sta money
    sta money + 1
    sta ticks
    sta ticks + 1
    sta ticks + 2
    sta status
    sta store_open
    sta dying_count
    sta volley_crushes
    sta seconds
    sta seconds + 1
    sta seconds_ticks
    sta sim_events
    ldx #9
@stats:
    sta stat_shots, x
    dex
    bpl @stats
    lda #3
    sta combo_min
    lda #1
    sta combos_dirty
    sta blocks_dirty
    jsr rosco_start
    ; Two items in every lane in use, Mary's first (topUp in order).
    ldx #0
@ammo:
    jsr lane_in_use
    bcs :+
    jsr queue_top_up
:   inx
    cpx #LANES
    bne @ammo
    rts
.endproc

; ---------------------------------------------------------------------------
; The tick

; One tick (GameSession.tick), with the frame's command.
.proc sim_tick
    lda status
    beq :+
    rts
:
    lda #0
    sta sim_events
    sta heavy_tick
    jsr apply_command
    inc ticks
    bne :+
    inc ticks + 1
    bne :+
    inc ticks + 2
:   inc seconds_ticks
    lda seconds_ticks
    cmp #60
    bcc :+
    lda #0
    sta seconds_ticks
    inc seconds
    bne :+
    inc seconds + 1
:
    lda money + 1
    bpl @solvent
    lda #STATUS_LOST
    sta status
    rts
@solvent:
    jsr step_shots
    lda shots_live
    bne :+
    jsr resolve_combos
:   jsr update_blocks
    lda status
    bne :+
    jsr rosco_tick
:   jmp advance_dying
.endproc

; The frame's command: the aim, then its action (GameSession.apply).
.proc apply_command
    lda store_open
    bne @action
    ldx #0
    lda cmd_bottom
    jsr clamp_lane
    sta bar_lane
    ldx #1
    lda cmd_right
    jsr clamp_lane
    sta bar_lane + 1
@action:
    ldx cmd_action
    lda action_high, x
    pha
    lda action_low, x
    pha
    rts
.endproc

.segment "RODATA"
action_low:  .lobytes no_action - 1, fire - 1, open_store - 1, close_store - 1, buy - 1
action_high: .hibytes no_action - 1, fire - 1, open_store - 1, close_store - 1, buy - 1

.segment "CODE"

.proc no_action
    rts
.endproc

; ---------------------------------------------------------------------------
; The store

; Opens the store (openStore): a blank in front of every lane, and the bars
; parked at STORE_PARK less their size.
.proc open_store
    lda store_open
    ora status
    bne @done
    lda #1
    sta store_open
    jsr blank_every_lane
    ldx #0
@bar:
    lda #STORE_PARK
    sec
    sbc bar_size, x
    jsr clamp_lane
    sta bar_lane, x
    inx
    cpx #2
    bne @bar
@done:
    rts
.endproc

; Puts a blank in front of every lane in use.
.proc blank_every_lane
    ldx #0
@lane:
    jsr lane_in_use
    bcs @next
    lda #T_EMPTY
    jsr queue_unshift
@next:
    inx
    cpx #LANES
    bne @lane
    rts
.endproc

; Closes the store without buying (closeStore): every lane loses its front
; item, the blank, and is topped up.
.proc close_store
    lda store_open
    beq @done
    lda #0
    sta store_open
    ldx #0
@lane:
    jsr lane_in_use
    bcs @next
    jsr queue_shift
    jsr queue_top_up
@next:
    inx
    cpx #LANES
    bne @lane
@done:
    rts
.endproc

; Buys cmd_item for lane cmd_lane of bar cmd_bar (buy): it replaces the
; lane's front item. Bombs come cmd_quantity at a time while the money
; lasts, each after another blank in front of every lane. The other lanes
; keep their blanks (the original's quirk), and the store closes.
.proc buy
    lda store_open
    beq @done
    ldx cmd_bar
    lda cmd_lane
    cmp bar_size, x
    bcs @done
    ldx #STORE_GOODS - 1
@price:
    lda cmd_item
    cmp price_item, x
    beq @priced
    dex
    bpl @price
    rts
@priced:
    lda price_cost, x
    sta s_count
    jsr afford
    bcc @done
    ldx cmd_bar
    ldy cmd_lane
    global_lane
    sta s_idx           ; the lane
    lda #0
    sta s_temp + 3      ; bought
@one:
    ldx s_idx
    jsr queue_base
    ldy s_temp + 2
    lda cmd_item
    sta queue, y
    lda money
    sec
    sbc s_count
    sta money
    lda money + 1
    sbc #0
    sta money + 1
    inc s_temp + 3
    lda cmd_item
    cmp #T_BOMB
    bne @closed
    lda s_temp + 3
    cmp cmd_quantity
    bcs @closed
    jsr afford
    bcc @closed
    lda s_temp + 3
    pha
    jsr blank_every_lane
    pla
    sta s_temp + 3
    jmp @one
@closed:
    lda #0
    sta store_open
@done:
    rts
.endproc

; Carry set if money (signed) is at least s_count.
.proc afford
    lda money + 1
    bmi @no
    bne @yes
    lda money
    cmp s_count
    rts
@yes:
    sec
    rts
@no:
    clc
    rts
.endproc

.segment "RODATA"
; The store's prices (Rules.prices): weights, the bomb, ramps, thingies.
STORE_GOODS = 14
price_item: .byte T_WEIGHT1, T_WEIGHT1 + 1, T_WEIGHT1 + 2, T_BOMB
            .byte T_RAMP_TL, T_RAMP_TL + 1, T_RAMP_TL + 2, T_RAMP_TL + 3
            .byte T_THING1, T_THING1 + 1, T_THING1 + 2, T_THING1 + 3, T_THING1 + 4, T_THING1 + 5
price_cost: .byte 2, 3, 4, 3, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3

.segment "CODE"

; A (signed) clamped to bar X's lanes, 0 to 13 - size (clampLane).
.proc clamp_lane
    cmp #$80
    bcc :+
    lda #0
:   sta s_temp
    lda #GRID
    sec
    sbc bar_size, x
    cmp s_temp
    bcc :+
    lda s_temp
:   rts
.endproc

; Ages every destroy animation by a tick; one that ends removes its tile
; (advanceDying). The picture changes at the frames of each animation.
; Cells are independent of each other here, so the dying ones are taken
; from dying_list, in any order, rather than from the whole board.
.proc advance_dying
    ldx #0
@cell:
    cpx dying_count
    bcc :+
    rts
:   ldy dying_list, x
    lda dying_ticks, y
    beq @unlist         ; no longer dying (landed on, or moved from)
    lda board, y
    cmp #T_EMPTY
    bne @age
    lda #0              ; an emptied cell has nothing to animate
    sta dying_ticks, y
    sta dying_code, y
    beq @unlist
@age:
    lda dying_ticks, y
    cmp #1
    beq @gone
    sec
    sbc #1
    sta dying_ticks, y
    stx s_temp + 2
    tax
    lda frame_start, x
    beq :+
    jsr cell_mark
:   ldx s_temp + 2
    inx
    bne @cell
@gone:
    jsr enemy_leaving
    lda #0
    sta dying_ticks, y
    sta dying_code, y
    lda #T_EMPTY
    sta board, y
    jsr cell_changed
@unlist:
    ; The last entry takes this one's place, and is looked at next.
    lda #0
    sta dying_listed, y
    dec dying_count
    ldy dying_count
    lda dying_list, y
    sta dying_list, x
    jmp @cell
.endproc

; Lists cell Y as dying, unless it is already. Keeps A, X and Y.
.proc dying_list_add
    pha
    lda dying_listed, y
    bne @done
    lda #1
    sta dying_listed, y
    stx s_temp + 3
    ldx dying_count
    tya
    sta dying_list, x
    inc dying_count
    ldx s_temp + 3
@done:
    pla
    rts
.endproc

.segment "RODATA"
; Nonzero for the ticks left at which a destroy animation shows a new
; frame (draw.s: pops change every 10 ticks, blasts every 13).
frame_start:
.repeat DESTROY_TICKS + 1, i
    .byte (i = 27) | (i = 24) | (i = 17) | (i = 11) | (i = 7)
.endrepeat

.segment "CODE"
