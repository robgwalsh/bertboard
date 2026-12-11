; The play screen: the board's cells as the sim leaves them, the HUD
; column and the status line, and the sprites (bars, cursor, Rosco).
;
; Nametable 0: row 1 is the status line; the board's 13x13 cells of 2x2
; tiles fill columns 0-25 and rows 2-27, each cell on its own 16x16
; attribute area, so it has its own palette. Mary's bar is a row of 16x16
; slots under the board (rows 28-29), Poindexter's a column beside it
; (columns 26-27): each lane's loaded item is drawn in its slot, where the
; shot leaves from, inside a ring of sprites. The HUD column, 28-31, holds
; a row per lane in use (its next item), a row per kind of enemy the level
; has (and how many are left), then Rosco's track from his stump down to
; the piggy bank.

BOARD_ROW   = 2         ; the board's first tile row
SLOT_ROW    = 28        ; Mary's slots' tile row
SLOT_COLUMN = 26        ; Poindexter's slots' tile column
HUD_COLUMN  = 28        ; tile column of the enemy icons; the next items at 30
BANK_ROW    = 26        ; the piggy bank's tile row
STATUS_ROW  = 1

; Tiles of the shared bank's 16x16 pieces: pops, blasts, stump, bank.
BIG_POP     = 0
BIG_BLAST   = 3
BIG_STUMP   = 6
BIG_BANK    = 7
; Board piece numbers that are not tile ids.
PIECE_EMPTY = 0
PIECE_BOMB  = 28
KEEP_PALETTE = $FF      ; cell_palette: leave the cell's attribute as it is

; Sprite tiles (art/sprites.png).
SPR_CURSOR      = $01   ; four corners, $01-$04
SPR_SLOT_MARY   = $05   ; a slot ring's top left corner, flipped for the rest
SPR_SLOT_POIN   = $06
SPR_MARK_MARY   = $0D
SPR_MARK_POIN   = $0E
SPR_POINTER     = $0F
SPR_ROSCO       = $20   ; 16x16 frames: down, down, up, up
SPR_STAR        = $40
SPR_CHECK       = $41
SPR_BUBBLE      = $42

.segment "ZEROPAGE"
cell_tiles:    .res 4   ; cell_picture's result
cell_palette:  .res 1
oam_used:      .res 1   ; bytes of oam_page filled this frame
dirty_head:    .res 1
dirty_tail:    .res 1

.segment "OAM"
oam_page:      .res 256

.segment "PLAY"
dirty_ring:    .res 256 ; cells waiting to be drawn, oldest at dirty_head
; The HUD column's layout for the level.
hud_lanes:     .res 1   ; lanes shown
hud_lane:      .res LANES ; the global lane of each HUD row
hud_kinds:     .res 1   ; enemy kinds shown
hud_kind:      .res 5   ; the kind (0-4) of each
hud_kind_row:  .res 1   ; tile row of the first
hud_stump_row: .res 1
; What the HUD shows now, to redraw only what changes.
slot_shown:    .res 2 * GRID ; each slot's item: Mary's, then Poindexter's
slot_low:      .res 2   ; each bar's slots that may be out of date: from
slot_high:     .res 2   ; slot_low to below slot_high
slot_bar:      .res 1   ; slots_update's bar (0 Mary, 1 Poindexter)
slot_at:       .res 1   ; its slot along the bar
slot_item:     .res 1   ; the item the slot should show
shown_next:    .res LANES
shown_count:   .res 5
shown_money:   .res 2
shown_seconds: .res 2
shown_countdown: .res 2

.segment "CODE"

; ---------------------------------------------------------------------------
; Cells

; Queues cell Y for drawing, once. Keeps A, X and Y.
.proc cell_mark
    pha
    lda cell_dirty, y
    bne @done
    lda #1
    sta cell_dirty, y
    stx s_temp + 3
    ldx dirty_tail
    tya
    sta dirty_ring, x
    inc dirty_tail
    ldx s_temp + 3
