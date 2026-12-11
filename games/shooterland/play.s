; Playing a level: the controller turned into the sim's commands, the
; store, pausing, and the sprites of the play screen.
;
; The D-pad moves a cursor over the board, and both bars follow it: Mary's
; under its column, Poindexter's beside its row. A fires every lane. B
; opens the store in the HUD column: Up and Down pick an item (Left and
; Right set how many bombs), A buys it (a copy of a thingy is picked on the
; board first), then the lane to load it into is picked; B goes back.
; Start pauses.

PLAY_PLAYING = 0
PLAY_STORE   = 1        ; the store's list
PLAY_COPY    = 2        ; picking a thingy on the board to copy
PLAY_LANE    = 3        ; picking the lane to load
PLAY_PAUSED  = 4
PLAY_ENDING  = 5        ; won or lost: a moment before the result

STORE_ITEMS  = 9        ; weights 1-3, bomb, four ramps, a copy
STORE_COPY   = 8
REPEAT_DELAY = 14       ; frames before a held direction repeats...
REPEAT_RATE  = 4        ; ...and between repeats
ENDING_FRAMES = 75

PAUSE_RESUME = 0
PAUSE_RETRY  = 1
PAUSE_QUIT   = 2

.segment "ZEROPAGE"
play_mode:     .res 1
cursor_col:    .res 1
cursor_row:    .res 1
repeat_timer:  .res 1
store_choice:  .res 1
store_quantity: .res 1
store_item:    .res 1   ; the tile id being bought
lane_choice:   .res 1   ; index into hud_lane
pause_choice:  .res 1
play_timer:    .res 1
hud_repaint:   .res 1   ; next HUD row to repaint, 0 when done
sprite_attr:   .res 1   ; sprite_add's attributes: palette and flips
moved:         .res 1   ; directions pressed or repeating this frame

.segment "BSS"
row_tiles:     .res 8   ; a HUD row being repainted: 4 tiles, then 4 below
row_palette:   .res 2   ; its palettes: columns 28-29, 30-31

.segment "CODE2"

; ---------------------------------------------------------------------------
; Starting

; Starts level level_number on the play screen: loads it, draws the board
; with rendering off, and starts the sim from a fresh seed.
.proc play_enter
    jsr rendering_off
    jsr level_load
    ldx #3
@seed:
    lda seed_mix, x
    sta level_seed, x
    dex
    bpl @seed
    jsr sim_start
    ldx #RNG_AHEAD
@ahead:
    txa
    pha
    jsr rng_refill
    pla
    tax
    dex
    bne @ahead
    jsr update_blocks   ; counts the enemies for the HUD's layout
    lda #1
    sta blocks_dirty
    jsr clear_nametables
    jsr hud_layout
    jsr board_draw_all
    jsr hud_draw_static
    jsr ppu_attributes
    jsr play_palette
    lda #CHR_COMMON
    sta chr_bg + 1
    lda level_world
    asl a
    asl a
    clc
    adc #CHR_PIECES
    sta chr_pieces
    sta chr_bg
    lda #0
    sta scroll_nametable
    sta play_mode
    sta store_open
    lda #6
    sta cursor_col
    sta cursor_row
    lda #BOARD_ROW
    sta hud_repaint
    jsr rendering_on
    lda level_world
    jmp music_play_world
.endproc

; Loads the world's palettes.
.proc play_palette
    lda level_world
    asl a
    asl a
    asl a
    asl a
    asl a
    clc
    adc #<world_palettes
    sta pointer
    lda #>world_palettes
    adc #0
    sta pointer + 1
    jmp palette_load
.endproc

; ---------------------------------------------------------------------------
; Each frame

.proc play_update
    lda #ACTION_NONE
    sta cmd_action
    jsr read_directions
    lda play_mode
    asl a
    tax
    lda play_modes + 1, x
    pha
    lda play_modes, x
    pha
    rts
.endproc

.segment "RODATA"
play_modes:
    .word play_playing - 1, play_store - 1, play_copy - 1, play_lane - 1
    .word play_paused - 1, play_ending - 1

.segment "CODE2"

