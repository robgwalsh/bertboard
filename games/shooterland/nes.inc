; Hardware registers of the NES and of the MMC3 cartridge board.
;
; References:
;   https://www.nesdev.org/wiki/PPU_registers
;   https://www.nesdev.org/wiki/APU_registers
;   https://www.nesdev.org/wiki/MMC3

; ---------------------------------------------------------------------------
; Picture processing unit

PPUCTRL   = $2000
PPUMASK   = $2001
PPUSTATUS = $2002
OAMADDR   = $2003
PPUSCROLL = $2005
PPUADDR   = $2006
PPUDATA   = $2007

; PPUCTRL bits
CTRL_NMI          = %10000000   ; an NMI at the start of each vertical blank
CTRL_SPRITES_1000 = %00001000   ; sprite tiles from the pattern table at $1000
CTRL_NAMETABLE_1  = %00000001   ; show the second nametable (scroll x + 256)

; PPUMASK bits
MASK_SPRITES      = %00010000
MASK_BACKGROUND   = %00001000
MASK_SPRITES_LEFT = %00000100   ; draw sprites in the leftmost 8 pixels
MASK_BG_LEFT      = %00000010   ; draw the background there too
MASK_SHOW         = MASK_SPRITES | MASK_BACKGROUND | MASK_SPRITES_LEFT | MASK_BG_LEFT

; PPUCTRL as the game keeps it: NMI on, 8x8 sprites from $1000, background
; from $0000, so the MMC3's two background banks are tiles $00-$7F and
; $80-$FF.
CTRL_GAME         = CTRL_NMI | CTRL_SPRITES_1000

NAMETABLE_0   = $2000
NAMETABLE_1   = $2400
ATTRIBUTES    = $03C0           ; from a nametable's start
PALETTE_RAM   = $3F00

; Sprite attributes (byte 2 of each OAM entry)
SPRITE_FLIP_H = %01000000
SPRITE_FLIP_V = %10000000
SPRITE_BEHIND = %00100000

; ---------------------------------------------------------------------------
; Audio processing unit and I/O

PULSE1_VOLUME  = $4000
PULSE1_SWEEP   = $4001
PULSE1_LOW     = $4002
PULSE1_HIGH    = $4003
PULSE2_VOLUME  = $4004
TRIANGLE_LINEAR = $4008
NOISE_VOLUME   = $400C
DMC_FREQ       = $4010
OAMDMA         = $4014
APU_STATUS     = $4015
JOY1           = $4016
APU_FRAME      = $4017

; Controller buttons, as read_pad leaves them: A, B, Select, Start, Up,
; Down, Left, Right, from bit 7 to bit 0.
BUTTON_A      = %10000000
BUTTON_B      = %01000000
BUTTON_SELECT = %00100000
BUTTON_START  = %00010000
BUTTON_UP     = %00001000
BUTTON_DOWN   = %00000100
BUTTON_LEFT   = %00000010
BUTTON_RIGHT  = %00000001

; ---------------------------------------------------------------------------
; MMC3: https://www.nesdev.org/wiki/MMC3

MMC3_BANK_SELECT = $8000        ; which bank register $8001 writes, and modes
MMC3_BANK_DATA   = $8001
MMC3_MIRRORING   = $A000        ; 0: vertical (nametables side by side)
MMC3_PRG_RAM     = $A001        ; $80: $6000-$7FFF RAM on and writable
MMC3_IRQ_LATCH   = $C000        ; the count the scanline counter reloads
MMC3_IRQ_RELOAD  = $C001        ; reload the counter at its next clock
MMC3_IRQ_DISABLE = $E000        ; no IRQ, and acknowledge one pending
MMC3_IRQ_ENABLE  = $E001

; Bank registers (the low bits of MMC3_BANK_SELECT), with CHR mode 0 and
; PRG mode 0: R0 and R1 pick 2 KB of background tiles at $0000 and $0800,
; R2-R5 1 KB of sprite tiles each from $1000; R6 picks 8 KB of program at
; $8000 and R7 at $A000, with the last two banks fixed at $C000. Values for
; R0-R5 count 1 KB units of tile ROM.
MMC3_R0 = 0
MMC3_R1 = 1
MMC3_R2 = 2
MMC3_R3 = 3
MMC3_R4 = 4
MMC3_R5 = 5
MMC3_R6 = 6
MMC3_R7 = 7