@done:
    pla
    rts
.endproc

; cell_tiles and cell_palette for piece A (a board piece number).
.proc piece_tiles
    tax
    lda piece_palette, x
    sta cell_palette
    txa
    and #%11111000
    asl a
    asl a               ; (piece / 8) * 32
    sta cell_tiles
    txa
    and #%00000111
    asl a
    ora cell_tiles
    sta cell_tiles      ; top left
    clc
    adc #1
    sta cell_tiles + 1
    adc #15
    sta cell_tiles + 2
    adc #1
    sta cell_tiles + 3
    rts
.endproc

; cell_tiles for the shared bank's 16x16 piece A (BIG_*). Keeps cell_palette.
.proc big_tiles
    asl a
    ora #$E0
    sta cell_tiles
    ora #1
    sta cell_tiles + 1
    and #%11101110
    ora #$10
    sta cell_tiles + 2
    ora #1
    sta cell_tiles + 3
    rts
.endproc

; The board piece of tile id A: 0 for empty, 28 for the bomb.
.proc piece_of
    cmp #T_EMPTY
    bne :+
    lda #PIECE_EMPTY
    rts
:   cmp #T_BOMB
    bne :+
    lda #PIECE_BOMB
:   rts
.endproc

; What cell Y shows (cell_tiles, cell_palette): a shot passing through, a
; frame of its destroy animation, or its tile. Keeps Y.
.proc cell_picture
    ldx #0
@shot:
    cpx shot_slots
    bcs @no_shot
    lda shot_live, x
    beq @next_shot
    lda shot_row, x
    cmp cell_row, y
    bne @next_shot
    lda shot_col, x
    cmp cell_col, y
    bne @next_shot
    lda shot_ammo, x
    jmp @piece
@next_shot:
    inx
    bne @shot
@no_shot:
    lda dying_ticks, y
    beq @tile
    tax
    lda dying_code, y
    cmp #DESTROY_POP
    bne @blast
    lda pop_frame, x
    beq @tile           ; the piece itself, for the first frame
    pha
    lda board, y
    jsr piece_of
    tax
    lda piece_palette, x
    sta cell_palette
    pla
    sec
    sbc #1
    clc
    adc #BIG_POP
    jmp big_tiles
@blast:
    lda blast_frame, x
    clc
    adc #BIG_BLAST
    pha
    lda #0              ; fire colours
    sta cell_palette
    pla
    jmp big_tiles
@tile:
    lda board, y
@piece:
    jsr piece_of
    pha
    jsr piece_tiles
    pla
    bne :+
    lda #KEEP_PALETTE   ; an empty cell's palette does not show
    sta cell_palette
:   rts
.endproc

.segment "RODATA"
; Per ticks left of a destroy animation: the frame of a pop (0 shows the
; piece, then three bursts, 10 ticks each) and of a blast (13 ticks each).
pop_frame:
.repeat DESTROY_TICKS + 1, i
    .byte (DESTROY_TICKS - i) / 10
.endrepeat
blast_frame:
.repeat DESTROY_TICKS + 1, i
    .byte (DESTROY_TICKS - i) / 13
.endrepeat
; Each cell's top-left tile in nametable 0.
cell_address_lo:
.repeat CELLS, i
    .byte <(NAMETABLE_0 + (BOARD_ROW + 2 * (i / GRID)) * 32 + 2 * (i .mod GRID))
.endrepeat
cell_address_hi:
.repeat CELLS, i
    .byte >(NAMETABLE_0 + (BOARD_ROW + 2 * (i / GRID)) * 32 + 2 * (i .mod GRID))
.endrepeat

.segment "CODE"

