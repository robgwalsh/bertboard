; Building each frame's sprites (OAM).
;
; The PPU holds 64 sprites and draws at most 8 on a line, the first 8 in
; OAM order. This game wants far more than that on the field, so it does
; three things about it:
;
; - Sprites are 8x16, so an enemy or the hero is two OAM entries, not four.
; - The picture is two zones, each with its own 64 sprites. Where the sky
;   meets the grid the IRQ handler turns the picture off for a few lines and
;   sends OAM a second time (raster.s), so each frame is built as two pages:
;   one for the sprites above the horizon and one for those below. A sprite
;   that crosses the horizon goes in both.
; - Each frame starts filling its pages at a different entry: whatever is
;   dropped on a crowded line changes every frame, and flickers instead of
;   vanishing.
;
; A page is read by the PPU's sprite DMA partway down the picture, while the
; frame loop is already building the next frame, so there are two sets of
; pages: the frame loop fills one while the other is shown, like the raster
; tables, and they change over together.
;
; References:
;   https://www.nesdev.org/wiki/PPU_OAM
;   https://www.nesdev.org/wiki/Sprite_size
;   https://www.nesdev.org/wiki/Sprite_overflow_games

; Sprite numbers, as OAM holds them (sprites.png). An 8x16 sprite's number
; is its lower tile's: its upper tile is the even one before it. Every
; number is odd, which is the pattern table at $1000, so the PPU's sprite
; fetches stay there and the MMC3 counts lines as it does for 8x8 sprites.
SPRITE_HERO  = $01      ; the left half; a figure's right half is 2 further
SPRITE_ENEMY = $05
SPRITE_STAR  = $09      ; a bullet, in the upper tile
SPRITE_HEART = $0B      ; in the upper tile
SPRITE_BEAM  = $0D
SPRITE_DIGIT = $21      ; 0-9 and the comma, 2 apart, in the upper tile

; Sprite palettes
PALETTE_HERO  = 0
PALETTE_ENEMY = 1
PALETTE_RED   = 2       ; bullets, hearts, white points
PALETTE_COMBO = 3       ; combo bullets, red points, the beam

SPRITES = 64            ; entries in a page

; The second set of sprites costs the picture six lines at the horizon, which
; cut through whatever is crossing it, so it is only brought in while the
; field wants more sprites than one set holds: 2 for each enemy, 1 for each
; bullet drawn, and SPRITES_OTHER for the hero, the hearts and the popups.
; Once in, it stays until SWAP_MARGIN entries would be spare, so that a
; field near the limit does not flash the bar on and off.
SPRITES_OTHER = 2 + MAX_HEARTS + MAX_POPUPS * POPUP_DIGITS
SWAP_MARGIN   = 8

.segment "ZEROPAGE"
oam_top:      .res 2    ; the page being built for the sprites above the horizon...
oam_bottom:   .res 2    ; ...and for those below
top_next:     .res 1    ; each page's next entry's offset...
bottom_next:  .res 1
top_free:     .res 1    ; ...and entries left
bottom_free:  .res 1
oam_rotation: .res 1
; A sprite whose top line is before zone_top_end goes in the top page, and
; one whose top line is zone_bottom_start or later goes in the bottom page
; (a 16-line sprite in between goes in both). Both are 255 on a frame whose
; picture is one zone: everything goes in the top page.
zone_top_end:      .res 1
zone_bottom_start: .res 1
sprite_x:     .res 1    ; put_sprite's arguments
sprite_y:     .res 1    ; (the top line)
sprite_tile:  .res 1
sprite_attr:  .res 1
sprite_keep:  .res 1
oam_y:        .res 1    ; a sprite's Y as OAM holds it: its top line less 1
swap_wanted:  .res 1    ; nonzero while the field wants a second set of sprites

; Two sets of two pages: set s is at oam_pages + s * 512, its top page first.
.segment "OAM"
oam_pages: .res 4 * 256

.segment "CODE"

; Stores an entry (`ypos`, `tile`, `attr` and `xpos`, each an operand for
; lda) at `page`'s next entry, if it has one left. Changes A and Y. (These
; macros use unnamed labels, which leave a routine's @labels in scope.)
.macro oam_entry page, next, free, ypos, tile, attr, xpos
    lda free
    beq :+
    dec free
    ldy next
    lda ypos
    sta (page), y
    iny
    lda tile
    sta (page), y
    iny
    lda attr
    sta (page), y
    iny
    lda xpos
    sta (page), y
    iny
    sty next
:
.endmacro

; Stores a 16x16 figure's two entries, `tile` and the one 2 after it, at
; oam_y, with the left half at sprite_x and the right at temp, if `page` has
; two entries left. Changes A and Y.
.macro oam_figure page, next, free, tile, attr
    lda free
    cmp #2
    bcc :+
    sbc #2
    sta free
    ldy next
    lda oam_y
    sta (page), y
    iny
    lda #tile
    sta (page), y
    iny
    lda #attr
    sta (page), y
    iny
    lda sprite_x
    sta (page), y
    iny
    lda oam_y
    sta (page), y
    iny
    lda #tile + 2
    sta (page), y
    iny
    lda #attr
    sta (page), y
    iny
    lda temp
    sta (page), y
    iny
    sty next
