; Getting things onto the screen: what the NMI writes during vertical blank
; (board cells, attribute bytes and runs of text, each queued by the frame
; loop), palettes and fades, and drawing with rendering off.
;
; Vertical blank is about 2270 CPU cycles. Sprite DMA takes 520 of them and
; a palette upload 290, so the queues get VRAM_BUDGET units of 8 cycles a
; frame; each queue's cost per entry is counted as it is filled. What does
; not fit waits for the next frame (the caller keeps it dirty).
;
; References:
;   https://www.nesdev.org/wiki/The_frame_and_NMIs
;   https://www.nesdev.org/wiki/PPU_palettes
;   https://www.nesdev.org/wiki/PPU_attribute_tables

VRAM_BUDGET = 160       ; units of 8 cycles
COST_CELL   = 13        ; 4 tiles in two rows: 101 cycles
COST_ATTR   = 5         ; one attribute byte: 33 cycles
COST_TEXT   = 6         ; a run's address and length, plus 2 per tile

CELL_MAX = 16           ; cells the NMI can write in one frame, and more
ATTR_MAX = 16
TEXT_MAX = 96           ; bytes of text runs

.segment "ZEROPAGE"
vram_budget:  .res 1    ; units left this frame
cell_count:   .res 1
attr_count:   .res 1
text_length:  .res 1    ; bytes queued in text_queue
palette_dirty: .res 1   ; nonzero when palette_out needs uploading
backdrop:     .res 1    ; nonzero: the backdrop colour, instead of the palette's
backdrop_seen: .res 1   ; the backdrop and levels palette_commit last applied...
palette_new:  .res 1    ; ...and nonzero when the colours have changed since

.segment "BSS"
; Cells: two PPU addresses (top row, bottom row) and four tiles.
cell_hi:      .res CELL_MAX
cell_lo:      .res CELL_MAX
cell_hi2:     .res CELL_MAX
cell_lo2:     .res CELL_MAX
cell_t0:      .res CELL_MAX
cell_t1:      .res CELL_MAX
cell_t2:      .res CELL_MAX
cell_t3:      .res CELL_MAX
; Attribute bytes of nametable 0 to write from attr_shadow.
attr_index:   .res ATTR_MAX
attr_queued:  .res 64   ; nonzero while a byte is in attr_index
attr_shadow:  .res 64   ; nametable 0's attributes, as the PPU has (or will have) them
; Runs of text: address high, address low, length, tiles; 0 ends it.
text_queue:   .res TEXT_MAX + 1
palette:      .res 32   ; the colours each screen asks for
fade_levels:  .res 8    ; per palette: 0 as asked, 4 black
fade_seen:    .res 8
palette_out:  .res 32   ; palette after fading, as the NMI uploads it

.segment "CODE"

; ---------------------------------------------------------------------------
; The queues

; Starts a new frame's queues: everything queued last frame has been written.
.proc vram_reset
    lda #VRAM_BUDGET
    sta vram_budget
    lda #0
    sta cell_count
    sta attr_count
    sta text_length
    sta text_queue
    rts
.endproc

; Takes A units from the frame's budget. Carry set (and nothing taken) if
; they do not fit. Changes only A.
.proc vram_spend
    eor #$FF            ; the budget less A: budget + (255 - A) + 1
    sec
    adc vram_budget
    bcc @full
    sta vram_budget
    clc
    rts
@full:
    sec
    rts
.endproc

; Queues a cell: four tiles in cell_tiles at PPU address (X high, Y low) and
; the row below. Carry set if the frame has no room for it.
.proc vram_cell
    lda cell_count
    cmp #CELL_MAX
    bcs @full
    lda #COST_CELL
    jsr vram_spend
    bcs @full
    stx temp
    ldx cell_count
    lda temp
    sta cell_hi, x
    tya
    sta cell_lo, x
    clc
    adc #32
    sta cell_lo2, x
    lda temp
    adc #0
    sta cell_hi2, x
    lda cell_tiles
    sta cell_t0, x
    lda cell_tiles + 1
    sta cell_t1, x
    lda cell_tiles + 2
    sta cell_t2, x
    lda cell_tiles + 3
    sta cell_t3, x
    inc cell_count
    clc
@full:
    rts
.endproc

; Sets the 2-bit palette of the 16x16 area of nametable 0 at tile column X,
; tile row Y (both even) to A, in attr_shadow, queueing the byte if it
; changed (with rendering off, ppu_attributes writes the shadow instead).
; Carry set if the frame had no room (the shadow is not changed).
.proc attr_set
    sta temp + 1        ; the palette
    ; The byte: (row / 4) * 8 + column / 4. Its quadrant: bit 1 of the
    ; column picks left or right, bit 1 of the row top or bottom.
    tya
    and #%00011100
    asl a
    sta temp + 2
    txa
    lsr a
    lsr a
    ora temp + 2
    sta temp + 2        ; the byte's index
    tya
    and #%00000010
    asl a               ; 0 or 4: the bottom half's shift
    sta temp + 3
    txa
    and #%00000010      ; 0 or 2: the right half's shift
    ora temp + 3
    tax                 ; 0, 2, 4 or 6: the quadrant's shift
    lda quadrant_mask, x
    sta temp + 3
    lda temp + 1