; Queues the cells waiting to be drawn, oldest first, while the frame has
; room for a cell and its attribute.
.proc draw_cells
@cell:
    ldx dirty_head
    cpx dirty_tail
    beq @done
    lda vram_budget
    cmp #COST_CELL + COST_ATTR
    bcc @done
    lda cell_count
    cmp #CELL_MAX
    bcs @done
    lda attr_count
    cmp #ATTR_MAX
    bcs @done
    ldy dirty_ring, x
    sty s_idx
    jsr cell_picture
    ldy s_idx
    jsr cell_attribute
    ldy s_idx
    ldx cell_address_hi, y
    lda cell_address_lo, y
    tay
    jsr vram_cell
    ldy s_idx
    lda #0
    sta cell_dirty, y
    inc dirty_head
    jmp @cell
@done:
    rts
.endproc

; Sets cell Y's attribute to cell_palette, unless it is KEEP_PALETTE.
.proc cell_attribute
    lda cell_palette
    cmp #KEEP_PALETTE
    beq @done
    lda cell_col, y
    asl a
    tax
    lda cell_row, y
    asl a
    clc
    adc #BOARD_ROW
    tay
    lda cell_palette
    jmp attr_set
@done:
    rts
.endproc

; Writes cell_tiles at PPU address (X high, Y low) and the row below.
; Rendering must be off.
.proc ppu_cell
    stx s_temp
    sty s_temp + 1
    jsr ppu_address
    lda cell_tiles
    sta PPUDATA
    lda cell_tiles + 1
    sta PPUDATA
    lda s_temp + 1
    clc
    adc #32
    tay
    lda s_temp
    adc #0
    tax
    jsr ppu_address
    lda cell_tiles + 2
    sta PPUDATA
    lda cell_tiles + 3
    sta PPUDATA
    rts
.endproc

; Draws every cell. Rendering must be off.
.proc board_draw_all
    ldy #CELLS - 1
@cell:
    sty s_idx
    lda #0
    sta cell_dirty, y
    jsr cell_picture
    ldy s_idx
    jsr cell_attribute
    ldy s_idx
    ldx cell_address_hi, y
    lda cell_address_lo, y
    tay
    jsr ppu_cell
    ldy s_idx
    dey
    cpy #$FF
    bne @cell
    lda #0
    sta dirty_head
    sta dirty_tail
    rts
.endproc

; ---------------------------------------------------------------------------
; The HUD

; Lays the HUD column out for the level: a row per lane in use, Mary's
; first, then a row per kind of enemy on the board, then Rosco's track.
.proc hud_layout
    ldx #0
    ldy #0
@lane:
    jsr lane_in_use
    bcs :+
    txa
    sta hud_lane, y
    iny
:   inx
    cpx #LANES
    bne @lane
    sty hud_lanes
    tya
    asl a
    clc
    adc #BOARD_ROW
    sta hud_kind_row
    ; Enemy kinds on the board at the start (update_blocks has counted).
    ldx #0
    ldy #0
@kind:
    lda enemy_count, x
    beq :+
    txa
    sta hud_kind, y
    iny
:   inx
    cpx #5
    bne @kind
    sty hud_kinds
    tya
    asl a
    adc hud_kind_row
    cmp #BANK_ROW - 2
    bcc :+
    lda #BANK_ROW - 2
:   sta hud_stump_row
    ; Nothing shown yet: everything is drawn at the next update.
    lda #$FE
    ldx #2 * GRID - 1
@forget_slots:
    sta slot_shown, x
    dex
    bpl @forget_slots
    ldx #LANES - 1
@forget:
    sta shown_next, x
    dex
    bpl @forget
    ldx #4
@forget_counts:
    sta shown_count, x
    dex
    bpl @forget_counts
    sta shown_money
    sta shown_money + 1
    sta shown_seconds
    sta shown_seconds + 1
    sta shown_countdown
    sta shown_countdown + 1
    ; Every slot of each bar.
    lda #0
    sta slot_low
    sta slot_low + 1
    lda #GRID
    sta slot_high
    sta slot_high + 1
    rts
.endproc

