; Getting things onto the screen: the queue of nametable writes the NMI
; makes during vertical blank, palettes and fades, and drawing with
; rendering off.
;
; References:
;   https://www.nesdev.org/wiki/The_frame_and_NMIs
;   https://www.nesdev.org/wiki/PPU_palettes

; The queue holds entries of: address high byte, address low byte, a length
; (bit 7 set: write down a column instead of along a row), then that many
; bytes. A high byte of 0 ends it. VRAM_LIMIT keeps one frame's writes
; inside vertical blank, along with sprite DMA and the palette.
VRAM_LIMIT = 76
VRAM_COLUMN = $80

.segment "ZEROPAGE"
vram_length:  .res 1    ; bytes queued so far this frame
palette_dirty: .res 1   ; nonzero when palette_out needs uploading
backdrop:     .res 1    ; nonzero: the backdrop colour, instead of the palette's
backdrop_seen: .res 1   ; the backdrop and levels palette_commit last applied...
palette_new:  .res 1    ; ...and nonzero when the colours have changed since

.segment "BSS"
vram_queue:   .res VRAM_LIMIT + 1
palette:      .res 32   ; the colours each screen asks for
fade_levels:  .res 8    ; per palette: 0 as asked, 4 black
fade_seen:    .res 8
palette_out:  .res 32   ; palette after fading, as the NMI uploads it

.segment "CODE"

; ---------------------------------------------------------------------------
; The write queue

; Starts a queue entry of A bytes at PPU address (X high, Y low). Returns
; carry clear and the entry's first data offset in X, or carry set if the
; queue has no room this frame (the caller tries again next frame).
.proc vram_begin
    sta temp
    and #$7F
    clc
    adc #3
    adc vram_length
    cmp #VRAM_LIMIT + 1
    bcs @full
    sta temp + 1        ; where the entry will end
    txa
    ldx vram_length
    sta vram_queue, x
    tya
    sta vram_queue + 1, x
    lda temp
    sta vram_queue + 2, x
    inx
    inx
    inx
    lda temp + 1
    sta vram_length
    tay
    lda #0
    sta vram_queue, y   ; keep the queue terminated
    clc
@full:
    rts
.endproc

; Queues the positioned string at (pointer): its PPU address (high byte
; first), its tiles, and $FF. Returns carry set if the queue was full.
.proc vram_string
    ldy #2
@measure:
    lda (pointer), y
    cmp #$FF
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
    cmp #$FF
    beq @copied
    sta vram_queue, x
    inx
    iny
    bne @copy
@copied:
    clc
@done:
    rts
.endproc

; Writes the queue to the PPU and empties it. Runs in the NMI.
.proc vram_flush
    ldx #0
@entry:
    lda vram_queue, x
    beq @done
    sta PPUADDR
    lda vram_queue + 1, x
    sta PPUADDR
    lda vram_queue + 2, x
    tay
    lda #CTRL_GAME
    cpy #VRAM_COLUMN
    bcc :+
    ora #CTRL_INCREMENT_32
:
    sta PPUCTRL
    tya
    and #$7F
    tay
    inx
    inx
    inx
@byte:
    lda vram_queue, x
    sta PPUDATA
    inx
    dey
    bne @byte
    beq @entry
@done:
    lda #0
    sta vram_length
    sta vram_queue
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
    ldx #7
@level:
    sta fade_levels, x
    dex
    bpl @level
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
; vertical blank's time for the write queue.
.proc palette_upload
    lda palette_dirty
    bne :+
    rts
:
    lda #CTRL_GAME
    sta PPUCTRL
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
; ---------------------------------------------------------------------------
; Drawing with rendering off. Big changes (a whole screen) happen while the
; screen is black anyway, so the frame loop turns rendering off and writes
; the nametables itself, with no queue.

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
    cmp #$FF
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
