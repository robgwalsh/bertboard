; A new game: what every NES program needs, and nothing else yet.
;
; It starts the console, then runs `main` once a frame with the controller
; read into `buttons`. Build and run with Ctrl+Enter.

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

; ---------------------------------------------------------------------------
; Variables

.segment "ZEROPAGE"
buttons:     .res 1     ; A, B, Select, Start, Up, Down, Left, Right: bit 7 to bit 0
frame_ready: .res 1     ; set by the NMI handler once per frame

; A copy of the 64 sprites (Y, tile, attributes, X), sent to the PPU every
; frame by OAM DMA.
.segment "OAM"
oam: .res 256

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
; The game loop

.proc main
    lda frame_ready
    beq main
    lda #0
    sta frame_ready

    jsr read_pad
    ; One frame of the game goes here: move things with `buttons`, and put
    ; the sprites to draw in `oam`.
    jmp main
.endproc

; Reads controller 1 into `buttons`.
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
    ; Background: the backdrop, then three colours for each of 4 palettes
    .byte $02, $0F, $00, $10
    .byte $02, $0F, $00, $10
    .byte $02, $0F, $00, $10
    .byte $02, $0F, $00, $10
    ; Sprites: the same, for the 4 sprite palettes
    .byte $02, $0F, $00, $10
    .byte $02, $0F, $00, $10
    .byte $02, $0F, $00, $10
    .byte $02, $0F, $00, $10

; Where the CPU goes on an NMI, a reset and an IRQ.
.segment "VECTORS"
    .word nmi, reset, irq

; ---------------------------------------------------------------------------
; Tiles: 16 bytes each, two bit planes of 8 rows. A pixel's colour number
; (0 to 3) takes bit 0 from the first plane and bit 1 from the second.
; ld65 fills the rest of the 8 KB with zeros.

.segment "CHARS"
    .res 16, 0          ; tile 0: blank
