; Hello, NES: a smiley face you move with the D-pad.
;
; Build and run with Ctrl+Enter. Then try a change: give the face a new
; colour in `palettes` at the bottom, or make it move two pixels a frame.

; ---------------------------------------------------------------------------
; The cartridge header: 16 bytes the emulator reads to wire up the cartridge.

.segment "HEADER"
    .byte "NES", $1A    ; the iNES magic number
    .byte 1             ; 16 KB of program ROM
    .byte 1             ; 8 KB of tile ROM
    .byte %00000001     ; vertical mirroring, mapper 0 (NROM)
    .byte 0
    .res 8, 0

; ---------------------------------------------------------------------------
; Hardware registers

PPUCTRL   = $2000
PPUMASK   = $2001
PPUSTATUS = $2002
OAMADDR   = $2003
PPUSCROLL = $2005
PPUADDR   = $2006
PPUDATA   = $2007
DMC_FREQ  = $4010
OAMDMA    = $4014
JOY1      = $4016
APU_FRAME = $4017

; Controller buttons, as `read_pad` leaves them in `buttons`
BUTTON_RIGHT = %00000001
BUTTON_LEFT  = %00000010
BUTTON_DOWN  = %00000100
BUTTON_UP    = %00001000

; ---------------------------------------------------------------------------
; Variables

.segment "ZEROPAGE"
buttons:     .res 1     ; the buttons held this frame
frame_ready: .res 1     ; set by the NMI handler once per frame

; A copy of the sprites, sent to the PPU every frame by OAM DMA.
.segment "OAM"
oam: .res 256
face_y    = oam + 0
face_tile = oam + 1
face_attr = oam + 2
face_x    = oam + 3

; ---------------------------------------------------------------------------
; Start-up

.segment "CODE"
.proc reset
    sei                 ; no interrupts while we set up
    cld
    ldx #$40
    stx APU_FRAME       ; no APU frame interrupts
    ldx #$FF
    txs                 ; the stack starts at $01FF
    inx                 ; X = 0
    stx PPUCTRL         ; no NMI yet
    stx PPUMASK         ; nothing drawn yet
    stx DMC_FREQ        ; no sample interrupts

    ; The PPU needs two frames to warm up. Wait for the first...
    bit PPUSTATUS
@vblank1:
    bit PPUSTATUS
    bpl @vblank1

    ; ...clear RAM meanwhile...
    lda #0
@clear_ram:
    sta $0000, x
    sta $0100, x
    sta $0300, x
    sta $0400, x
    sta $0500, x
    sta $0600, x
    sta $0700, x
    inx
    bne @clear_ram

    ; ...and hide every sprite: a sprite with Y of $EF or more is off screen.
    lda #$FF
@hide_sprites:
    sta oam, x
    inx
    bne @hide_sprites

    ; ...then wait for the second.
@vblank2:
    bit PPUSTATUS
    bpl @vblank2

    ; Load all 32 palette entries, at $3F00 in the PPU's memory.
    lda #$3F
    sta PPUADDR
    lda #$00
    sta PPUADDR
    ldx #0
@palette:
    lda palettes, x
    sta PPUDATA
    inx
    cpx #32
    bne @palette

    ; Fill the first nametable, and its attributes, with tile 0: blank.
    lda #$20
    sta PPUADDR
    lda #$00
    sta PPUADDR
    ldx #0
    ldy #4              ; 4 pages of 256 bytes
@nametable:
    sta PPUDATA
    inx
    bne @nametable
    dey
    bne @nametable

    ; Put the face in the middle of the screen.
    lda #116
    sta face_y
    lda #1
    sta face_tile
    lda #0
    sta face_attr
    lda #124
    sta face_x

    ; Writing PPUADDR moved the scroll position: put it back at 0, 0.
    bit PPUSTATUS
    lda #0
    sta PPUSCROLL
    sta PPUSCROLL

    lda #%10000000      ; an NMI at the start of every vertical blank
    sta PPUCTRL
    lda #%00011110      ; show the background and sprites, edges included
    sta PPUMASK
    ; Fall through into the game loop.
.endproc

; ---------------------------------------------------------------------------
; The game loop: once a frame, read the controller and move the face.

.proc main
@wait_for_frame:
    lda frame_ready
    beq @wait_for_frame
    lda #0
    sta frame_ready

    jsr read_pad

    lda buttons
    and #BUTTON_RIGHT
    beq @not_right
    inc face_x
@not_right:
    lda buttons
    and #BUTTON_LEFT
    beq @not_left
    dec face_x
@not_left:
    lda buttons
    and #BUTTON_DOWN
    beq @not_down
    inc face_y
@not_down:
    lda buttons
    and #BUTTON_UP
    beq @not_up
    dec face_y
@not_up:
    jmp main
.endproc

; Reads controller 1 into `buttons`: A, B, Select, Start, Up, Down, Left,
; Right, from bit 7 to bit 0.
.proc read_pad
    lda #1
    sta JOY1            ; latch the buttons...
    sta buttons         ; (this 1 reaches the carry after 8 reads)
    lsr a
    sta JOY1            ; ...and start shifting them out
@next_button:
    lda JOY1
    lsr a               ; the button's state into the carry...
    rol buttons         ; ...and into `buttons`
    bcc @next_button
    rts
.endproc

; ---------------------------------------------------------------------------
; Interrupts

; The PPU starts vertical blank: the only time the picture can safely change.
.proc nmi
    pha
    lda #0
    sta OAMADDR
    lda #>oam
    sta OAMDMA          ; copy the 256 bytes at `oam` to the PPU's sprites
    lda #1
    sta frame_ready     ; let the game loop run its next frame
    pla
    rti
.endproc

.proc irq
    rti
.endproc

; ---------------------------------------------------------------------------
; Data

.segment "RODATA"
palettes:
    ; Background: sky blue, then three colours tile 0 does not use
    .byte $21, $0F, $00, $10
    .byte $21, $0F, $00, $10
    .byte $21, $0F, $00, $10
    .byte $21, $0F, $00, $10
    ; Sprites: palette 0 draws the face in black and yellow
    .byte $21, $0F, $28, $30
    .byte $21, $0F, $28, $30
    .byte $21, $0F, $28, $30
    .byte $21, $0F, $28, $30

; Where the CPU goes on an NMI, a reset and an IRQ.
.segment "VECTORS"
    .word nmi, reset, irq

; ---------------------------------------------------------------------------
; Tiles: 16 bytes each, two bit planes of 8 rows. A pixel's colour number
; (0 to 3) takes bit 0 from the first plane and bit 1 from the second.

.segment "CHARS"
    ; Tile 0: blank
    .res 16, 0
    ; Tile 1: the face. Its outline and eyes are colour 1, its face colour 2.
    .byte %00111100
    .byte %01000010
    .byte %10100101
    .byte %10000001
    .byte %10100101
    .byte %10011001
    .byte %01000010
    .byte %00111100

    .byte %00000000
    .byte %00111100
    .byte %01011010
    .byte %01111110
    .byte %01011010
    .byte %01100110
    .byte %00111100
    .byte %00000000
