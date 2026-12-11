; Shooterland for the NES.
;
; A port of Shooterland (2006), a puzzle game: Mary's bar under the board
; and Poindexter's beside it fire food into a 13x13 field of enemies, and
; three or more of the same food side by side clear, taking the enemies
; next to them along. Rosco the raccoon walks out to the piggy bank and
; back, taking money each time; a level is lost when the bank goes below
; zero, and won when no enemy is left. The rules are a port of the
; shooterland package's simulation (sim.s).
;
; This file holds the cartridge header, the start-up code, the frame loop
; and the NMI handler; everything else is included from the other files.
; The board is an MMC3 (iNES mapper 4) with 128 KB of program, 128 KB of
; tiles and 8 KB of battery-backed RAM for the three save files.

.include "nes.inc"

; ---------------------------------------------------------------------------
; The cartridge header

.segment "HEADER"
    .byte "NES", $1A
    .byte 8             ; 8 x 16 KB of program ROM
    .byte 16            ; 16 x 8 KB of tile ROM
    .byte %01000010     ; mapper 4's low nibble; battery-backed RAM at $6000
    .byte %00000000     ; mapper 4's high nibble (0)
    .res 8, 0

; ---------------------------------------------------------------------------
; Tile ROM, in the 1 KB units the MMC3's bank registers count

.segment "COMMON_CHR"   ; units 0-1: font, HUD, destroy animations
    .incbin "common.chr"
.segment "PIECES_CHR"   ; units 2-25: each world's pieces, in two frames
    .incbin "pieces1.chr"
    .incbin "pieces2.chr"
    .incbin "pieces3.chr"
    .incbin "pieces4.chr"
    .incbin "pieces5.chr"
    .incbin "pieces6.chr"
.segment "SPRITES_CHR"  ; units 26-29
    .incbin "sprites.chr"
.segment "SCREENS_CHR"  ; units 30-48: the title's four bands, the map, the title's sprites
.macro band file
    .local start
start:
    .incbin file
    .res $1000 - (* - start)
.endmacro
    band "title1.chr"
    band "title2.chr"
    band "title3.chr"
    band "title4.chr"
    .incbin "map.chr"
    .incbin "title-sprites.chr"

CHR_COMMON  = 0
CHR_PIECES  = 2         ; + 4 per world, + 2 for the enemies' other frame
CHR_SPRITES = 26
CHR_TITLE   = 30        ; 4 KB a band, both background banks: + 4 per band
CHR_MAP     = 46
CHR_TITLE_SPRITES = 48  ; 1 KB, at $1000 (R2) on the title

; ---------------------------------------------------------------------------
; Variables shared by every part of the game

.segment "ZEROPAGE"
frame_ready:  .res 1    ; set by the frame loop when a frame is ready to show
frame_count:  .res 2    ; frames since power-on
buttons:      .res 1    ; buttons held this frame
pressed:      .res 1    ; buttons held this frame but not the last
ppu_owned:    .res 1    ; nonzero while the frame loop writes to the PPU itself
mask_shadow:  .res 1    ; PPUMASK for the next frame
chr_bg:       .res 2    ; R0 and R1 for the next frame: background tile banks
chr_pieces:   .res 1    ; the world's pieces bank (R0 alternates for the enemies)
scroll_nametable: .res 1 ; 0 shows nametable 0, CTRL_NAMETABLE_1 the other
bank_select:  .res 1    ; the last value written to MMC3_BANK_SELECT
bank_r6:      .res 1    ; the program bank at $8000
title_bands:  .res 1    ; nonzero while the title's bands switch tile banks
band_next:    .res 1    ; the band the next IRQ switches to (1-3)
screen:       .res 1    ; which screen runs (screens.s)
seed_mix:     .res 4    ; stirred every frame; a level's seed
temp:         .res 8    ; scratch for any routine that calls no other
pointer:      .res 2    ; scratch addresses for indirect loads
pointer2:     .res 2

.segment "PLAY"
; Nonzero while the frame loop waits for the NMI: its work for the frame is
; done. In battery RAM, where tests read it, to tell a frame that ran late.
loop_idle:    .res 1

; ---------------------------------------------------------------------------
; The rest of the game

.segment "CODE"
.include "math.s"
.include "video.s"
.include "text.s"
.include "rng.s"
.include "sim.s"
.include "shots.s"
.include "match.s"
.include "rosco.s"
.include "level.s"
.include "levels.s"
.include "map.s"
.include "draw.s"
.include "play.s"
.include "sound.s"
.include "music.s"
.include "music_engine.s"
.include "save.s"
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

    ; Program bank 0 at $8000 and 13 at $A000 (14 and 15 are fixed after
    ; them); sprites from tile units 26-29. The background banks are set
    ; every frame by the NMI.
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

    lda #MMC3_R6
    sta bank_select
    lda #0
    sta bank_r6
    lda #CHR_COMMON
    sta chr_bg + 1
    jsr sound_init
    jsr music_stop
    jsr saves_check
    lda #$5E            ; any nonzero seed; play makes it unpredictable
    sta seed_mix
    jsr sprites_clear

    ; From here on the PPU is the NMI's, except while ppu_owned is set.
    lda #1
    sta ppu_owned
    lda #CTRL_GAME
    sta PPUCTRL
    cli                 ; for the title's IRQs (the MMC3 is the only source)
    jsr logo_enter
    jmp frame_loop