; Draws what never changes in a level: the status line's words, the enemy
; icons, the stump, the track and the bank. Rendering must be off.
.proc hud_draw_static
    point_at status_words
    jsr ppu_string
    point_at status_money
    jsr ppu_string
    point_at status_time
    jsr ppu_string
    point_at status_ttb
    jsr ppu_string
    ; The level's number: world - level.
    ldx #>(NAMETABLE_0 + STATUS_ROW * 32)
    ldy #<(NAMETABLE_0 + STATUS_ROW * 32)
    jsr ppu_address
    jsr ppu_level_name
    ; The time to beat.
    lda time_to_beat
    sta number
    lda time_to_beat + 1
    sta number + 1
    jsr format_word
    ldx #>(NAMETABLE_0 + STATUS_ROW * 32 + 26)
    ldy #<(NAMETABLE_0 + STATUS_ROW * 32 + 26)
    jsr ppu_address
    lda #3
    jsr ppu_number
    ; Text palettes: the status line and the HUD's numbers use P2 (white).
    ldx #0
@status_palette:
    stx s_temp + 2
    ldy #0
    lda #2
    jsr attr_set
    ldx s_temp + 2
    inx
    inx
    cpx #32
    bne @status_palette
    ; Enemy icons, with their counts' palette beside them.
    ldx #0
@icon:
    cpx hud_kinds
    bcs @icons_done
    stx s_count
    lda hud_kind, x
    clc
    adc #T_CRONY
    jsr piece_tiles
    lda s_count
    asl a
    adc hud_kind_row
    sta s_temp + 2      ; the row
    jsr hud_cell_at
    jsr ppu_cell
    ldx #HUD_COLUMN
    ldy s_temp + 2
    lda cell_palette
    jsr attr_set
    ldx #HUD_COLUMN + 2
    ldy s_temp + 2
    lda #2
    jsr attr_set
    ldx s_count
    inx
    bne @icon
@icons_done:
    ; The stump, the countdown's palette, the track and the bank.
    lda #0
    sta cell_palette
    lda #BIG_STUMP
    jsr big_tiles
    lda hud_stump_row
    sta s_temp + 2
    jsr hud_next_at
    jsr ppu_cell
    ldx #HUD_COLUMN + 2
    ldy hud_stump_row
    lda #0
    jsr attr_set
    ldx #HUD_COLUMN
    ldy hud_stump_row
    lda #2
    jsr attr_set
    lda #BIG_BANK
    jsr big_tiles
    lda #BANK_ROW
    sta s_temp + 2
    jsr hud_next_at
    jsr ppu_cell
    ldx #HUD_COLUMN + 2
    ldy #BANK_ROW
    lda #2
    jsr attr_set
    ; The track: a dot on every other row between them.
    lda hud_stump_row
    clc
    adc #3
@track:
    cmp #BANK_ROW
    bcs @done
    sta s_temp + 2
    jsr row_address
    lda s_temp + 1
    clc
    adc #HUD_COLUMN + 2
    tay
    ldx s_temp
    jsr ppu_address
    lda #TILE_DOT
    sta PPUDATA
    lda s_temp + 2
    clc
    adc #2
    bne @track
@done:
    rts
.endproc

; s_temp (high), s_temp + 1 (low) = nametable 0's address of row s_temp + 2.
.proc row_address
    lda s_temp + 2
    lsr a
    lsr a
    lsr a
    ora #>NAMETABLE_0
    sta s_temp
    lda s_temp + 2
    asl a
    asl a
    asl a
    asl a
    asl a
    sta s_temp + 1
    rts
.endproc

; X (high), Y (low) = the address of the HUD's icon column at row s_temp + 2.
.proc hud_cell_at
    jsr row_address
    lda s_temp + 1
    clc
    adc #HUD_COLUMN
    tay
    ldx s_temp
    rts
.endproc

; X (high), Y (low) = the address of the HUD's next column at row s_temp + 2.
.proc hud_next_at
    jsr row_address
    lda s_temp + 1
    clc
    adc #HUD_COLUMN + 2
    tay
    ldx s_temp
    rts