; Sets `moved` to the direction buttons pressed this frame, or held long
; enough to repeat.
.proc read_directions
    lda pressed
    and #BUTTON_UP | BUTTON_DOWN | BUTTON_LEFT | BUTTON_RIGHT
    beq @held
    sta moved
    lda #REPEAT_DELAY
    sta repeat_timer
    rts
@held:
    lda #0
    sta moved
    lda buttons
    and #BUTTON_UP | BUTTON_DOWN | BUTTON_LEFT | BUTTON_RIGHT
    beq @done
    dec repeat_timer
    bne @done
    lda #REPEAT_RATE
    sta repeat_timer
    lda buttons
    and #BUTTON_UP | BUTTON_DOWN | BUTTON_LEFT | BUTTON_RIGHT
    sta moved
@done:
    rts
.endproc

; Moves the board cursor by `moved`.
.proc move_cursor
    lda moved
    and #BUTTON_LEFT
    beq :+
    lda cursor_col
    beq :+
    dec cursor_col
:   lda moved
    and #BUTTON_RIGHT
    beq :+
    lda cursor_col
    cmp #GRID - 1
    bcs :+
    inc cursor_col
:   lda moved
    and #BUTTON_UP
    beq :+
    lda cursor_row
    beq :+
    dec cursor_row
:   lda moved
    and #BUTTON_DOWN
    beq :+
    lda cursor_row
    cmp #GRID - 1
    bcs :+
    inc cursor_row
:   rts
.endproc

; The aim follows the cursor: each bar centred on it (the sim keeps the
; bars on the board).
.proc aim_at_cursor
    lda bar_size
    sec
    sbc #1
    lsr a
    sta s_temp
    lda cursor_col
    sec
    sbc s_temp
    sta cmd_bottom
    lda bar_size + 1
    sec
    sbc #1
    lsr a
    sta s_temp
    lda cursor_row
    sec
    sbc s_temp
    sta cmd_right
    rts
.endproc

; Runs the sim's tick, then plays its sounds and checks for the end.
.proc tick_and_listen
    jsr sim_tick
    jsr play_sounds
    lda status
    beq @done
    lda #PLAY_ENDING
    sta play_mode
    lda #ENDING_FRAMES
    sta play_timer
    jsr music_stop
    lda status
    cmp #STATUS_WON
    bne :+
    lda #SFX_WIN
    jmp sound_play
:   lda #SFX_LOSE
    jmp sound_play
@done:
    rts
.endproc

.proc play_playing
    jsr move_cursor
    jsr aim_at_cursor
    lda pressed
    and #BUTTON_START
    beq :+
    jmp pause_enter
:   lda pressed
    and #BUTTON_A
    beq :+
    lda #ACTION_FIRE
    sta cmd_action
:   lda pressed
    and #BUTTON_B
    beq :+
    jsr store_open_command
:   jmp tick_and_listen
.endproc

.proc play_ending
    dec play_timer
    bne @done
    jmp result_enter
@done:
    rts
.endproc

; ---------------------------------------------------------------------------
; The store

