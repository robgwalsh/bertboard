; Combos and kills (match.ts, and GameSession's resolveCombos, killFlagged
; and updateBlocksAndWin).

.segment "ZEROPAGE"
fill_include: .res 1    ; count_group: nonzero to walk through dying cells
fill_count:   .res 1
fill_seed:    .res 1

.segment "CODE"

; The number of `s_kind` thingies connected to cell Y (countGroup). Dying
; cells join only if A is nonzero; the seed always counts. Returns the
; count in A. Changes X and Y.
.proc count_group
    sta fill_include
    jsr next_visit
    lda visit_gen
    sta visit_mark, y
    sty fill_stack
    ldx #1
    lda #0
    sta fill_count
@pop:
    dex
    ldy fill_stack, x
    inc fill_count
    sty fill_seed
    lda cell_row, y
    beq :+
    tya
    sec
    sbc #GRID
    jsr @visit
:   ldy fill_seed
    lda cell_row, y
    cmp #GRID - 1
    beq :+
    tya
    clc
    adc #GRID
    jsr @visit
:   ldy fill_seed
    lda cell_col, y
    beq :+
    dey
    tya
    jsr @visit
:   ldy fill_seed
    lda cell_col, y
    cmp #GRID - 1
    beq :+
    iny
    tya
    jsr @visit
:   cpx #0
    bne @pop
    lda fill_count
    rts

; Pushes neighbour A if it is unvisited, holds s_kind and may join.
@visit:
    tay
    lda visit_mark, y
    cmp visit_gen
    beq @skip
    lda board, y
    cmp s_kind
    bne @skip
    lda fill_include
    bne :+
    lda dying_ticks, y
    bne @skip
:   lda visit_gen
    sta visit_mark, y
    tya
    sta fill_stack, x
    inx
@skip:
    rts
.endproc

; Starts a new flood fill: a new visit_gen, clearing the marks when it wraps.
; Keeps Y.
.proc next_visit
    inc visit_gen
    bne @done
    lda #0
    ldx #CELLS - 1
@clear:
    sta visit_mark, x
    dex
    cpx #$FF
    bne @clear
    inc visit_gen
@done:
    rts
.endproc

; Starts a new set of flags: a new flag_gen, clearing them when it wraps.
.proc next_flags
    inc flag_gen
    bne @done
    lda #0
    ldx #CELLS - 1
@clear:
    sta flag_mark, x
    dex
    cpx #$FF
    bne @clear
    inc flag_gen
@done:
    rts
.endproc

; Clears the combo seeded at cell Y (collectCombo): every `s_kind` thingy
; connected to it, dying or not, starts popping, and it and its neighbours
; are flagged for killFlagged.
.proc collect_combo
    jsr next_visit
    lda visit_gen
    sta visit_mark, y
    sty fill_stack
    ldx #1
@pop:
    dex
    ldy fill_stack, x
    sty fill_seed
    lda #DESTROY_POP
    jsr start_dying
    jsr flag_cell
    lda cell_row, y
    beq :+
    tya
    sec
    sbc #GRID
    jsr @visit
:   ldy fill_seed
    lda cell_row, y
    cmp #GRID - 1
    beq :+
    tya
    clc
    adc #GRID
    jsr @visit
:   ldy fill_seed
    lda cell_col, y
    beq :+
    dey
    tya
    jsr @visit
:   ldy fill_seed
    lda cell_col, y
    cmp #GRID - 1
    beq :+
    iny
    tya
    jsr @visit
:   cpx #0
    bne @pop
    rts

; Flags neighbour A, and pushes it if it is an unvisited `s_kind`.
@visit:
    tay
    jsr flag_cell
    lda visit_mark, y
    cmp visit_gen
    beq @skip
    lda board, y
    cmp s_kind
    bne @skip
    lda visit_gen
    sta visit_mark, y
    tya
    sta fill_stack, x
    inx
@skip:
    rts
.endproc

; Flags cell Y for kill_flagged, listing it the first time. Keeps X and Y.
.proc flag_cell
    lda flag_mark, y
    cmp flag_gen
    beq @done
    lda flag_gen
    sta flag_mark, y
    stx s_temp + 3
    ldx flag_count
    tya
    sta flag_list, x
    inc flag_count
    ldx s_temp + 3
@done:
    rts
.endproc

; Clears every combo on the board (resolveCombos): groups of combo_min or
; more connected thingies, found row by row, each paying its size less two.
; Runs only when the board has changed since it last did; with nothing
; changed it would find what it found then, which it has already cleared.
;
; findCombos counts the group from every thingy in turn. The same counts
; come from labelling each group of thingies that are not dying once: a
; cell that is not dying counts its group; a dying one counts itself and
; the groups beside it of its kind (countGroup always counts its seed).
.proc resolve_combos
    lda combos_dirty
    bne :+
    rts
:   lda #1
    sta heavy_tick
    lda #0
    sta combos_dirty
    sta combo_count
    sta group_next
    jsr next_visit
    ldy #0
@scan:
    lda board, y
    beq @next_scan      ; the bomb
    cmp #T_THING1 + 6
    bcs @next_scan
    sta s_kind
    lda dying_ticks, y
    bne @dying
    jsr group_size_of
    jmp @sized