.endproc

; Writes "world-level" at the PPU address set. Rendering must be off.
.proc ppu_level_name
    lda level_world
    clc
    adc #1
    sta number
    lda #0
    sta number + 1
    jsr format_word
    lda number_length
    jsr ppu_number
    lda #TILE_MINUS
    sta PPUDATA
    lda level_in_world
    clc
    adc #1
    sta number
    lda #0
    sta number + 1
    jsr format_word
    lda number_length
    jmp ppu_number
.endproc

.segment "RODATA"
status_words: text_at STATUS_ROW, 11, "TIME"
status_money: text_at STATUS_ROW, 5, "$"
status_time:  text_at STATUS_ROW, 21, "TTB"
status_ttb:   text_at STATUS_ROW, 29, "s"

.segment "CODE"

; Redraws what has changed in the slots, the HUD and the status line, as
; the frame's room allows: the loaded and next items, enemy counts, money,
; time, countdown.
.proc hud_update
    jsr slots_update
    bcs @counts         ; no room: try again next frame
    lda store_open
    bne @counts         ; the store has the column
    ldx #0
@lane:
    cpx hud_lanes
    bcs @counts
    stx s_count
    lda hud_lane, x
    tax
    jsr queue_second
    ldx s_count
    cmp shown_next, x
    beq :+
    pha
    txa
    asl a
    adc #BOARD_ROW
    sta s_temp + 2
    jsr hud_next_at
    pla
    jsr hud_piece
    bcs @counts         ; no room: try again next frame
    ldx s_count
    sta shown_next, x
:   inx
    bne @lane
@counts:
    ldx #0
@kind:
    cpx hud_kinds
    bcs @money
    stx s_count
    ldy hud_kind, x
    lda enemy_count, y
    cmp shown_count, x
    beq @next_kind
    sta number
    lda #0
    sta number + 1
    jsr format_word
    lda s_count
    asl a
    adc hud_kind_row
    sta s_temp + 2
    jsr hud_next_at
    lda #2
    jsr vram_number
    bcs @money
    ldx s_count
    ldy hud_kind, x
    lda enemy_count, y
    sta shown_count, x
@next_kind:
    ldx s_count
    inx
    bne @kind
@money:
    lda money
    cmp shown_money
    bne :+
    lda money + 1
    cmp shown_money + 1
    beq @seconds
:   lda money
    sta number
    lda money + 1
    sta number + 1
    jsr format_signed
    ldx #>(NAMETABLE_0 + STATUS_ROW * 32 + 6)
    ldy #<(NAMETABLE_0 + STATUS_ROW * 32 + 6)
    lda #4
    jsr vram_number
    bcs @seconds
    lda money
    sta shown_money
    lda money + 1
    sta shown_money + 1
@seconds:
    lda seconds
    cmp shown_seconds
    bne :+
    lda seconds + 1
    cmp shown_seconds + 1
    beq @countdown
:   lda seconds
    sta number
    lda seconds + 1
    sta number + 1
    jsr format_word
    ldx #>(NAMETABLE_0 + STATUS_ROW * 32 + 16)
    ldy #<(NAMETABLE_0 + STATUS_ROW * 32 + 16)
    lda #4
    jsr vram_number
    bcs @countdown
    lda seconds
    sta shown_seconds
    lda seconds + 1
    sta shown_seconds + 1
@countdown:
    lda rosco_countdown
    cmp shown_countdown
    bne :+
    lda rosco_countdown + 1
    cmp shown_countdown + 1
    beq @done
:   lda rosco_countdown
    sta number
    lda rosco_countdown + 1
    sta number + 1
    jsr format_word
    lda hud_stump_row
    sta s_temp + 2
    jsr row_address
    lda s_temp + 1
    clc
    adc #HUD_COLUMN
    tay
    ldx s_temp
    lda #2
    jsr vram_number
    bcs @done
    lda rosco_countdown
    sta shown_countdown
    lda rosco_countdown + 1
    sta shown_countdown + 1