; Opens the store, if the sim will (the frame's command), and repaints the
; HUD column as its list.
.proc store_open_command
    ; Not while the queues are near full: buying adds blanks to every lane.
    ldx #LANES - 1
@lane:
    lda queue_length, x
    cmp #QUEUE_MAX - 12
    bcs @refused
    dex
    bpl @lane
    lda #ACTION_OPEN
    sta cmd_action
    lda #PLAY_STORE
    sta play_mode
    lda #0
    sta store_choice
    lda #1
    sta store_quantity
    lda #BOARD_ROW
    sta hud_repaint
    lda #SFX_MENU_SELECT
    jmp sound_play
@refused:
    lda #SFX_BUZZ
    jmp sound_play
.endproc

; Closes the store and gives the column back to the HUD.
.proc store_leave
    lda #PLAY_PLAYING
    sta play_mode
    lda #BOARD_ROW
    sta hud_repaint
    rts
.endproc

.proc play_store
    lda pressed
    and #BUTTON_START
    beq :+
    jmp pause_enter
:   lda moved
    and #BUTTON_UP
    beq :+
    lda store_choice
    beq :+
    dec store_choice
    jsr menu_move_sound
:   lda moved
    and #BUTTON_DOWN
    beq :+
    lda store_choice
    cmp #STORE_ITEMS - 1
    bcs :+
    inc store_choice
    jsr menu_move_sound
:   jsr bomb_quantity
    lda pressed
    and #BUTTON_B
    beq @no_close
    lda #ACTION_CLOSE
    sta cmd_action
    jsr store_leave
    jmp tick_and_listen
@no_close:
    lda pressed
    and #BUTTON_A
    beq @tick
    ldx store_choice
    lda store_price, x
    cmp money
    lda #0
    sbc money + 1
    bvc :+
    eor #$80
:   bmi @afford         ; money >= price
    lda #SFX_BUZZ
    jsr sound_play
    jmp @tick
@afford:
    cpx #STORE_COPY
    bne :+
    lda #PLAY_COPY
    sta play_mode
    lda #SFX_MENU_SELECT
    jsr sound_play
    jmp @tick
:   lda store_goods, x
    sta store_item
    jsr lane_enter
@tick:
    jmp tick_and_listen
.endproc

; On the bomb, Left and Right change how many to buy: 1 to what the money
; covers at $3 each.
.proc bomb_quantity
    lda store_choice
    cmp #3
    bne @done
    lda moved
    and #BUTTON_LEFT
    beq :+
    lda store_quantity
    cmp #2
    bcc :+
    dec store_quantity
    jsr quantity_changed
:   lda moved
    and #BUTTON_RIGHT
    beq @done
    lda money + 1
    bne @done           ; negative money buys nothing
    lda store_quantity
    clc
    adc #1
    sta s_temp
    asl a
    adc s_temp          ; 3 per bomb
    cmp money
    beq :+
    bcs @done
:   lda store_quantity
    cmp #9
    bcs @done
    inc store_quantity
    jmp quantity_changed
@done:
    rts
.endproc

; Repaints the bomb's row for its new quantity.
.proc quantity_changed
    jsr menu_move_sound
    lda #BOARD_ROW + 6
    sta hud_repaint
    rts
.endproc

.segment "RODATA"
; The store's items: weights 1-3, the bomb, the ramps (TL TR BL BR), a copy.
store_goods: .byte T_WEIGHT1, T_WEIGHT1 + 1, T_WEIGHT1 + 2, T_BOMB, 16, 17, 18, 19, T_THING1
store_price: .byte 2, 3, 4, 3, 2, 2, 2, 2, 3

.segment "CODE2"

; Picking a thingy on the board to copy: the cursor moves; A takes the
; thingy under it, B goes back to the list.
.proc play_copy
    jsr move_cursor
    lda pressed
    and #BUTTON_B
    beq :+
    lda #PLAY_STORE
    sta play_mode
    jmp tick_and_listen
:   lda pressed
    and #BUTTON_A
    beq @tick
    ldx cursor_row
    lda row_base, x
    clc
    adc cursor_col
    tay
    lda board, y
    beq @no             ; the bomb
    cmp #T_THING1 + 6
    bcs @no
    sta store_item
    jsr lane_enter
    jmp @tick
@no:
    lda #SFX_BUZZ
    jsr sound_play
@tick:
    jmp tick_and_listen
.endproc

; On to picking the lane for store_item.
.proc lane_enter
    lda #PLAY_LANE
    sta play_mode
    lda #0
    sta lane_choice
    lda #SFX_MENU_SELECT
    jmp sound_play
.endproc

; Picking the lane: any direction steps through the lanes in use; A loads
; the item (the sim closes the store), B goes back to the list.
.proc play_lane
    lda moved
    and #BUTTON_UP | BUTTON_LEFT
    beq :+
    lda lane_choice
    bne @back
    lda hud_lanes
@back:
    sec
    sbc #1
    sta lane_choice
    jsr menu_move_sound
:   lda moved
    and #BUTTON_DOWN | BUTTON_RIGHT
    beq :+
    inc lane_choice
    lda lane_choice
    cmp hud_lanes
    bcc :+
    lda #0
    sta lane_choice
:   jsr menu_move_sound_if_moved
    lda pressed
    and #BUTTON_B
    beq :+
    lda #PLAY_STORE
    sta play_mode
    jmp tick_and_listen
:   lda pressed
    and #BUTTON_A
    beq @tick
    lda #ACTION_BUY
    sta cmd_action
    lda store_item
    sta cmd_item
    ldx lane_choice
    lda hud_lane, x
    ldx #0
    cmp #3
    bcc :+
    sbc #3
    inx
:   stx cmd_bar
    sta cmd_lane
    lda #1
    ldx store_choice
    cpx #3
    bne :+
    lda store_quantity
:   sta cmd_quantity
    jsr store_leave
    lda #SFX_BUY
    jsr sound_play
@tick:
    jmp tick_and_listen
.endproc

; The menu sound, when a direction moved the choice (play_lane's down and
; right step; up and left sound themselves).
.proc menu_move_sound_if_moved
    lda moved
    and #BUTTON_DOWN | BUTTON_RIGHT
    beq @done
    jmp menu_move_sound
@done:
    rts
.endproc

.proc menu_move_sound
    lda #SFX_MENU_MOVE
    jmp sound_play
.endproc

; ---------------------------------------------------------------------------
; The HUD column, repainted a row (16 pixels) per frame: after the level
; starts, and whenever the store takes the column or gives it back.

.proc hud_repaint_step
    lda hud_repaint
    bne :+
    rts
:   sta s_temp + 2
    lda vram_budget
    cmp #2 * (COST_TEXT + 8) + 2 * COST_ATTR
    bcs :+
    rts
:   lda attr_count
    cmp #ATTR_MAX - 2
    bcc :+
    rts
:   lda text_length     ; room for both runs, so neither vram_begin fails
    cmp #TEXT_MAX - 2 * (3 + 4) + 1
    bcc :+
    rts
:   ldx #7
    lda #0
@blank:
    sta row_tiles, x
    dex
    bpl @blank
    lda #2
    sta row_palette
    sta row_palette + 1
    lda play_mode
    beq @hud
    cmp #PLAY_PAUSED
    bcs @hud
    jsr store_row
    jmp @write
@hud:
    jsr hud_row
@write:
    ; Two runs of four tiles, columns 28-31, and the two palettes.
    jsr row_address
    lda s_temp + 1
    clc
    adc #HUD_COLUMN
    tay
    ldx s_temp
    lda #4
    jsr vram_begin
    ldy #0
:   lda row_tiles, y
    sta text_queue, x
    inx
    iny
    cpy #4
    bne :-
    lda s_temp + 1
    clc
    adc #HUD_COLUMN + 32
    tay
    lda s_temp
    adc #0
    tax
    lda #4
    jsr vram_begin
    ldy #4
:   lda row_tiles, y
    sta text_queue, x
    inx
    iny
    cpy #8
    bne :-
    ldx #HUD_COLUMN
    ldy s_temp + 2
    lda row_palette
    jsr attr_set
    ldx #HUD_COLUMN + 2
    ldy s_temp + 2
    lda row_palette + 1
    jsr attr_set
    lda s_temp + 2
    clc
    adc #2
    cmp #BANK_ROW + 2
    bcc :+
    lda #0
:   sta hud_repaint
    rts
.endproc

; Puts the four tiles of cell_tiles in row_tiles at column A (0 for the
; icon column, 2 for the next).
.proc row_cell
    tax
    lda cell_tiles
    sta row_tiles, x
    lda cell_tiles + 1
    sta row_tiles + 1, x
    lda cell_tiles + 2
    sta row_tiles + 4, x
    lda cell_tiles + 3
    sta row_tiles + 5, x
    rts
.endproc

; The HUD's row s_temp + 2, in row_tiles: blank where hud_update draws (the
; lanes' items, counts, the countdown), which it is told to redraw.
.proc hud_row
    lda s_temp + 2
    sec
    sbc #BOARD_ROW
    lsr a               ; the row pair's number
    cmp hud_lanes
    bcs @not_lane
    tax
    lda #$FE
    sta shown_next, x
    rts
@not_lane:
    lda s_temp + 2
    sec
    sbc hud_kind_row
    bcc @not_kind
    lsr a
    cmp hud_kinds
    bcs @not_kind
    tax
    lda #$FE
    sta shown_count, x
    lda hud_kind, x
    clc
    adc #T_CRONY
    jsr piece_tiles
    lda cell_palette
    sta row_palette
    lda #0
    jmp row_cell
@not_kind:
    lda s_temp + 2
    cmp hud_stump_row
    bne @not_stump
    lda #$FE
    sta shown_countdown
    lda #0
    sta row_palette + 1
    lda #BIG_STUMP
    jsr big_tiles
    lda #2
    jmp row_cell
@not_stump:
    cmp #BANK_ROW
    bne @track
    lda #BIG_BANK
    jsr big_tiles
    lda #2
    jmp row_cell
@track:
    bcs @done           ; (below the bank: nothing)
    cmp hud_stump_row
    bcc @done
    lda #TILE_DOT
    sta row_tiles + 6
@done:
    rts
.endproc

; The store's row s_temp + 2, in row_tiles: an item and its price, with
; the bomb's quantity under its price.
.proc store_row
    lda s_temp + 2
    sec
    sbc #BOARD_ROW
    lsr a
    cmp #STORE_ITEMS
    bcs @done
    sta s_count
    tax
    lda store_goods, x
    cpx #STORE_COPY
    bne :+
    lda #T_THING1       ; the copy shows a thingy
:   jsr piece_of
    jsr piece_tiles
    lda cell_palette
    sta row_palette
    lda #0
    jsr row_cell
    ldx s_count
    lda #'$'
    sta row_tiles + 2
    lda store_price, x
    clc
    adc #TILE_DIGIT_0
    sta row_tiles + 3
    cpx #3
    bne @done
    lda #TILE_TIMES
    sta row_tiles + 6
    lda store_quantity
    clc
    adc #TILE_DIGIT_0
    sta row_tiles + 7
@done:
    rts
.endproc

; ---------------------------------------------------------------------------
; Pausing: the kill chart and a menu on nametable 1, with the board kept on
; nametable 0.

.proc pause_enter
    jsr rendering_off
    jsr pause_draw
    lda #CTRL_NAMETABLE_1
    sta scroll_nametable
    lda #PLAY_PAUSED
    sta play_mode
    lda #PAUSE_RESUME
    sta pause_choice
    lda #SFX_MENU_SELECT
    jsr sound_play
    jmp rendering_on
.endproc

.proc play_paused
    lda moved
    and #BUTTON_UP
    beq :+
    lda pause_choice
    beq :+
    dec pause_choice
    jsr menu_move_sound
:   lda moved
    and #BUTTON_DOWN
    beq :+
    lda pause_choice
    cmp #PAUSE_QUIT
    bcs :+
    inc pause_choice
    jsr menu_move_sound
:   lda pressed
    and #BUTTON_START
    bne @resume
    lda pressed
    and #BUTTON_A
    beq @done
    lda pause_choice
    beq @resume
    ; Retry or quit: leaving after 5 seconds of play counts as a loss.
    jsr record_quit
    lda pause_choice
    cmp #PAUSE_RETRY
    bne :+
    jmp play_enter
:   jmp map_enter
@resume:
    lda #0
    sta scroll_nametable
    lda #PLAY_PLAYING
    ldx store_open
    beq :+
    lda #PLAY_STORE
:   sta play_mode
    lda #SFX_MENU_SELECT
    jmp sound_play
@done:
    rts
.endproc

; Draws the pause screen on nametable 1: what kills each enemy, and the
; menu. Rendering must be off.
.proc pause_draw
    ldx #>NAMETABLE_1
    ldy #<NAMETABLE_1
    jsr ppu_address
    lda #0
    ldx #0
    jsr ppu_fill
    jsr ppu_fill
    jsr ppu_fill
    ldx #192
    jsr ppu_fill        ; 960 tiles
    lda #%10101010      ; palette 2, white text, except the icons below
    ldx #64
    jsr ppu_fill
    point_at pause_texts
    jsr ppu_strings
    ; An icon per row of the chart, at columns 2-3.
    lda #0
    sta s_count
@enemy:
    lda s_count
    clc
    adc #T_CRONY
    jsr piece_tiles
    ldx s_count
    lda pause_icon_lo, x
    tay
    lda pause_icon_hi, x
    tax
    jsr ppu_cell
    inc s_count
    lda s_count
    cmp #5
    bne @enemy
    ; Their palettes: the attribute bytes of rows 8-19, columns 0-3.
    ldx #2
@attribute:
    stx s_count
    lda pause_attr_index, x
    tay
    ldx #>(NAMETABLE_1 + ATTRIBUTES)
    jsr ppu_address
    ldx s_count
    lda pause_attr_value, x
    sta PPUDATA
    dex
    bpl @attribute
    rts
.endproc

; Writes the positioned strings at (pointer) one after another, up to an
; address of 0. Rendering must be off.
.proc ppu_strings
@string:
    ldy #0
    lda (pointer), y
    beq @done
    jsr ppu_string      ; leaves Y on the string's TEXT_END
    iny
    tya
    clc
    adc pointer
    sta pointer
    bcc @string
    inc pointer + 1
    bne @string
@done:
    rts
.endproc

; A row of the kill chart: a mark under each column (3+, 4+, bomb, weight,
; mine).
.macro chart_row row, m3, m4, mb, mw, mm
    .dbyt NAMETABLE_1 + (row) * 32 + 6
    .byte m3, 0, 0, 0, m4, 0, 0, 0, 0, mb, 0, 0, 0, 0, 0, mw, 0, 0, 0, 0, 0, mm, TEXT_END
.endmacro

PAUSE_MENU_ROW = 22     ; Resume, Retry and Quit, two rows apart

.segment "RODATA"
; What kills each enemy (rules.ts' kill table, the original's pause chart).
pause_texts:
    text_on_1 3, 13, "PAUSED"
    text_on_1 5, 5, "Combo"
    text_on_1 6, 5, "3+  4+  Bomb Weight Mine"
    chart_row 8,  TILE_CHECK, TILE_CHECK, TILE_CHECK, TILE_CHECK, TILE_CHECK
    chart_row 10, '-', '-', TILE_CHECK, TILE_CHECK, TILE_CHECK
    chart_row 12, '-', TILE_CHECK, '-', TILE_CHECK, TILE_CHECK
    chart_row 14, '-', TILE_CHECK, '-', '-', TILE_CHECK
    chart_row 16, '-', '-', '-', '-', TILE_CHECK
    text_on_1 PAUSE_MENU_ROW, 13, "Resume"
    text_on_1 PAUSE_MENU_ROW + 2, 13, "Retry"
    text_on_1 PAUSE_MENU_ROW + 4, 13, "Quit"
    .byte 0
; The icons' top-left tiles: Crony, Crazy, Fatty, Fangie, Skully.
pause_icon_lo:
.repeat 5, k
    .byte <(NAMETABLE_1 + (8 + 2 * k) * 32 + 2)
.endrepeat
pause_icon_hi:
.repeat 5, k
    .byte >(NAMETABLE_1 + (8 + 2 * k) * 32 + 2)
.endrepeat
; Attribute bytes 16, 24 and 32 (rows 8-11, 12-15, 16-19; columns 0-3):
; white text on the left, the icons' palettes on the right (Crony P0 over
; Crazy P1, Fatty P0 over Fangie P2, Skully P3 over nothing).
pause_attr_index: .byte <(ATTRIBUTES + 16), <(ATTRIBUTES + 24), <(ATTRIBUTES + 32)
pause_attr_value:
    .byte 2 | (0 << 2) | (2 << 4) | (1 << 6)
    .byte 2 | (0 << 2) | (2 << 4) | (2 << 6)
    .byte 2 | (3 << 2) | (2 << 4) | (2 << 6)