@dying:
    jsr dying_seed_count
@sized:
    cmp combo_min
    bcc @next_scan
    ldx combo_count
    tya
    sta combo_list, x
    inc combo_count
@next_scan:
    iny
    cpy #CELLS
    bne @scan

    ldx #0
@combo:
    cpx combo_count
    bcc :+
    rts
:   stx s_count
    ldy combo_list, x
    sty s_idx
    lda board, y
    sta s_kind
    lda #0
    jsr count_group
    cmp combo_min
    bcc @next_combo
    sta s_temp          ; the combo's size
    sec
    sbc #2              ; its money
    clc
    adc money
    sta money
    bcc :+
    inc money + 1
:   lda s_temp
    sec
    sbc #2
    clc
    adc stat_earned
    sta stat_earned
    bcc :+
    inc stat_earned + 1
:   inc stat_combos
    bne :+
    inc stat_combos + 1
:   lda s_temp
    clc
    adc stat_pieces
    sta stat_pieces
    bcc :+
    inc stat_pieces + 1
:   lda sim_events
    ora #EVENT_COMBO
    sta sim_events
    jsr next_flags
    lda #0
    sta flag_count
    ldy s_idx
    jsr collect_combo
    jsr kill_flagged
@next_combo:
    ldx s_count
    inx
    bne @combo
.endproc

; Enemies flagged by a combo die by their rule (killFlagged): a Crony to any
; combo, a Fatty or Fangie only if a thingy beside it is in a group of four
; or more (dying members counted); Crazies and Skullies shrug combos off.
; Whether one dies does not depend on another, so the flagged cells are
; taken in the order they were flagged.
.proc kill_flagged
    lda #0
    sta flag_index
@cell:
    ldx flag_index
    cpx flag_count
    bcc :+
    rts
:   ldy flag_list, x
    lda dying_ticks, y
    bne @next
    lda board, y
    cmp #T_CRONY
    beq @dies
    cmp #T_FATTY
    beq @big
    cmp #T_FANGIE
    bne @next
@big:
    lda combo_min       ; both need 4: a world whose combos need 4 kills them
    cmp #4
    bcs @dies
    sty s_temp + 1
    lda cell_row, y     ; up, down, left, right, as the package looks
    beq :+
    tya
    sec
    sbc #GRID
    jsr @big_group
    bcs @dies_restore
:   ldy s_temp + 1
    lda cell_row, y
    cmp #GRID - 1
    beq :+
    tya
    clc
    adc #GRID
    jsr @big_group
    bcs @dies_restore
:   ldy s_temp + 1
    lda cell_col, y
    beq :+
    dey
    tya
    jsr @big_group
    bcs @dies_restore
:   ldy s_temp + 1
    lda cell_col, y
    cmp #GRID - 1
    beq @restore
    iny
    tya
    jsr @big_group
    bcs @dies_restore
@restore:
    ldy s_temp + 1
    jmp @next
@dies_restore:
    ldy s_temp + 1
@dies:
    lda #DESTROY_POP
    jsr start_dying
    lda sim_events
    ora #EVENT_KILL
    sta sim_events
@next:
    inc flag_index
    jmp @cell

; Carry set if cell A holds a thingy in a group of 4 or more, dying cells
; included.
@big_group:
    tay
    lda board, y
    beq @small          ; the bomb
    cmp #T_THING1 + 6
    bcs @small
    sta s_kind
    lda #1
    jsr count_group
    cmp #4
    rts
@small:
    clc
    rts
.endproc

; The blocks of an enemy kind with none left on the board pop, and the level
; is won when no enemy is left (updateBlocksAndWin; dying enemies still
; count). Runs only when the board has changed since it last did.
.proc update_blocks
    lda blocks_dirty
    bne :+
    rts
:   lda #0
    sta blocks_dirty
    ldx #4
@clear:
    sta enemy_count, x
    dex
    bpl @clear
    sta block_kinds
    ; One pass counts each kind's enemies and notes which kinds' blocks are
    ; on the board.
    ldy #CELLS
@count:
    lda board - 1, y
    cmp #T_SKULLY_BLOCK + 1
    bcs @counted        ; empty
    cmp #T_CRONY
    bcc @counted        ; a thingy or the bomb
    sbc #T_CRONY
    cmp #5
    bcc @enemy
    sbc #T_CRONY_BLOCK - T_CRONY
    cmp #5
    bcs @counted
    tax
    lda block_bit, x
    ora block_kinds
    sta block_kinds
    jmp @counted
@enemy:
    tax
    inc enemy_count, x
@counted:
    dey
    bne @count

    ldx #0
    stx s_count         ; enemies on the board
@kind:
    lda enemy_count, x
    beq @extinct
    clc
    adc s_count
    sta s_count
    jmp @next_kind
@extinct:
    lda block_bit, x
    and block_kinds
    beq @next_kind      ; no blocks of the kind to pop
    txa
    clc
    adc #T_CRONY_BLOCK
    sta s_kind
    ldy #CELLS - 1