@shift:
    cpx #0
    beq @shifted
    asl a
    dex
    bne @shift
@shifted:
    sta temp + 1        ; the palette in place
    ldx temp + 2
    lda attr_shadow, x
    and temp + 3
    ora temp + 1
    cmp attr_shadow, x
    beq @same
    sta temp + 4
    lda ppu_owned
    bne @store          ; rendering is off: ppu_attributes writes the shadow
    lda attr_queued, x
    bne @store          ; already queued: the NMI writes the newest value
    lda attr_count
    cmp #ATTR_MAX
    bcs @full
    lda #COST_ATTR
    jsr vram_spend
    bcs @full
    ldy attr_count
    txa
    sta attr_index, y
    inc attr_count
    lda #1
    sta attr_queued, x
@store:
    lda temp + 4
    sta attr_shadow, x
@same:
    clc
@full:
    rts
.endproc

.segment "RODATA"
; Masks that clear one quadrant's two bits, by its shift (0, 2, 4, 6).
quadrant_mask: .byte %11111100, 0, %11110011, 0, %11001111, 0, %00111111

.segment "CODE"

; Starts a text run of A tiles at PPU address (X high, Y low). Returns carry
; clear and the run's first tile offset in X, or carry set if the frame has
; no room for it.
.proc vram_begin
    sta temp
    clc
    adc #3
    adc text_length
    cmp #TEXT_MAX + 1
    bcs @full
    sta temp + 1        ; where the run will end
    lda temp
    asl a
    adc #COST_TEXT
    sta temp + 2
    stx temp + 3
    lda temp + 2
    jsr vram_spend
    bcs @full
    ldx text_length
    lda temp + 3
    sta text_queue, x
    tya
    sta text_queue + 1, x
    lda temp
    sta text_queue + 2, x
    inx
    inx
    inx
    lda temp + 1
    sta text_length
    tay
    lda #0
    sta text_queue, y   ; keep the queue terminated
    clc
@full:
    rts
.endproc

; Queues the positioned string at (pointer): its PPU address (high byte
; first), its tiles, and TEXT_END. Carry set if the frame had no room.
.proc vram_string
    ldy #2
@measure:
    lda (pointer), y
    cmp #TEXT_END
    beq @measured
    iny
    bne @measure
@measured:
    dey
    dey
    tya                 ; the string's length
    pha
    ldy #0
    lda (pointer), y
    tax
    iny
    lda (pointer), y
    tay
    pla
    jsr vram_begin
    bcs @done
    ldy #2
@copy:
    lda (pointer), y
    cmp #TEXT_END
    beq @copied
    sta text_queue, x
    inx
    iny
    bne @copy
@copied:
    clc
@done:
    rts
.endproc

; Writes the queues to the PPU: text, cells, attributes. Runs in the NMI,
; after sprite DMA.
.proc vram_flush
    ; Text first: the HUD blanks a row with text and draws items over it as
    ; cells, in one frame.
    ldx #0
@run:
    lda text_queue, x
    beq @cells
    sta PPUADDR
    lda text_queue + 1, x
    sta PPUADDR
    ldy text_queue + 2, x
    inx
    inx
    inx
@tile:
    lda text_queue, x
    sta PPUDATA
    inx
    dey
    bne @tile
    beq @run
@cells:
    ; Cells in the order they were queued, so a later one wins.
    ldx #0
    cpx cell_count
    beq @attributes
@cell:
    lda cell_hi, x
    sta PPUADDR
    lda cell_lo, x
    sta PPUADDR
    lda cell_t0, x
    sta PPUDATA
    lda cell_t1, x
    sta PPUDATA
    lda cell_hi2, x
    sta PPUADDR
    lda cell_lo2, x
    sta PPUADDR
    lda cell_t2, x
    sta PPUDATA
    lda cell_t3, x
    sta PPUDATA
    inx
    cpx cell_count
    bne @cell
@attributes:
    ldx attr_count
    beq @done
    dex
@attribute:
    lda #>(NAMETABLE_0 + ATTRIBUTES)
    sta PPUADDR
    ldy attr_index, x
    tya
    ora #<(NAMETABLE_0 + ATTRIBUTES)
    sta PPUADDR
    lda attr_shadow, y
    sta PPUDATA
    lda #0
    sta attr_queued, y
    dex
    bpl @attribute
@done:
    rts
.endproc

; ---------------------------------------------------------------------------
; Palettes

; Loads the 32 colours at (pointer) as the palette, unfaded.
.proc palette_load
    ldy #31
@colour:
    lda (pointer), y
    sta palette, y
    dey
    bpl @colour
    lda #0
    jsr fade_all
    lda #1
    sta palette_new
    rts
.endproc

; Sets all eight palettes' fade level to A.
.proc fade_all
    ldx #7
@level:
    sta fade_levels, x
    dex
    bpl @level
    rts