.segment "CODE2"

; ---------------------------------------------------------------------------
; Sprites

; Adds a sprite: tile A at (X, Y) with attributes sprite_attr. Keeps X and Y.
.proc sprite_add
    sta s_temp
    stx s_temp + 1
    ldx oam_used
    beq @full           ; wrapped: all 64 in use
    dey                 ; OAM's Y is the line above the sprite
    tya
    sta oam_page, x
    iny
    lda s_temp
    sta oam_page + 1, x
    lda sprite_attr
    sta oam_page + 2, x
    lda s_temp + 1
    sta oam_page + 3, x
    txa
    clc
    adc #4
    sta oam_used
@full:
    ldx s_temp + 1
    rts
.endproc

; Hides every sprite, for a frame's sprites to be added. Sprite 0 stays
; hidden: oam_used is the next free entry's offset from 4 on, and 0 once
; the other 63 are in use.
.proc sprites_clear
    lda #$FF            ; below the screen
    ldx #0
@sprite:
    sta oam_page, x
    sta oam_page + 4, x
    sta oam_page + 8, x
    sta oam_page + 12, x
    sta oam_page + 16, x
    sta oam_page + 20, x
    sta oam_page + 24, x
    sta oam_page + 28, x
    pha
    txa
    clc
    adc #32
    tax
    pla
    bcc @sprite
    lda #4
    sta oam_used
    rts