.endproc

bank_settings:
    .byte MMC3_R6, 0
    .byte MMC3_R7, 13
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
    jsr vram_reset
    jsr read_pad
    jsr stir_seed
    jsr screen_update   ; the current screen's logic and drawing (screens.s)
    jsr sound_update
    jsr music_update
    jsr palette_commit
    jsr end_frame
    jmp frame_loop
.endproc

; Hands the frame to the NMI and waits until it has been shown.
.proc end_frame
    lda #1
    sta frame_ready
    sta loop_idle
@wait:
    lda frame_ready
    bne @wait
    lda #0
    sta loop_idle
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

; Stirs seed_mix with the frame count and the buttons, so a level's seed
; depends on when the player starts it.
.proc stir_seed
    lda seed_mix
    asl a
    rol seed_mix + 1
    rol seed_mix + 2
    rol seed_mix + 3
    adc frame_count
    eor buttons
    sta seed_mix
    rts
.endproc

; ---------------------------------------------------------------------------
; The NMI: the start of vertical blank, the only time the picture can safely
; change. It shows the frame the loop finished.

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
    lda #0              ; the sprites first: their DMA must be in vblank
    sta OAMADDR
    lda #>oam_page
    sta OAMDMA
    jsr palette_upload
    jsr vram_flush
    lda #0
    sta frame_ready

@show:
    ; The background's tile banks. The frame loop may have been between a
    ; bank select and its data: the select is put back after.
    lda #MMC3_R0
    sta MMC3_BANK_SELECT
    lda chr_bg
    sta MMC3_BANK_DATA
    lda #MMC3_R1
    sta MMC3_BANK_SELECT
    lda chr_bg + 1
    sta MMC3_BANK_DATA
    lda bank_select
    sta MMC3_BANK_SELECT

    ; The title's bands: the counter, for an IRQ at the end of line 62.
    lda title_bands
    beq :+
    lda #BAND_LINES - 1
    sta MMC3_IRQ_LATCH
    sta MMC3_IRQ_RELOAD
    sta MMC3_IRQ_ENABLE
    lda #1
    sta band_next
:
    lda #0
    sta PPUSCROLL
    sta PPUSCROLL
    lda #CTRL_GAME
    ora scroll_nametable
    sta PPUCTRL
    lda mask_shadow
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

; ---------------------------------------------------------------------------
; The title's bands. Its picture has more different tiles than a pattern
; table holds, so it is drawn in four bands of 8 rows (64 lines), each with
; its own 4 KB of tiles, and the IRQ moves the background's two banks (R0,
; R1) on to the next band's between the band's last line and the next's
; first. The counter fires at the end of the line before (its latch is the
; gap less one, so it fires every 64 lines from line 62); the handler then
; waits out that line and writes both banks in the next line's horizontal
; blank, after its last background fetch (dot 256) and before the next
; line's first (dot 321). The writes land at dots 277-309
; (crates/nes-trace/tests/shooterland_bands.rs); retime BAND_DELAY against
; that test if the handler changes.

BAND_LINES = 64
BAND_DELAY = 11

; The handler counts cycles, and a taken branch costs one more when it lands
; in another 256-byte page than the instruction after it. So it has a
; segment of its own that starts on a page, where code added elsewhere
; cannot move it.
.segment "TIMED"

.proc irq
    pha
    txa
    pha
    tya
    pha
    sta MMC3_IRQ_DISABLE    ; acknowledge...
    sta MMC3_IRQ_ENABLE     ; ...and stay on, for the next band
    ldx band_next
    ldy band_r0, x          ; Y: R0's next bank
    lda band_r0, x
    inc band_next
    ldx #BAND_DELAY
@wait:
    dex
    bne @wait
@waited:
    .assert >@wait = >@waited, error, "a timed loop crosses a page: move it"
    clc
    adc #2                  ; R1's: the next 2 KB
    tax
    lda #MMC3_R0
    sta MMC3_BANK_SELECT
    lda #MMC3_R1
    sty MMC3_BANK_DATA      ; R0 now...
    sta MMC3_BANK_SELECT
    stx MMC3_BANK_DATA      ; ...and R1
    lda bank_select         ; the frame loop's select, as it left it
    sta MMC3_BANK_SELECT
    pla
    tay
    pla
    tax
    pla
    rti
.endproc

band_r0:
    .byte CHR_TITLE, CHR_TITLE + 4, CHR_TITLE + 8, CHR_TITLE + 12

.segment "VECTORS"
    .word nmi, reset, irq
