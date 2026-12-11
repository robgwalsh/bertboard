; Gorlorn for the NES.
;
; A port of Gorlorn (https://github.com/robgwalsh/gorlorn), a browser arcade
; shooter: slide the hero along the floor of a synthwave grid, firing
; upward. Each enemy shot bursts into three combo bullets, which can kill
; more enemies and burst again, each link of the chain worth twice the last.
;
; This file holds the cartridge header, the start-up code, the frame loop
; and the NMI handler; everything else is included from the other files.
;
; The board is an MMC3 (iNES mapper 4). Its scanline counter raises an IRQ
; at the lines where the picture changes scroll position, which is how the
; grid's lines slide sideways, and at the horizon, where the sprites are
; changed for a second set (raster.s). Its battery-backed RAM keeps the
; career statistics (stats.s), and holds what the console's own 2 KB of RAM
; has no room for.

.include "nes.inc"

; ---------------------------------------------------------------------------
; The cartridge header

.segment "HEADER"
    .byte "NES", $1A
    .byte 2             ; 2 x 16 KB of program ROM
    .byte 2             ; 2 x 8 KB of tile ROM
    .byte %01000010     ; mapper 4's low nibble; battery-backed RAM at $6000
    .byte %00000000     ; mapper 4's high nibble (0)
    .res 8, 0

; ---------------------------------------------------------------------------
; Tile ROM, in the 1 KB units the MMC3's bank registers count

.segment "WORLD_CHR"    ; units 0-1: the grid and the stars
    .incbin "world.chr"
.segment "TEXT_CHR"     ; units 2-3: the font and the health bar
    .incbin "font.chr"
    .incbin "hud.chr"
.segment "TITLE_CHR"    ; units 4-5: the font and the logo
    .incbin "font.chr"
    .incbin "logo.chr"
.segment "DEATH_CHR"    ; units 6-7: YOU HAVE DIED
    .incbin "death.chr"
.segment "SPRITES_CHR"  ; unit 8: every sprite
    .incbin "sprites.chr"

CHR_WORLD   = 0
CHR_TEXT    = 2
CHR_TITLE   = 4
CHR_DEATH   = 6
CHR_SPRITES = 8

; ---------------------------------------------------------------------------
; Variables shared by every part of the game

.segment "ZEROPAGE"
frame_ready:  .res 1    ; set by the frame loop when a frame is ready to show
frame_count:  .res 2    ; frames since power-on
buttons:      .res 1    ; buttons held this frame
pressed:      .res 1    ; buttons held this frame but not the last
ppu_owned:    .res 1    ; nonzero while the frame loop writes to the PPU itself
mask_shadow:  .res 1    ; PPUMASK for the next frame
mask_shown:   .res 1    ; PPUMASK for the frame on screen
chr_bg:       .res 2    ; R0 and R1 for the next frame: background tile banks
temp:         .res 8    ; scratch for any routine that calls no other
pointer:      .res 2    ; scratch address for indirect loads
pointer2:     .res 2

; ---------------------------------------------------------------------------
; The rest of the game

.segment "CODE"
.include "math.s"
.include "video.s"
.include "text.s"
.include "raster.s"
.include "stats.s"
.include "sound.s"
.include "sprites.s"
.include "hero.s"
.include "bullets.s"
.include "enemies.s"
.include "hearts.s"
.include "popups.s"
.include "hud.s"
.include "screens.s"

; ---------------------------------------------------------------------------
; Start-up. At power-on only the MMC3's last 8 KB of program is in place, so
; this runs from there and sets the other banks first.

.segment "STARTUP"
.proc reset
    sei
    cld
    ldx #$40
    stx APU_FRAME       ; no APU frame interrupts
    ldx #$FF
    txs
    inx                 ; X = 0
    stx PPUCTRL         ; no NMI yet
    stx PPUMASK         ; nothing drawn yet
    stx DMC_FREQ        ; no sample interrupts
    stx MMC3_IRQ_DISABLE

    ; Program banks 0 and 1 at $8000 and $A000 (2 and 3 are fixed behind
    ; them), so the program is one block. Sprites come from tile ROM units
    ; 8-11; the background banks are set every frame by the NMI.
    ldy #0
@banks:
    lda bank_settings, y
    sta MMC3_BANK_SELECT
    lda bank_settings + 1, y
    sta MMC3_BANK_DATA
    iny
    iny
    cpy #bank_settings_end - bank_settings
    bne @banks
    lda #0
    sta MMC3_MIRRORING  ; vertical: nametables 0 and 1 side by side
    lda #$80
    sta MMC3_PRG_RAM    ; battery RAM on, writable

    ; The PPU needs two frames to warm up. Clear RAM during the first.
    bit PPUSTATUS
@vblank1:
    bit PPUSTATUS
    bpl @vblank1
    txa                 ; A = X = 0
@clear_ram:
    sta $0000, x
    sta $0100, x
    sta $0200, x
    sta $0300, x
    sta $0400, x
    sta $0500, x
    sta $0600, x
    sta $0700, x
    inx
    bne @clear_ram
@vblank2:
    bit PPUSTATUS
    bpl @vblank2

    jsr sound_init
    jsr stats_load
    lda #<$ACE1
    sta rng_seed
    lda #>$ACE1
    sta rng_seed + 1
    jsr hide_sprites
    jsr bullets_init

    ; From here on the PPU is the NMI's, except while ppu_owned is set.
    lda #1
    sta ppu_owned
    lda #CTRL_GAME
    sta PPUCTRL
    cli
    jsr menu_enter
    jmp frame_loop
.endproc

bank_settings:
    .byte MMC3_R6, 0
    .byte MMC3_R7, 1
    .byte MMC3_R2, CHR_SPRITES
    .byte MMC3_R3, CHR_SPRITES + 1
    .byte MMC3_R4, CHR_SPRITES + 2
    .byte MMC3_R5, CHR_SPRITES + 3
bank_settings_end:

.segment "CODE"

; ---------------------------------------------------------------------------
; The frame loop: everything the game does happens once per frame here, and
; the NMI shows the result at the next vertical blank.

.proc frame_loop
    jsr read_pad
    jsr screen_update   ; the current screen's logic (screens.s)
    jsr raster_build    ; where the picture changes scroll (raster.s)
    jsr sprites_build   ; OAM for this frame (sprites.s)
    jsr sound_update
    jsr palette_commit
    jsr end_frame
    jmp frame_loop
.endproc

; Hands the frame to the NMI and waits until it has been shown.
.proc end_frame
    lda #1
    sta frame_ready
@wait:
    lda frame_ready
    bne @wait
    rts
.endproc

; Reads controller 1 into `buttons`, and the buttons that went down since
; the last frame into `pressed`.
.proc read_pad
    lda buttons
    sta temp
    lda #1
    sta JOY1            ; latch the buttons...
    sta buttons         ; (this 1 reaches the carry after 8 reads)
    lsr a
    sta JOY1            ; ...and start shifting them out
@next_button:
    lda JOY1
    lsr a
    rol buttons
    bcc @next_button
    lda temp
    eor #$FF
    and buttons
    sta pressed
    rts
.endproc

; ---------------------------------------------------------------------------
; The NMI: the start of vertical blank, the only time the picture can safely
; change. It shows the frame the loop finished, then arms the IRQs that
; change the scroll position partway down the next picture.

.proc nmi
    pha
    txa
    pha
    tya
    pha

    lda ppu_owned
    bne @done           ; the frame loop is drawing with rendering off

    lda frame_ready
    beq @show           ; the loop is late: show the last frame again
    jsr vram_flush
    jsr palette_upload
    jsr raster_swap     ; the new raster table, and its sprite pages
    lda #0
    sta frame_ready

@show:
    ; The sprites above the horizon. Every frame, a late one too: the last
    ; frame's IRQ handler left the ones below the horizon in OAM.
    ldx raster_shown
    lda #0
    sta OAMADDR
    lda oam_top_page, x
    sta OAMDMA

    ; The background's tile banks.
    lda #MMC3_R0
    sta MMC3_BANK_SELECT
    lda chr_bg
    sta MMC3_BANK_DATA
    lda #MMC3_R1
    sta MMC3_BANK_SELECT
    lda chr_bg + 1
    sta MMC3_BANK_DATA

    jsr raster_start    ; the scroll for the top line, and the first IRQ
    lda mask_shadow
    sta mask_shown
    sta PPUMASK

@done:
    inc frame_count
    bne :+
    inc frame_count + 1
:
    pla
    tay
    pla
    tax
    pla
    rti
.endproc

.segment "VECTORS"
    .word nmi, reset, irq