.endproc

; The play screen's sprites.
.proc play_sprites
    jsr sprites_clear
    lda play_mode
    cmp #PLAY_PAUSED
    bne :+
    ; The pause menu's pointer.
    lda #0
    sta sprite_attr
    lda pause_choice
    asl a
    asl a
    asl a
    asl a
    clc
    adc #PAUSE_MENU_ROW * 8
    tay
    ldx #11 * 8
    lda #SPR_POINTER
    jmp sprite_add
:   jsr slot_sprites
    jsr marker_sprites
    jsr cursor_sprites
    jmp rosco_sprite
.endproc

; A ring round each lane's slot and its loaded item: Mary's red under the
; board, Poindexter's blue beside it.
.proc slot_sprites
    lda bar_size
    beq @poindexter
    sta s_count
    lda bar_lane
    asl a
    asl a
    asl a
    asl a
    tax                 ; x of her first slot
    ldy #SLOT_ROW * 8
    lda #SPR_SLOT_MARY
    sta s_temp + 3
@mary:
    jsr ring_add
    txa
    clc
    adc #16
    tax
    dec s_count
    bne @mary
@poindexter:
    lda bar_size + 1
    beq @done
    sta s_count
    lda bar_lane + 1
    asl a
    asl a
    asl a
    asl a
    adc #BOARD_ROW * 8
    tay                 ; y of his first slot
    ldx #SLOT_COLUMN * 8
    lda #SPR_SLOT_POIN
    sta s_temp + 3