@done:
    rts
.endproc

; Draws the bars' slots that are out of date, as the frame's room allows:
; a lane's loaded item in its slot, nothing in the slots a bar has left.
; Carry set if the frame had no room (the rest waits for the next).
.proc slots_update
    ldx #0
@bar:
    stx slot_bar
    ; The slots to look at: those that may be out of date and the bar's.
    lda bar_lane, x
    cmp slot_low, x
    bcs :+
    sta slot_low, x
:   clc
    adc bar_size, x
    cmp slot_high, x
    bcc :+
    sta slot_high, x
:   lda slot_low, x
    sta slot_at
@slot:
    ldx slot_bar
    lda slot_at
    cmp slot_high, x
    bcs @bar_done
    sec
    sbc bar_lane, x     ; the lane on the bar
    bcc @empty
    cmp bar_size, x
    bcs @empty
    adc bar_first_lane, x
    tax
    jsr queue_front
    jmp @item
@empty:
    lda #T_EMPTY
@item:
    sta slot_item
    lda slot_at
    ldx slot_bar
    beq :+
    clc
    adc #GRID
:   tay
    lda slot_item
    cmp slot_shown, y
    beq @next
    txa
    bne @poindexter
    lda slot_at
    asl a
    adc #<(NAMETABLE_0 + SLOT_ROW * 32)
    tay
    ldx #>(NAMETABLE_0 + SLOT_ROW * 32)
    jmp @draw
@poindexter:
    lda slot_at
    asl a
    adc #BOARD_ROW
    sta s_temp + 2
    jsr row_address
    lda s_temp + 1
    clc
    adc #SLOT_COLUMN
    tay
    ldx s_temp
@draw:
    lda slot_item
    jsr hud_piece
    bcs @done           ; no room
    lda slot_at
    ldx slot_bar
    beq :+
    adc #GRID           ; (carry clear from hud_piece)
:   tay
    lda slot_item
    sta slot_shown, y
@next:
    inc slot_at
    jmp @slot
@bar_done:
    ; All drawn: only the bar's own slots can change now.
    lda bar_lane, x
    sta slot_low, x
    clc
    adc bar_size, x
    sta slot_high, x
    inx
    cpx #2
    beq :+
    jmp @bar
:   clc
@done:
    rts
.endproc

.segment "RODATA"
bar_first_lane: .byte 0, 3

.segment "CODE"

; Lane X's second item in A ($FF if none). Keeps X.
.proc queue_second
    lda queue_length, x
    cmp #2
    bcc @none
    jsr queue_base
    ldy s_temp + 2
    lda queue + 1, y
    rts
@none:
    lda #T_EMPTY
    rts
.endproc

; Queues tile id A's piece as a HUD cell at PPU address (X high, Y low),
; with its palette. Returns carry set if the frame had no room; else carry
; clear and A as it was.
.proc hud_piece
    sta s_temp + 3
    stx s_temp
    sty s_temp + 1
    lda vram_budget
    cmp #COST_CELL + COST_ATTR
    bcc @full
    lda attr_count
    cmp #ATTR_MAX
    bcs @full
    lda s_temp + 3
    jsr piece_of
    jsr piece_tiles
    ldx s_temp
    ldy s_temp + 1
    jsr vram_cell
    bcs @full
    lda cell_palette
    cmp #KEEP_PALETTE
    beq @done
    ; The cell's tile column and row from its address.
    lda s_temp + 1
    and #%00011111
    tax
    lda s_temp + 1
    lsr a
    lsr a
    lsr a
    lsr a
    lsr a
    sta s_temp + 2
    lda s_temp
    and #%00000011
    asl a
    asl a
    asl a
    ora s_temp + 2
    tay
    lda cell_palette
    jsr attr_set
@done:
    lda s_temp + 3
    clc
    rts
@full:
    sec
    rts
.endproc