@block:
    lda board, y
    cmp s_kind
    bne :+
    lda dying_ticks, y
    bne :+
    lda #DESTROY_POP
    jsr start_dying
:   dey
    cpy #$FF
    bne @block
@next_kind:
    inx
    cpx #5
    bne @kind
    lda s_count
    bne @done
    lda #STATUS_WON
    sta status
@done:
    rts
.endproc

; Pushes neighbour `table` of cell Y (fill_seed) if it holds `s_kind`, is not
; dying and is unvisited. Leaves Y as fill_seed.
.macro label_neighbour table
    lda table, y
    cmp #CELLS
    bcs :+              ; off the board
    tay
    lda board, y
    cmp s_kind
    bne :+
    lda visit_mark, y
    cmp visit_gen
    beq :+
    lda dying_ticks, y
    bne :+
    lda visit_gen
    sta visit_mark, y
    tya
    sta fill_stack, x
    inx
:   ldy fill_seed
.endmacro

; Labels the group of `s_kind` thingies, none dying, connected to cell Y
; (itself not dying) as group group_next: group_of for each, and visit_mark
; set. Returns its size in A.
.proc label_group
    lda visit_gen
    sta visit_mark, y
    sty fill_stack
    ldx #1
    lda #0
    sta fill_count
@pop:
    dex
    ldy fill_stack, x
    sty fill_seed
    inc fill_count
    lda group_next
    sta group_of, y
    label_neighbour cell_up
    label_neighbour cell_down
    label_neighbour cell_left
    label_neighbour cell_right
    cpx #0
    beq :+
    jmp @pop
:   lda fill_count
    rts
.endproc

.segment "RODATA"
; Each cell's neighbours, or $FF off the board.
cell_up:
.repeat CELLS, i
    .byte (i >= GRID) * (i - GRID) + (i < GRID) * $FF
.endrepeat
cell_down:
.repeat CELLS, i
    .byte (i < CELLS - GRID) * (i + GRID) + (i >= CELLS - GRID) * $FF
.endrepeat
cell_left:
.repeat CELLS, i
    .byte ((i .mod GRID) > 0) * (i - 1) + ((i .mod GRID) = 0) * $FF
.endrepeat
cell_right:
.repeat CELLS, i
    .byte ((i .mod GRID) < GRID - 1) * (i + 1) + ((i .mod GRID) = GRID - 1) * $FF
.endrepeat

.segment "CODE"

; The size of the group of cell Y (of kind s_kind, not dying), labelling the
; group the first time. Keeps Y.
.proc group_size_of
    lda visit_mark, y
    cmp visit_gen
    beq @labelled
    sty s_idx
    jsr label_group
    ldx group_next
    sta group_size, x
    inc group_next
    ldy s_idx
    rts
@labelled:
    ldx group_of, y
    lda group_size, x
    rts
.endproc

; The count from dying cell Y of kind s_kind: itself and each different
; group of its kind beside it. Keeps Y.
.proc dying_seed_count
    sty seed_cell
    lda #1
    sta seed_count
    lda #$FF            ; the groups counted: none yet
    sta s_temp
    sta s_temp + 1
    sta s_temp + 2
    lda cell_row, y
    beq :+
    tya
    sec
    sbc #GRID
    jsr @beside
:   ldy seed_cell
    lda cell_row, y
    cmp #GRID - 1
    beq :+
    tya
    clc
    adc #GRID
    jsr @beside
:   ldy seed_cell
    lda cell_col, y
    beq :+
    dey
    tya
    jsr @beside
:   ldy seed_cell
    lda cell_col, y
    cmp #GRID - 1
    beq :+
    iny
    tya
    jsr @beside
:   ldy seed_cell
    lda seed_count
    rts

; Adds the group of cell A, if it is s_kind, not dying and not counted.
@beside:
    tay
    lda board, y
    cmp s_kind
    bne @no
    lda dying_ticks, y
    bne @no
    jsr group_size_of   ; (labels it if the scan has not reached it)
    lda group_of, y
    cmp s_temp
    beq @no
    cmp s_temp + 1
    beq @no
    cmp s_temp + 2
    beq @no
    ; Remember it (the fourth neighbour needs no remembering).
    ldx s_temp + 1
    stx s_temp + 2
    ldx s_temp
    stx s_temp + 1
    sta s_temp
    tax
    lda group_size, x
    clc
    adc seed_count
    sta seed_count
@no:
    rts
.endproc

.segment "RODATA"
block_bit: .byte 1, 2, 4, 8, 16

.segment "ZEROPAGE"
block_kinds: .res 1     ; update_blocks: a bit per kind with blocks on the board
group_next:  .res 1     ; resolve_combos: the next group's number
flag_count:  .res 1     ; cells in flag_list
flag_index:  .res 1     ; kill_flagged's place in it
seed_cell:   .res 1     ; dying_seed_count's cell and count
seed_count:  .res 1

.segment "PLAY"
group_of:    .res CELLS ; resolve_combos: each labelled cell's group
group_size:  .res CELLS ; and each group's size
flag_list:   .res CELLS ; the cells a combo flagged, for kill_flagged

.segment "CODE"