@post:
    jsr ring_add
    tya
    clc
    adc #16
    tay
    dec s_count
    bne @post
@done:
    rts
.endproc

; A 16x16 ring at X, Y: tile s_temp + 3 is its top left corner, flipped
; for the other three. Keeps X and Y.
.proc ring_add
    lda #0
    sta sprite_attr
    lda s_temp + 3
    jsr sprite_add
    txa
    clc
    adc #8
    tax
    lda #SPRITE_FLIP_H
    sta sprite_attr
    lda s_temp + 3
    jsr sprite_add
    tya
    clc
    adc #8
    tay
    lda #SPRITE_FLIP_H | SPRITE_FLIP_V
    sta sprite_attr
    lda s_temp + 3
    jsr sprite_add
    txa
    sec
    sbc #8
    tax
    lda #SPRITE_FLIP_V
    sta sprite_attr
    lda s_temp + 3
    jsr sprite_add
    tya
    sec
    sbc #8
    tay
    rts
.endproc

; A red or blue mark by each lane's row in the HUD, and in the store the
; cursor's corners round the item or the slot of the lane being picked.
.proc marker_sprites
    lda #0
    sta sprite_attr
    ldx #0
@lane:
    cpx hud_lanes
    bcs @store
    stx s_count
    lda play_mode
    bne @next           ; the store has the column
    txa
    asl a
    asl a
    asl a
    asl a
    adc #BOARD_ROW * 8 + 4
    tay
    lda hud_lane, x
    cmp #3
    lda #SPR_MARK_MARY
    bcc :+
    lda #SPR_MARK_POIN