:
.endmacro

; Fills the pages for the frame being planned with the current screen's
; sprites. raster_build has already set the zones.
.proc sprites_build
    lda #0
    sta oam_top
    sta oam_bottom
    lda raster_shown
    eor #1
    bne :+
    jsr hide_set_0      ; every entry hidden until a sprite takes it
    jmp :++
:
    jsr hide_set_1
:
    lda raster_shown
    eor #1
    asl a               ; the set not shown: 0 or 2 pages on
    clc
    adc #>oam_pages
    sta oam_top + 1
    adc #1
    sta oam_bottom + 1
    lda oam_rotation
    clc
    adc #7 * 4          ; 7 entries on: coprime with 64, so every entry leads in turn
    sta oam_rotation
    sta top_next
    sta bottom_next
    lda #SPRITES
    sta top_free
    sta bottom_free
    jmp screen_sprites
.endproc

; Decides whether the next frames get the second set of sprites, from what
; is on the field now. Changes A and X.
.proc swap_decide
    lda #MAX_BULLETS
    sec
    sbc bullets_free
    cmp #TWINKLE_OVER + 1
    bcc :+
    lda #TWINKLE_OVER   ; twinkling: half are drawn, at most this many
:
    sta temp
    lda enemies_live
    asl a               ; at most 64: the carry is clear
    adc temp
    adc #SPRITES_OTHER
    ldx swap_wanted
    beq @out
    cmp #SPRITES - SWAP_MARGIN + 1
    bcs @done
    dex
    stx swap_wanted
    rts
@out:
    cmp #SPRITES + 1
    bcc @done
    inc swap_wanted
@done:
    rts
.endproc

; Hides every entry of a set's two pages: 128 stores, one after another,
; which is a third of the time a loop over them takes.
.proc hide_set_0
    lda #$FF
.repeat 2 * ::SPRITES, i
    sta oam_pages + i * 4
.endrepeat
    rts
.endproc

.proc hide_set_1
    lda #$FF
.repeat 2 * ::SPRITES, i
    sta oam_pages + 2 * 256 + i * 4
.endrepeat
    rts
.endproc

; Hides every sprite in every page.
.proc hide_sprites
    jsr hide_set_0
    jmp hide_set_1
.endproc

; Adds a sprite: sprite_tile with its top left corner at (sprite_x,
; sprite_y), with sprite_attr, in the page of each zone it reaches. Does
; nothing once a page is full. Changes A.
.proc put_sprite
    sty sprite_keep
    ldy sprite_y
    dey                 ; the PPU draws a sprite one line below its Y
    sty oam_y
    lda sprite_y
    cmp zone_bottom_start
    bcc @top
    oam_entry oam_bottom, bottom_next, bottom_free, oam_y, sprite_tile, sprite_attr, sprite_x
    lda sprite_y
    cmp zone_top_end
    bcs @done
@top:
    oam_entry oam_top, top_next, top_free, oam_y, sprite_tile, sprite_attr, sprite_x
@done:
    ldy sprite_keep
    rts
.endproc

; Adds a 16x16 figure centred on (sprite_x, sprite_y): sprites sprite_tile
; and the one 2 after it, side by side. Changes A, sprite_x and sprite_y.
.proc put_sprite_16
    lda sprite_x
    sec
    sbc #8
    sta sprite_x
    lda sprite_y
    sec
    sbc #8
    sta sprite_y
    jsr put_sprite
    lda sprite_x
    clc
    adc #8
    sta sprite_x
    inc sprite_tile
    inc sprite_tile
    jmp put_sprite
.endproc

; Adds a sprite whose upper tile is centred on (sprite_x, sprite_y). Changes
; A, sprite_x and sprite_y.
.proc put_sprite_8
    lda sprite_x
    sec
    sbc #4
    sta sprite_x
    lda sprite_y
    sec
    sbc #4
    sta sprite_y
    jmp put_sprite
.endproc

; The sprite number of the font's digit tile A, or of the comma for any
; other tile.
.proc sprite_glyph
    sec
    sbc #TILE_DIGIT_0
    cmp #10
    bcc :+
    lda #10
:
    asl a
    adc #SPRITE_DIGIT   ; the carry is clear: at most 20 was doubled
    rts
.endproc

.segment "RODATA"

; Each set's bottom page, for the sprite DMA at the horizon.
oam_bottom_page:
    .byte >oam_pages + 1, >oam_pages + 3
; Each set's top page, for the one in the NMI.
oam_top_page:
    .byte >oam_pages, >oam_pages + 2

.segment "CODE"