.endproc

; Applies the fade levels (and the backdrop) to the palette, for the NMI to
; upload if anything changed. A level takes 16 from each colour (one step
; darker on the NES's palette); past the darkest row a colour is black.
.proc palette_commit
    ; Nothing to do on most frames: the same colours, levels and backdrop
    ; as the last time.
    lda palette_new
    bne @changed
    lda backdrop
    cmp backdrop_seen
    bne @changed
    ldx #7
@same:
    lda fade_levels, x
    cmp fade_seen, x
    bne @changed
    dex
    bpl @same
    rts
@changed:
    ldx #7
@seen:
    lda fade_levels, x
    sta fade_seen, x
    dex
    bpl @seen
    lda backdrop
    sta backdrop_seen
    lda #0
    sta palette_new
    sta temp + 1        ; whether anything changed
    ldx #31
@colour:
    txa
    lsr a
    lsr a
    tay
    lda fade_levels, y
    asl a
    asl a
    asl a
    asl a
    sta temp
    lda palette, x
    sec
    sbc temp
    bcs :+
    lda #$0F            ; black
:
    cpx #0              ; the backdrop, at 0 and its mirror at 16
    beq @backdrop
    cpx #16
    bne @store
@backdrop:
    ldy backdrop
    beq @store
    tya
@store:
    cmp palette_out, x
    beq :+
    sta palette_out, x
    inc temp + 1
:
    dex
    bpl @colour
    lda temp + 1
    beq :+
    sta palette_dirty
:
    rts
.endproc

; Uploads palette_out if it changed. Runs in the NMI; unrolled, to leave
; vertical blank's time for the queues.
.proc palette_upload
    lda palette_dirty
    bne :+
    rts
:
    lda #>PALETTE_RAM
    sta PPUADDR
    lda #<PALETTE_RAM
    sta PPUADDR
.repeat 32, i
    lda palette_out + i
    sta PPUDATA
.endrepeat
    lda #0
    sta palette_dirty
    rts
.endproc

; Steps every palette's fade level by one towards A (0 shown, 4 black).
; Carry set when all are there.
.proc fade_step
    sta temp
    ldx #7
    ldy #0              ; palettes still moving
@level:
    lda fade_levels, x
    cmp temp
    beq @next
    bcc @darker
    dec fade_levels, x
    iny
    bne @next
@darker:
    inc fade_levels, x
    iny
@next:
    dex
    bpl @level
    tya
    bne @moving
    sec
    rts
@moving:
    clc
    rts
.endproc

; ---------------------------------------------------------------------------
; Drawing with rendering off. A whole screen is drawn while the picture is
; black anyway, so the frame loop turns rendering off and writes the
; nametables itself, with no queue.

; Turns rendering off at the next frame, then gives the PPU to the frame
; loop until rendering_on.
.proc rendering_off
    lda ppu_owned
    bne @done           ; already off (at power-on)
    lda #0
    sta mask_shadow
    jsr palette_commit
    jsr end_frame       ; the NMI turns rendering off...
    lda #1
    sta ppu_owned       ; ...and leaves the PPU alone from now on
@done:
    rts
.endproc

; Gives the PPU back to the NMI and shows the next frame.
.proc rendering_on
    lda #MASK_SHOW
    sta mask_shadow
    lda #0
    sta ppu_owned
    rts
.endproc

; Sets the PPU address to X (high) and Y (low). Rendering must be off.
.proc ppu_address
    bit PPUSTATUS
    stx PPUADDR
    sty PPUADDR
    rts
.endproc

; Writes the positioned string at (pointer) directly. Rendering must be off.
.proc ppu_string
    ldy #0
    lda (pointer), y
    tax
    iny
    lda (pointer), y
    tay
    jsr ppu_address
    ldy #2
@char:
    lda (pointer), y
    cmp #TEXT_END
    beq @done
    sta PPUDATA
    iny
    bne @char
@done:
    rts
.endproc

; Writes A to the PPU X times. Rendering must be off.
.proc ppu_fill
@byte:
    sta PPUDATA
    dex
    bne @byte
    rts
.endproc

; Clears both nametables (tile 0, palette 0) and attr_shadow. Rendering
; must be off.
.proc clear_nametables
    ldx #>NAMETABLE_0
    ldy #0
    jsr ppu_address
    lda #0
    ldy #8              ; 8 x 256 bytes: both nametables with attributes
@page:
    ldx #0
    jsr ppu_fill
    dey
    bne @page
    ldx #63
@attr:
    sta attr_shadow, x
    sta attr_queued, x
    dex
    bpl @attr
    rts
.endproc

; Writes attr_shadow to nametable 0. Rendering must be off.
.proc ppu_attributes
    ldx #>(NAMETABLE_0 + ATTRIBUTES)
    ldy #<(NAMETABLE_0 + ATTRIBUTES)
    jsr ppu_address
    ldx #0
@byte:
    lda attr_shadow, x
    sta PPUDATA
    inx
    cpx #64
    bne @byte
    rts
.endproc