:   ldx #HUD_COLUMN * 8 + 8
    jsr sprite_add
@next:
    ldx s_count
    inx
    bne @lane
@store:
    lda play_mode
    cmp #PLAY_STORE
    beq @item
    cmp #PLAY_COPY
    beq @item
    cmp #PLAY_LANE
    bne @done
    ; The lane's slot.
    ldx lane_choice
    lda hud_lane, x
    cmp #3
    bcs @poindexter
    adc bar_lane
    asl a
    asl a
    asl a
    asl a
    tax
    ldy #SLOT_ROW * 8
    jmp corners_add
@poindexter:
    sbc #3              ; (carry set: lane 3 on)
    clc
    adc bar_lane + 1
    asl a
    asl a
    asl a
    asl a
    adc #BOARD_ROW * 8
    tay
    ldx #SLOT_COLUMN * 8
    jmp corners_add
@item:
    lda store_choice
    asl a
    asl a
    asl a
    asl a
    adc #BOARD_ROW * 8
    tay
    ldx #HUD_COLUMN * 8
    jmp corners_add
@done:
    rts
.endproc

; The cursor's four corners, on the board while aiming or copying.
.proc cursor_sprites
    lda play_mode
    beq :+
    cmp #PLAY_COPY
    beq :+
    rts
:   lda cursor_col
    asl a
    asl a
    asl a
    asl a
    tax
    lda cursor_row
    asl a
    asl a
    asl a
    asl a
    adc #BOARD_ROW * 8
    tay
    jmp corners_add
.endproc

; The cursor's four corners round the 16x16 cell at X, Y.
.proc corners_add
    lda #0
    sta sprite_attr
    lda #SPR_CURSOR
    jsr sprite_add
    txa
    clc
    adc #8
    tax
    lda #SPR_CURSOR + 1
    jsr sprite_add
    tya
    clc
    adc #8
    tay
    lda #SPR_CURSOR + 3
    jsr sprite_add
    txa
    sec
    sbc #8
    tax
    lda #SPR_CURSOR + 2
    jmp sprite_add
.endproc

; Rosco on his track, once out of his lair: down to the bank in the first
; half of his trip, back up in the second.
.proc rosco_sprite
    lda rosco_emerged
    bne :+
    rts
:   lda play_mode
    beq :+
    cmp #PLAY_ENDING
    beq :+
    rts                 ; the store has the column
:   lda #1
    sta sprite_attr
    ; The track runs from below the stump to above the bank.
    lda hud_stump_row
    asl a
    asl a
    asl a
    clc
    adc #16
    sta s_temp + 2      ; top
    lda #BANK_ROW * 8 - 16
    sec
    sbc s_temp + 2
    sta factor          ; its length
    lda #0
    sta factor + 1
    ; half = period / 2; going down while cycle < half.
    lda period_ticks + 1
    lsr a
    sta divisor + 1
    lda period_ticks
    ror a
    sta divisor
    lda rosco_cycle
    cmp divisor
    lda rosco_cycle + 1
    sbc divisor + 1
    bcs @up
    lda rosco_cycle
    ldx rosco_cycle + 1
    jsr track_fraction
    lda s_temp + 2
    clc
    adc dividend
    tay
    lda #SPR_ROSCO
    bne @draw
@up:
    ; Coming back: (cycle - half) of (period - half).
    lda rosco_cycle
    sec
    sbc divisor
    pha
    lda rosco_cycle + 1
    sbc divisor + 1
    pha
    lda period_ticks
    sec
    sbc divisor
    sta divisor
    lda period_ticks + 1
    sbc divisor + 1
    sta divisor + 1
    pla
    tax
    pla
    jsr track_fraction
    lda #BANK_ROW * 8 - 16
    sec
    sbc dividend
    tay
    lda #SPR_ROSCO + 4
@draw:
    sta s_temp + 3
    lda frame_count
    and #%00001000
    beq :+
    lda #2              ; the other step
:   clc
    adc s_temp + 3
    ldx #HUD_COLUMN * 8 + 16
    jmp sprite16
.endproc

; dividend = factor * (A low, X high) / divisor: Rosco's distance along
; his track for that many ticks of the leg.
.proc track_fraction
    sta product
    stx product + 1
    ; (ticks * length) fits 24 bits: ticks < 4096 and length < 256.
    lda factor
    sta s_temp
    lda product
    sta factor
    lda product + 1
    sta factor + 1
    lda s_temp
    jsr mul16x8
    lda product
    sta dividend
    lda product + 1
    sta dividend + 1
    lda product + 2
    sta dividend + 2
    jmp div24
.endproc

; A 16x16 sprite of tiles A, A+1 (top) and A+16, A+17 (bottom) at (X, Y).
.proc sprite16
    sta s_temp + 3
    jsr sprite_add
    txa
    clc
    adc #8
    tax
    lda s_temp + 3
    clc
    adc #1
    jsr sprite_add
    tya
    clc
    adc #8
    tay
    lda s_temp + 3
    clc
    adc #17
    jsr sprite_add
    txa
    sec
    sbc #8
    tax
    lda s_temp + 3
    clc
    adc #16
    jmp sprite_add
.endproc
