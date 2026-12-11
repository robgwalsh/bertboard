; The screens, as the original moves between them: logo, title, file
; select, world map (with a level's preview), level intro, play, result,
; and a file's stats. Each has an *_enter routine, which draws it with
; rendering off, and an update routine the frame loop calls; `screen`
; picks which.

SCREEN_LOGO    = 0
SCREEN_TITLE   = 1
SCREEN_FILES   = 2
SCREEN_MAP     = 3
SCREEN_PREVIEW = 4
SCREEN_INTRO   = 5
SCREEN_PLAY    = 6
SCREEN_RESULT  = 7
SCREEN_STATS   = 8

LOGO_FRAMES    = 240    ; the logo shows for 4 seconds
NO_CONFIRM     = $FF

.segment "ZEROPAGE"
screen_timer:  .res 1
menu_choice:   .res 1
confirm:       .res 1   ; the file being deleted, or NO_CONFIRM
map_world:     .res 1   ; the world the map shows
map_level:     .res 1   ; the selected level, within the world
map_info:      .res 1   ; nonzero: the map's info lines need redrawing
result_won:    .res 1
result_star:   .res 1   ; nonzero: the level just won earned its star
result_best:   .res 2   ; the best time before this level
text_row:      .res 1   ; ppu_at's row and column
text_column:   .res 1

.segment "CODE2"

; Runs the current screen for a frame.
.proc screen_update
    ldx screen
    lda screen_high, x
    pha
    lda screen_low, x
    pha
    rts
.endproc

.segment "RODATA"
screen_low:
    .lobytes logo_update - 1, title_update - 1, files_update - 1, map_update - 1
    .lobytes preview_update - 1, intro_update - 1, play_screen - 1, result_update - 1
    .lobytes stats_update - 1
screen_high:
    .hibytes logo_update - 1, title_update - 1, files_update - 1, map_update - 1
    .hibytes preview_update - 1, intro_update - 1, play_screen - 1, result_update - 1
    .hibytes stats_update - 1

.segment "CODE2"

; ---------------------------------------------------------------------------
; Drawing helpers

; Starts drawing screen A: rendering off, both nametables clear, no
; sprites, the font in the second background bank, the menus' palette.
.proc screen_begin
    sta screen
    lda #0              ; the title's bands off
    sta title_bands
    sta MMC3_IRQ_DISABLE
    jsr rendering_off
    lda #CHR_SPRITES    ; the game's sprites (the title has its own)
    jsr sprite_bank
    jsr clear_nametables
    jsr sprites_clear
    lda #0
    sta scroll_nametable
    lda #CHR_COMMON
    sta chr_bg + 1
    lda #CHR_PIECES     ; world 1's pieces: tile 0 is blank, as text needs
    sta chr_bg
    lda #2
    jsr attributes_fill
    point_at menu_palette
    jmp palette_load
.endproc

; Sets the sprites' first 1 KB of tiles, at $1000 (R2), to unit A.
.proc sprite_bank
    tax
    lda #MMC3_R2
    sta bank_select     ; the NMI puts this back if it changes the select
    sta MMC3_BANK_SELECT
    stx MMC3_BANK_DATA
    lda #MMC3_R6        ; the select the frame loop keeps
    sta bank_select
    sta MMC3_BANK_SELECT
    rts
.endproc

; Ends drawing: the attributes, then rendering on.
.proc screen_end
    jsr ppu_attributes
    jmp rendering_on
.endproc

; Fills the attribute shadow with palette A everywhere.
.proc attributes_fill
    tay
    lda attribute_fill, y
    ldx #63
@byte:
    sta attr_shadow, x
    dex
    bpl @byte
    rts
.endproc

; Sets the PPU address to nametable 0's text row A, column X. Rendering
; must be off.
.proc ppu_at
    sta text_row
    stx text_column
    jsr text_address
    jmp ppu_address
.endproc

; X (high), Y (low) = nametable 0's address of row text_row, column
; text_column.
.proc text_address
    lda text_row
    sta s_temp + 2
    jsr row_address
    lda s_temp + 1
    clc
    adc text_column
    tay
    lda s_temp
    adc #0
    tax
    rts
.endproc

; Writes the string at (pointer), ended by TEXT_END, at the PPU address set.
; Rendering must be off.
.proc ppu_text
    ldy #0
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

; Writes A (0-255) in decimal at the PPU address set. Rendering must be off.
.proc ppu_byte
    jsr format_byte
    lda number_length
    jmp ppu_number
.endproc

; Writes `number` (24 bits) in decimal at the PPU address set.
.proc ppu_decimal
    jsr format_number
    lda number_length
    jmp ppu_number
.endproc

; Writes the counter at save + X (3 bytes) in decimal at the PPU address set.
.proc ppu_counter
    lda save, x
    sta number
    lda save + 1, x
    sta number + 1
    lda save + 2, x
    sta number + 2
    jmp ppu_decimal
.endproc

; Writes a 16-bit value (A low, X high) in decimal at the PPU address set.
.proc ppu_word
    sta number
    stx number + 1
    lda #0
    sta number + 2
    jmp ppu_decimal
.endproc

; The pointer sprite at text row A, column X.
.proc pointer_at
    asl a
    asl a
    asl a
    tay
    txa
    asl a
    asl a
    asl a
    tax
    lda #0
    sta sprite_attr
    lda #SPR_POINTER
    jmp sprite_add
.endproc

; Carry set if A, B or Start was pressed: the "any button" of the menus.
.proc any_button
    lda pressed
    and #BUTTON_A | BUTTON_B | BUTTON_START
    cmp #1
    rts
.endproc

.segment "RODATA"
attribute_fill: .byte %00000000, %01010101, %10101010, %11111111
; Menus: white text (P2's entry 2), yellow in P1 for headings; sprites as in
; play.
menu_palette:
    .byte $0F, $16, $30, $27,  $0F, $16, $28, $27,  $0F, $16, $30, $10,  $0F, $00, $10, $30
    .byte $0F, $30, $16, $12,  $0F, $00, $10, $30,  $0F, $30, $27, $2A,  $0F, $30, $16, $27

.segment "CODE2"

; ---------------------------------------------------------------------------
; Logo: "9 Minute Productions" fades in and out; A or Start skips it.

.proc logo_enter
    lda #SCREEN_LOGO
    jsr screen_begin
    point_at logo_texts
    jsr ppu_strings
    lda #4              ; from black
    jsr fade_all
    lda #0
    sta screen_timer
    jsr screen_end
    jmp music_play_menu
.endproc

.proc logo_update
    lda pressed
    and #BUTTON_A | BUTTON_START
    bne @done
    inc screen_timer
    lda screen_timer
    cmp #LOGO_FRAMES
    beq @done
    and #%00000111      ; a fade step every 8 frames
    bne @still
    lda screen_timer
    cmp #LOGO_FRAMES - 40
    lda #0              ; in, until the last 40 frames...
    bcc :+
    lda #4              ; ...then out
:   jsr fade_step
@still:
    rts
@done:
    jmp title_enter
.endproc

.segment "RODATA"
logo_texts:
    text_at 12, 12, "9 Minute"
    text_at 14, 10, "Productions"
    text_at 17, 12, "presents"
    .byte 0

.segment "CODE2"

; ---------------------------------------------------------------------------
; Title: the logo, Rosco and the pieces, from art/title1-4.png (the picture
; in four bands of 8 rows, each with its own tiles: the IRQ in shooterland.s
; switches between them) and 64 sprites from art/title-sprites.png for the
; colours the background's palettes cannot give.

.proc title_enter
    lda #SCREEN_TITLE
    jsr screen_begin
    lda #CHR_TITLE      ; the first band's tiles
    sta chr_bg
    lda #CHR_TITLE + 2
    sta chr_bg + 1
    ; The bands' maps: each its width and height (32 and 8, or 6 for the
    ; last), then its tiles.
    ldx #>NAMETABLE_0
    ldy #<NAMETABLE_0
    jsr ppu_address
    ldx #0
@band:
    lda title_maps_low, x
    sta pointer
    lda title_maps_high, x
    sta pointer + 1
    lda title_map_sizes, x
    sta temp            ; tiles in the band (0: 256)
    ldy #2
@tile:
    lda (pointer), y
    sta PPUDATA
    iny
    bne :+
    inc pointer + 1     ; past the page: the rest from the next
:   dec temp
    bne @tile
    inx
    cpx #4
    bne @band
    ldx #63
@attribute:
    lda title_attributes, x
    sta attr_shadow, x
    dex
    bpl @attribute
    ldx #title_sprites_end - title_sprites - 1
@sprite:
    lda title_sprites, x
    sta oam_page, x
    dex
    cpx #$FF
    bne @sprite
    lda #CHR_TITLE_SPRITES
    jsr sprite_bank
    lda #1
    sta title_bands
    point_at title_palette
    jsr palette_load
    jmp screen_end
.endproc

.proc title_update
    lda pressed
    and #BUTTON_START | BUTTON_A
    beq @done
    lda #SFX_MENU_SELECT
    jsr sound_play
    jmp files_enter
@done:
    rts
.endproc

.segment "RODATA"
title_maps_low:
    .lobytes title1_map, title2_map, title3_map, title4_map
title_maps_high:
    .hibytes title1_map, title2_map, title3_map, title4_map
title_map_sizes:
    .byte 0, 0, 0, 192  ; tiles in each band; 0 is 256
title1_map: .incbin "title1.nam"
title2_map: .incbin "title2.nam"
title3_map: .incbin "title3.nam"
title4_map: .incbin "title4.nam"
; Made with the picture (art/title1-4.png): each 16x16's palette, the
; palettes (the sky and Poindexter; Rosco's greys; gold and red; Crazy's
; green and white; then the sprites'), and the sprites.
title_attributes:
    .byte $00, $00, $00, $00, $00, $00, $00, $00
    .byte $00, $00, $00, $00, $00, $00, $00, $00
    .byte $55, $FD, $AA, $50, $00, $00, $50, $10
    .byte $AA, $AE, $94, $01, $91, $A4, $D5, $75
    .byte $00, $A5, $A5, $51, $A9, $66, $56, $55
    .byte $00, $00, $00, $45, $59, $55, $55, $55
    .byte $F0, $F0, $F0, $00, $05, $55, $55, $51
    .byte $00, $00, $00, $00, $00, $05, $05, $05
title_palette:
    .byte $1A, $01, $21, $30,  $1A, $0F, $00, $10,  $1A, $0F, $27, $16,  $1A, $0F, $2A, $30
    .byte $1A, $0F, $30, $10,  $1A, $0F, $27, $16,  $1A, $0F, $2A, $30,  $1A, $0F, $01, $21
; Each sprite as OAM holds it: y less 1, tile, attributes (its palette), x.
title_sprites:
    .byte $8D, $00, $00, $40
    .byte $7D, $01, $03, $68
    .byte $4A, $02, $01, $18
    .byte $55, $03, $03, $72
    .byte $8D, $04, $00, $48
    .byte $83, $05, $03, $7E
    .byte $6F, $06, $03, $7E
    .byte $83, $07, $00, $76
    .byte $6F, $08, $03, $58
    .byte $7A, $09, $03, $60
    .byte $81, $0A, $00, $70
    .byte $8F, $0B, $01, $CA
    .byte $79, $0C, $00, $70
    .byte $6C, $0D, $03, $86
    .byte $49, $0E, $01, $1E
    .byte $87, $0F, $00, $C0
    .byte $67, $10, $03, $7E
    .byte $45, $11, $00, $4C
    .byte $7F, $12, $00, $C8
    .byte $76, $13, $03, $7E
    .byte $9E, $14, $01, $88
    .byte $67, $15, $03, $68
    .byte $5A, $16, $00, $2E
    .byte $8B, $17, $00, $A8
    .byte $76, $18, $00, $B8
    .byte $7D, $19, $01, $B8
    .byte $8D, $1A, $00, $38
    .byte $5E, $1B, $00, $78
    .byte $BD, $1C, $01, $96
    .byte $4C, $1D, $00, $1A
    .byte $5A, $1E, $00, $36
    .byte $77, $1F, $00, $68
    .byte $9F, $20, $01, $76
    .byte $93, $21, $00, $A6
    .byte $6A, $22, $00, $DC
    .byte $89, $23, $00, $4E
    .byte $AD, $24, $01, $80
    .byte $7B, $25, $01, $B0
    .byte $57, $26, $01, $12
    .byte $90, $27, $01, $CC
    .byte $B8, $28, $01, $8C
    .byte $61, $29, $00, $D6
    .byte $9C, $2A, $00, $DE
    .byte $A2, $2B, $01, $6E
    .byte $6E, $2C, $00, $E8
    .byte $71, $2D, $00, $D0
    .byte $7E, $2E, $00, $78
    .byte $40, $2F, $00, $1A
    .byte $75, $30, $00, $38
    .byte $A7, $31, $00, $8A
    .byte $3F, $32, $00, $52
    .byte $75, $33, $00, $F0
    .byte $9C, $34, $01, $9C
    .byte $A9, $35, $01, $86
    .byte $97, $36, $00, $A4
    .byte $96, $37, $00, $7A
    .byte $6E, $38, $00, $B8
    .byte $71, $39, $03, $58
    .byte $83, $3A, $00, $A8
    .byte $4E, $3B, $00, $38
    .byte $88, $3C, $01, $CC
    .byte $BD, $3D, $01, $88
    .byte $B1, $3E, $01, $90
    .byte $47, $3F, $00, $4C
title_sprites_end:

.segment "CODE2"

; ---------------------------------------------------------------------------
; File select: three files; A loads one, Select deletes it (after a yes), B
; goes back to the title.

FILES_ROW  = 7          ; the first file's row; each takes 4
CONFIRM_ROW = 21

.proc files_enter
    lda #SCREEN_FILES
    jsr screen_begin
    point_at files_texts
    jsr ppu_strings
    ldx #0
@file:
    stx save_slot
    jsr files_line
    ldx save_slot
    inx
    cpx #FILE_COUNT
    bne @file
    lda #0
    sta menu_choice
    lda #NO_CONFIRM
    sta confirm
    jmp screen_end
.endproc

; Draws file save_slot: "File n", then its stars and how complete it is, or
; "New game". Rendering must be off.
.proc files_line
    jsr save_load
    lda save_slot
    asl a
    asl a
    adc #FILES_ROW
    sta menu_row
    ldx #4
    jsr ppu_at
    point_at file_word
    jsr ppu_text
    lda save_slot
    clc
    adc #1
    jsr ppu_byte
    lda menu_row
    clc
    adc #1
    ldx #6
    jsr ppu_at
    jsr save_is_new
    bcc @played
    point_at new_game_word
    jmp ppu_text
@played:
    jsr count_stars
    lda star_count
    jsr ppu_byte
    point_at stars_word
    jsr ppu_text
    jsr complete_percent
    jsr ppu_decimal
    point_at complete_word
    jmp ppu_text
.endproc

; Carry set if `save` is a new game: no wins, losses or cleared levels.
.proc save_is_new
    ldx #5
@counter:
    lda save_wins, x
    bne @played
    dex
    bpl @counter
    ldx #0
@best:
    lda save_best, x
    bne @played
    lda save_best + LEVEL_COUNT, x
    bne @played
    inx
    cpx #LEVEL_COUNT
    bne @best
    sec
    rts
@played:
    clc
    rts
.endproc

; `number` = the file's complete percent (the original's file screen):
; ((stars + 2 (reached - 1)) 100 + 6) / 456, where reached is the levels
; it has reached, 25 a world (levelsReached). count_stars first.
.proc complete_percent
    jsr reached_less_one
    asl a
    rol factor + 1
    clc
    adc star_count
    sta factor
    lda factor + 1
    adc #0
    sta factor + 1
    lda #100
    jsr mul16x8
    lda product
    clc
    adc #6
    sta dividend
    lda product + 1
    adc #0
    sta dividend + 1
    lda product + 2
    adc #0
    sta dividend + 2
    lda #<456
    sta divisor
    lda #>456
    sta divisor + 1
    jsr div24
    lda dividend
    sta number
    lda dividend + 1
    sta number + 1
    lda #0
    sta number + 2
    rts
.endproc

; A (low) and factor + 1 (high) = the levels the file has reached, less one:
; 25 per world before its map's world, plus its level (both 0-based).
.proc reached_less_one
    lda #0
    sta factor + 1
    ldx save_world
    lda save_level
@world:
    cpx #0
    beq @done
    clc
    adc #25
    bcc :+
    inc factor + 1
:   dex
    bne @world
@done:
    rts
.endproc

.proc files_update
    jsr sprites_clear
    lda confirm
    cmp #NO_CONFIRM
    beq @choosing
    ; Asking: A deletes, B keeps.
    lda pressed
    and #BUTTON_A
    beq :+
    lda confirm
    sta save_slot
    jsr save_clear
    jsr save_store
    lda #SFX_POP
    jsr sound_play
    jmp files_enter
:   lda pressed
    and #BUTTON_B
    beq @pointer
    lda #NO_CONFIRM
    sta confirm
    point_at confirm_clear
    jsr vram_string
    jmp @pointer
@choosing:
    lda pressed
    and #BUTTON_UP
    beq :+
    lda menu_choice
    beq :+
    dec menu_choice
    jsr menu_move_sound
:   lda pressed
    and #BUTTON_DOWN
    beq :+
    lda menu_choice
    cmp #FILE_COUNT - 1
    bcs :+
    inc menu_choice
    jsr menu_move_sound
:   lda pressed
    and #BUTTON_B
    beq :+
    jmp title_enter
:   lda pressed
    and #BUTTON_SELECT
    beq :+
    lda menu_choice
    sta confirm
    jsr menu_move_sound
    jsr confirm_question
    jmp @pointer
:   lda pressed
    and #BUTTON_A | BUTTON_START
    beq @pointer
    lda menu_choice
    sta save_slot
    jsr save_load
    lda #SFX_MENU_SELECT
    jsr sound_play
    lda save_world
    sta map_world
    lda save_level
    sta map_level
    jmp map_enter
@pointer:
    lda menu_choice
    asl a
    asl a
    adc #FILES_ROW
    ldx #2
    jmp pointer_at
.endproc

; Queues "Delete file n? A: Yes  B: No" on the question's row.
.proc confirm_question
    point_at confirm_text
    jsr vram_string
    lda confirm
    clc
    adc #1
    jsr format_byte
    ldx #>(NAMETABLE_0 + CONFIRM_ROW * 32 + 16)
    ldy #<(NAMETABLE_0 + CONFIRM_ROW * 32 + 16)
    lda #1
    jmp vram_number
.endproc

.segment "RODATA"
files_texts:
    text_at 3, 9, "Choose a file"
    text_at 24, 4, "A: Load   Select: Delete"
    text_at 26, 4, "B: Back"
    .byte 0
confirm_text:  text_at CONFIRM_ROW, 4, "Delete file  ? A: Yes  B: No"
confirm_clear: text_at CONFIRM_ROW, 4, "                            "
file_word:     .byte "File ", TEXT_END
new_game_word: .byte "New game", TEXT_END
stars_word:    .byte " stars, ", TEXT_END
complete_word: .byte "% complete", TEXT_END

.segment "ZEROPAGE"
menu_row: .res 1

.segment "CODE2"

; ---------------------------------------------------------------------------
; The world map: its 25 levels on a spiral (as the original's), each locked,
; open, cleared or starred. Left and Right pick a level, Up and Down a
; world, A plays, Select previews, Start shows the stats, B goes back.

MAP_INFO_ROW = 25

; The map's tiles (art/map.png).
MAP_TILE_DOT     = $01
MAP_NODE_LOCKED  = $02  ; 16x16 spots: locked, open, cleared, starred
MAP_NODE_OPEN    = $04
MAP_NODE_CLEARED = $06
MAP_NODE_STAR    = $08
MAP_MINI         = $20  ; + tile id: the preview's shared little pieces
MAP_MINI_EMPTY   = $3C
MAP_MINI_THINGS  = $40  ; + 8 per world: its thingies

.proc map_enter
    lda #SCREEN_MAP
    jsr screen_begin
    jsr count_stars
    lda #CHR_MAP
    sta chr_bg
    ; The world's backdrop.
    point_at map_palette
    jsr palette_load
    ldx map_world
    lda map_backdrop, x
    sta palette
    sta palette + 16
    ; Its node area in P0, the words in P2.
    ldx #8
    lda #%00000000
@nodes:
    sta attr_shadow, x
    inx
    cpx #48
    bne @nodes
    ; The title, the stars, the next world's need.
    lda #1
    ldx #2
    jsr ppu_at
    point_at world_word
    jsr ppu_text
    lda map_world
    clc
    adc #1
    jsr ppu_byte
    lda #1
    ldx #24
    jsr ppu_at
    lda #TILE_STAR
    sta PPUDATA
    lda #0
    sta PPUDATA
    lda star_count
    jsr ppu_byte
    jsr next_world_need
    bcc :+
    lda #2
    ldx #19
    jsr ppu_at
    point_at next_word
    jsr ppu_text
    lda s_temp + 3
    jsr ppu_byte
:   point_at map_help
    jsr ppu_strings
    jsr map_draw_path
    jsr map_draw_nodes
    lda #1
    sta map_info
    jsr screen_end
    jmp music_play_menu
.endproc

; Carry set, with s_temp + 3 the stars it needs, if a world after the
; file's last open one exists ("Next: n stars").
.proc next_world_need
    ldx #1
@world:
    cpx #WORLD_COUNT
    bcs @all_open
    stx s_count
    txa
    jsr world_unlocked
    ldx s_count
    bcc @closed
    inx
    bne @world
@closed:
    lda world_stars, x
    sta s_temp + 3
    sec
    rts
@all_open:
    clc
    rts
.endproc

; The dots between consecutive levels. Rendering must be off.
.proc map_draw_path
    ldx #0
@dot:
    cpx #MAP_PATH_COUNT
    bcs @done
    stx s_count
    lda map_path_row, x
    pha
    lda map_path_column, x
    tax
    pla
    jsr ppu_at
    lda #MAP_TILE_DOT
    sta PPUDATA
    ldx s_count
    inx
    bne @dot
@done:
    rts
.endproc

; Every level's node, by its state. Rendering must be off.
.proc map_draw_nodes
    ldx #0
@node:
    ldy map_world
    txa
    cmp world_size, y
    bcs @done
    stx menu_row
    jsr map_node_tiles
    ldx menu_row
    lda map_node_row, x
    pha
    lda map_node_column, x
    tax
    pla
    sta text_row
    stx text_column
    jsr text_address
    jsr ppu_cell
    ldx menu_row
    inx
    bne @node
@done:
    rts
.endproc

; cell_tiles for level X of the map's world: locked, open, cleared, starred.
.proc map_node_tiles
    ldy map_world
    txa
    clc
    adc world_first, y
    sta s_temp + 2
    jsr level_unlocked
    lda #MAP_NODE_LOCKED
    bcc @tiles
    lda s_temp + 2
    jsr level_starred
    lda #MAP_NODE_STAR
    bcs @tiles
    lda s_temp + 2
    jsr level_cleared
    lda #MAP_NODE_CLEARED
    bcs @tiles
    lda #MAP_NODE_OPEN
@tiles:
    sta cell_tiles
    clc
    adc #1
    sta cell_tiles + 1
    adc #15
    sta cell_tiles + 2
    adc #1
    sta cell_tiles + 3
    rts
.endproc

.proc map_update
    jsr sprites_clear
    lda pressed
    and #BUTTON_LEFT
    beq :+
    lda map_level
    beq :+
    dec map_level
    jsr map_moved
:   lda pressed
    and #BUTTON_RIGHT
    beq :+
    ldx map_world
    lda map_level
    clc
    adc #1
    cmp world_size, x
    bcs :+
    sta map_level
    jsr map_moved
:   lda pressed
    and #BUTTON_UP
    beq :+
    ldx map_world
    inx
    cpx #WORLD_COUNT
    bcs :+
    txa
    jsr world_unlocked
    bcc @locked_world
    inc map_world
    jmp map_new_world
:   lda pressed
    and #BUTTON_DOWN
    beq :+
    lda map_world
    beq :+
    dec map_world
    jmp map_new_world
:   lda pressed
    and #BUTTON_B
    beq :+
    jmp files_enter
:   lda pressed
    and #BUTTON_START
    beq :+
    jmp stats_enter
:   lda pressed
    and #BUTTON_SELECT
    beq :+
    jmp preview_enter
:   lda pressed
    and #BUTTON_A
    beq @info
    jsr map_selected
    jsr level_unlocked
    bcc @locked
    lda #SFX_MENU_SELECT
    jsr sound_play
    jmp intro_enter
@locked_world:
@locked:
    lda #SFX_BUZZ
    jsr sound_play
@info:
    jsr map_info_lines
    jmp map_cursor
.endproc

; A new world on the map: its first level selected.
.proc map_new_world
    lda #0
    sta map_level
    lda #SFX_MENU_SELECT
    jsr sound_play
    jmp map_enter
.endproc

.proc map_moved
    lda #1
    sta map_info
    jmp menu_move_sound
.endproc

; A = the selected level's number; also sets level_number and the file's
; map position.
.proc map_selected
    ldx map_world
    stx save_world
    lda map_level
    sta save_level
    clc
    adc world_first, x
    sta level_number
    rts
.endproc

; The selected level's lines under the map, if they changed: its name and
; state, its best time and its time to beat.
.proc map_info_lines
    lda map_info
    bne :+
    rts
:   lda vram_budget
    cmp #COST_TEXT + 2 * 28
    bcs :+
    rts
:   lda text_length
    cmp #TEXT_MAX - (3 + 28) + 1
    bcc :+
    rts
:   lda #0
    sta map_info
    jsr map_selected
    jsr level_place
    ; "Level w-l", or "Locked".
    ldx #27
    lda #0
@clear:
    sta info_text, x
    dex
    bpl @clear
    ldx #0
    lda level_number
    jsr level_unlocked
    bcs @open
    ldy #0
@locked:
    lda locked_word, y
    cmp #TEXT_END
    bne :+
    jmp @queue
:   sta info_text, x
    inx
    iny
    bne @locked
@open:
    ldy #0
:   lda level_word, y
    cmp #TEXT_END
    beq :+
    sta info_text, x
    inx
    iny
    bne :-
:   lda level_world
    clc
    adc #1
    jsr info_number
    lda #TILE_MINUS
    sta info_text, x
    inx
    lda level_in_world
    clc
    adc #1
    jsr info_number
    ; "  Best 23s" when cleared.
    inx
    inx
    lda level_number
    jsr level_cleared
    bcc @ttb
    ldy #0
:   lda best_word, y
    cmp #TEXT_END
    beq :+
    sta info_text, x
    inx
    iny
    bne :-
:   ldy #0
    lda (pointer), y    ; level_cleared left pointer on the best time
    sta number
    iny
    lda (pointer), y
    sta number + 1
    lda #0
    sta number + 2
    jsr info_decimal
    lda #'s'
    sta info_text, x
    inx
@ttb:
    ; "  To beat 45s".
    inx
    inx
    ldy #0
:   lda ttb_word, y
    cmp #TEXT_END
    beq :+
    sta info_text, x
    inx
    iny
    bne :-
:   ldy level_number
    lda level_ttb_lo, y
    sta number
    lda level_ttb_hi, y
    sta number + 1
    lda #0
    sta number + 2
    jsr info_decimal
    lda #'s'
    sta info_text, x
@queue:
    ldx #>(NAMETABLE_0 + MAP_INFO_ROW * 32 + 2)
    ldy #<(NAMETABLE_0 + MAP_INFO_ROW * 32 + 2)
    lda #28
    jsr vram_begin
    ldy #0
:   lda info_text, y
    sta text_queue, x
    inx
    iny
    cpy #28
    bne :-
    rts
.endproc

; Appends A (0-255) in decimal to info_text at X. Keeps X past it.
.proc info_number
    stx s_temp + 3
    jsr format_byte
    jmp info_copy
.endproc

; Appends `number` in decimal to info_text at X.
.proc info_decimal
    stx s_temp + 3
    jsr format_number
.endproc
; Copies number_text to info_text at s_temp + 3; X ends past it.
.proc info_copy
    ldx s_temp + 3
    ldy #0
@digit:
    cpy number_length
    bcs @done
    lda number_text, y
    sta info_text, x
    inx
    iny
    bne @digit
@done:
    rts
.endproc

; The cursor's corners around the selected node.
.proc map_cursor
    lda #0
    sta sprite_attr
    ldx map_level
    lda map_node_column, x
    asl a
    asl a
    asl a
    sec
    sbc #2
    tax
    ldy map_level
    lda map_node_row, y
    asl a
    asl a
    asl a
    sec
    sbc #2
    tay
    lda #SPR_CURSOR
    jsr sprite_add
    txa
    clc
    adc #12
    tax
    lda #SPR_CURSOR + 1
    jsr sprite_add
    tya
    clc
    adc #12
    tay
    lda #SPR_CURSOR + 3
    jsr sprite_add
    txa
    sec
    sbc #12
    tax
    lda #SPR_CURSOR + 2
    jmp sprite_add
.endproc

.segment "RODATA"
world_word:  .byte "World ", TEXT_END
next_word:   .byte "Next: ", TEXT_END
level_word:  .byte "Level ", TEXT_END
locked_word: .byte "Locked", TEXT_END
best_word:   .byte "Best ", TEXT_END
ttb_word:    .byte "To beat ", TEXT_END
map_help:
    text_at 27, 2, "A Play  Select Preview"
    text_at 28, 2, "Start Stats  Up/Down World"
    .byte 0
; Each world's backdrop: grass, sea, garden, space, desert, night.
map_backdrop: .byte $1A, $01, $19, $02, $17, $03
; Map: P0 the nodes and path (white, yellow, grey); P2 the words; P3 the
; preview's little pieces (yellow thingies, red enemies, grey blocks).
map_palette:
    .byte $0F, $30, $27, $10,  $0F, $16, $30, $27,  $0F, $16, $30, $27,  $0F, $27, $16, $10
    .byte $0F, $30, $16, $12,  $0F, $00, $10, $30,  $0F, $30, $27, $2A,  $0F, $30, $16, $27

.segment "BSS"
info_text: .res 28

.segment "CODE2"

; ---------------------------------------------------------------------------
; A level's preview, on nametable 1: its board in little pieces, with its
; best time and time to beat. Any button goes back to the map.

PREVIEW_ROW    = 7      ; the board's first row and column
PREVIEW_COLUMN = 9

.proc preview_enter
    jsr rendering_off
    lda #SCREEN_PREVIEW
    sta screen
    jsr map_selected
    jsr level_load      ; the board, into `board`
    ldx #>NAMETABLE_1
    ldy #<NAMETABLE_1
    jsr ppu_address
    lda #0
    ldx #0
    jsr ppu_fill
    jsr ppu_fill
    jsr ppu_fill
    ldx #192
    jsr ppu_fill
    ; Attributes: the board's area P3, the words P2.
    ldx #0
@attribute:
    lda #%10101010
    cpx #8
    bcc :+
    cpx #48
    bcs :+
    lda preview_attribute_row - 8, x
:   sta PPUDATA
    inx
    cpx #64
    bne @attribute
    ; The frame and the board.
    jsr preview_board
    point_at preview_texts
    jsr ppu_strings
    lda #CTRL_NAMETABLE_1
    sta scroll_nametable
    jsr sprites_clear
    jmp rendering_on
.endproc

.segment "RODATA"
; Attribute bytes of rows 4-23 (the preview's 16-pixel areas): P3 over
; columns 8-23, where the board and its frame are; P2 elsewhere.
preview_attribute_row:
.repeat 40, i
    .if (i .mod 8) >= 2 && (i .mod 8) < 6
        .byte %11111111
    .else
        .byte %10101010
    .endif
.endrepeat

.segment "CODE2"

; Draws the frame and the 13x13 little pieces on nametable 1.
.proc preview_board
    lda #PREVIEW_ROW - 1
    sta text_row
    jsr preview_row_address
    jsr ppu_address
    lda #FRAME_TOP_LEFT
    sta PPUDATA
    lda #FRAME_TOP
    ldx #GRID
    jsr ppu_fill
    lda #FRAME_TOP_RIGHT
    sta PPUDATA
    ldy #0              ; the cell
@row:
    sty s_idx
    jsr preview_row_address
    inc text_row
    jsr ppu_address_next
    lda #FRAME_LEFT
    sta PPUDATA
    ldy s_idx
    ldx #GRID
@cell:
    lda board, y
    jsr mini_tile
@put:
    sta PPUDATA
    iny
    dex
    bne @cell
    lda #FRAME_RIGHT
    sta PPUDATA
    cpy #CELLS
    bne @row
    jsr preview_row_address
    inc text_row
    jsr ppu_address_next
    lda #FRAME_BOTTOM_LEFT
    sta PPUDATA
    lda #FRAME_BOTTOM
    ldx #GRID
    jsr ppu_fill
    lda #FRAME_BOTTOM_RIGHT
    sta PPUDATA
    rts
.endproc

; The preview's tile for tile id A: the world's own thingies, the shared
; pieces, or a dot for an empty cell. Keeps X and Y.
.proc mini_tile
    cmp #T_EMPTY
    beq @empty
    cmp #T_THING1
    bcc @shared
    cmp #T_THING1 + 6
    bcs @shared
    sta s_temp
    lda map_world
    asl a
    asl a
    asl a
    adc s_temp
    adc #MAP_MINI_THINGS - T_THING1
    rts
@shared:
    clc
    adc #MAP_MINI
    rts
@empty:
    lda #MAP_MINI_EMPTY
    rts
.endproc

; X (high), Y (low) = nametable 1's address of row text_row, column
; PREVIEW_COLUMN - 1.
.proc preview_row_address
    lda #PREVIEW_COLUMN - 1
    sta text_column
    jsr text_address
    txa
    clc
    adc #>(NAMETABLE_1 - NAMETABLE_0)
    tax
    rts
.endproc

; ppu_address for the row after text_row's (preview_row_address's, before
; text_row moved on).
.proc ppu_address_next
    tya
    clc
    adc #32
    tay
    txa
    adc #0
    tax
    jmp ppu_address
.endproc

.proc preview_update
    jsr sprites_clear
    lda pressed
    and #BUTTON_A | BUTTON_B | BUTTON_START | BUTTON_SELECT
    beq @done
    lda #0
    sta scroll_nametable
    lda #SCREEN_MAP
    sta screen
@done:
    rts
.endproc

.segment "RODATA"
preview_texts:
    text_on_1 3, 11, "Level preview"
    text_on_1 26, 9, "Any button: back"
    .byte 0

.segment "CODE2"

; ---------------------------------------------------------------------------
; Level intro: the level's name, its time to beat and its tutorial message.
; A plays it, B goes back to the map.

INTRO_TEXT_ROW = 7

.proc intro_enter
    lda #SCREEN_INTRO
    jsr screen_begin
    jsr level_load
    lda #2
    ldx #11
    jsr ppu_at
    point_at level_word
    jsr ppu_text
    jsr ppu_level_name
    lda #4
    ldx #6
    jsr ppu_at
    point_at intro_ttb_word
    jsr ppu_text
    lda time_to_beat
    ldx time_to_beat + 1
    jsr ppu_word
    point_at seconds_word
    jsr ppu_text
    ; The message, line by line, from its bank.
    lda text_bank
    jsr bank_data
    lda text_pointer
    sta pointer
    lda text_pointer + 1
    sta pointer + 1
    lda #INTRO_TEXT_ROW
    sta menu_row
@line:
    lda menu_row
    ldx #2
    jsr ppu_at
    ldy #0
@char:
    lda (pointer), y
    iny
    cmp #LINE_END
    beq @end_line
    cmp #TEXT_END
    beq @done
    sta PPUDATA
    jmp @char
@end_line:
    tya
    clc
    adc pointer
    sta pointer
    bcc :+
    inc pointer + 1
:   inc menu_row
    jmp @line
@done:
    point_at intro_help
    jsr ppu_strings
    jmp screen_end
.endproc

.proc intro_update
    lda pressed
    and #BUTTON_A | BUTTON_START
    beq :+
    lda #SCREEN_PLAY
    sta screen
    lda #SFX_MENU_SELECT
    jsr sound_play
    jmp play_enter
:   lda pressed
    and #BUTTON_B
    beq @done
    jmp map_enter
@done:
    rts
.endproc

.segment "RODATA"
intro_ttb_word: .byte "Time to beat: ", TEXT_END
seconds_word:   .byte " seconds", TEXT_END
intro_help:
    text_at 27, 6, "A: Play    B: Back"
    .byte 0

.segment "CODE2"

; The play screen's frame: the sim and its drawing.
.proc play_screen
    jsr play_update
    lda screen
    cmp #SCREEN_PLAY
    bne @left           ; a pause menu or the end took us elsewhere
    ; A tick that looked for combos leaves no time for the rest: the
    ; picture catches up next frame.
    lda heavy_tick
    bne @animate
    jsr draw_cells
    jsr hud_repaint_step
    jsr hud_update
    jsr play_sprites
    jsr rng_refill      ; an item drawn ahead, in the frame's spare time
@animate:
    ; The enemies' other frame, half a second at a time.
    lda frame_count
    and #%00100000
    beq :+
    lda #2
:   clc
    adc chr_pieces
    sta chr_bg
@left:
    rts
.endproc

; ---------------------------------------------------------------------------
; Result: the level won or lost, its time, the best and the star. A goes on
; to the map (on a win, at the next level), B tries it again.

.proc result_enter
    ; The best before this level, then the level into the file.
    jsr best_pointer
    ldy #0
    lda (pointer), y
    sta result_best
    iny
    lda (pointer), y
    sta result_best + 1
    lda #0
    sta result_won
    sta result_star
    lda status
    cmp #STATUS_WON
    bne @recorded
    inc result_won
    lda time_to_beat    ; the star: seconds within the time to beat
    cmp seconds
    lda time_to_beat + 1
    sbc seconds + 1
    bcc @recorded
    inc result_star
@recorded:
    jsr record_result

    lda #SCREEN_RESULT
    jsr screen_begin
    lda #3
    ldx #11
    jsr ppu_at
    point_at level_word
    jsr ppu_text
    jsr ppu_level_name
    lda #6
    ldx #11
    jsr ppu_at
    point_at defeat_word
    lda result_won
    beq :+
    point_at complete_result_word
:   jsr ppu_text
    lda #10
    ldx #8
    jsr ppu_at
    point_at time_word
    jsr ppu_text
    lda seconds
    ldx seconds + 1
    jsr ppu_word
    lda #'s'
    sta PPUDATA
    lda #12
    ldx #8
    jsr ppu_at
    point_at to_beat_word
    jsr ppu_text
    lda time_to_beat
    ldx time_to_beat + 1
    jsr ppu_word
    lda #'s'
    sta PPUDATA
    lda result_best
    ora result_best + 1
    beq :+
    lda #14
    ldx #8
    jsr ppu_at
    point_at old_best_word
    jsr ppu_text
    lda result_best
    ldx result_best + 1
    jsr ppu_word
    lda #'s'
    sta PPUDATA
:   lda result_star
    beq :+
    lda #17
    ldx #7
    jsr ppu_at
    lda #TILE_STAR
    sta PPUDATA
    point_at star_won_word
    jsr ppu_text
:   lda #20
    ldx #8
    jsr ppu_at
    point_at record_word
    jsr ppu_text
    ldx #save_wins - save
    jsr ppu_counter
    lda #TILE_MINUS
    sta PPUDATA
    ldx #save_losses - save
    jsr ppu_counter
    point_at result_help
    jsr ppu_strings
    jmp screen_end
.endproc

.proc result_update
    lda pressed
    and #BUTTON_B
    beq :+
    lda #SCREEN_PLAY
    sta screen
    jmp play_enter
:   lda pressed
    and #BUTTON_A | BUTTON_START
    beq @done
    lda result_won
    beq @map
    ; On to the next level of the world, or the next world's first if open.
    ldx map_world
    lda map_level
    clc
    adc #1
    cmp world_size, x
    bcc @next
    inx
    cpx #WORLD_COUNT
    bcs @map
    stx s_count
    txa
    jsr count_stars_then_unlocked
    bcc @map
    lda s_count
    sta map_world
    lda #0
@next:
    sta map_level
@map:
    jmp map_enter
@done:
    rts
.endproc

; Carry set if world A is open, with the stars counted first.
.proc count_stars_then_unlocked
    pha
    jsr count_stars
    pla
    jmp world_unlocked
.endproc

.segment "RODATA"
complete_result_word: .byte "Complete!", TEXT_END
defeat_word:   .byte "Defeated!", TEXT_END
time_word:     .byte "Your time: ", TEXT_END
to_beat_word:  .byte "To beat:   ", TEXT_END
old_best_word: .byte "Best was:  ", TEXT_END
star_won_word: .byte " You earned a star!", TEXT_END
record_word:   .byte "Record: ", TEXT_END
result_help:
    text_at 25, 4, "A: Continue    B: Retry"
    .byte 0

.segment "CODE2"

; ---------------------------------------------------------------------------
; Stats of the file in play (the original's stats screen). Any button
; goes back to the map.

.proc stats_enter
    lda #SCREEN_STATS
    jsr screen_begin
    jsr count_stars
    lda #3
    ldx #9
    jsr ppu_at
    point_at stats_word
    jsr ppu_text
    lda save_slot
    clc
    adc #1
    jsr ppu_byte
    ; Record: W-L (file 3 keeps the original's joke).
    lda #6
    ldx #3
    jsr ppu_at
    point_at record_word
    jsr ppu_text
    lda save_slot
    cmp #2
    bne :+
    point_at chicken_word
    jsr ppu_text
    jmp @percent
:   ldx #save_wins - save
    jsr ppu_counter
    lda #TILE_MINUS
    sta PPUDATA
    ldx #save_losses - save
    jsr ppu_counter
@percent:
    lda #8
    ldx #3
    jsr ppu_at
    point_at win_percent_word
    jsr ppu_text
    jsr win_percent
    bcc :+
    jsr ppu_decimal
    lda #'%'
    sta PPUDATA
    jmp :++
:   jsr ppu_na
:   lda #10
    ldx #3
    jsr ppu_at
    point_at stars_title
    jsr ppu_text
    lda star_count
    jsr ppu_byte
    jsr stats_time
    ; Averages.
    lda #14
    ldx #3
    jsr ppu_at
    point_at average_word
    jsr ppu_text
    ldx #save_pieces - save
    ldy #save_combos - save
    jsr ppu_ratio
    lda #16
    ldx #3
    jsr ppu_at
    point_at shots_per_word
    jsr ppu_text
    ldx #save_shots - save
    ldy #save_combos - save
    jsr ppu_ratio
    lda #18
    ldx #3
    jsr ppu_at
    point_at shots_word
    jsr ppu_text
    ldx #save_shots - save
    jsr ppu_counter
    lda #20
    ldx #3
    jsr ppu_at
    point_at rating_word
    jsr ppu_text
    jsr sl_rating
    point_at stats_help
    jsr ppu_strings
    jmp screen_end
.endproc

.proc stats_update
    jsr any_button
    bcc @done
    jmp map_enter
@done:
    rts
.endproc

; Writes "N/A" at the PPU address set.
.proc ppu_na
    point_at na_word
    jmp ppu_text
.endproc

; Time played: "Hh Mm Ss".
.proc stats_time
    lda #12
    ldx #3
    jsr ppu_at
    point_at time_played_word
    jsr ppu_text
    ldx #2
@copy:
    lda save_seconds, x
    sta long_n, x
    dex
    bpl @copy
    lda #0
    sta long_n + 3
    lda #<3600
    sta long_d
    lda #>3600
    sta long_d + 1
    lda #0
    sta long_d + 2
    sta long_d + 3
    jsr div32           ; hours, and seconds within the hour
    jsr long_to_number
    jsr ppu_decimal
    lda #'h'
    sta PPUDATA
    lda #0
    sta PPUDATA
    lda long_r
    sta dividend
    lda long_r + 1
    sta dividend + 1
    lda #0
    sta dividend + 2
    lda #60
    sta divisor
    lda #0
    sta divisor + 1
    jsr div24
    lda dividend
    jsr ppu_byte
    lda #'m'
    sta PPUDATA
    lda #0
    sta PPUDATA
    lda remainder
    jsr ppu_byte
    lda #'s'
    sta PPUDATA
    rts
.endproc

; number = long_n's low 24 bits.
.proc long_to_number
    lda long_n
    sta number
    lda long_n + 1
    sta number + 1
    lda long_n + 2
    sta number + 2
    rts
.endproc

; number = the win percentage, 100 wins / (wins + losses); carry clear if
; no game has been played.
.proc win_percent
    lda save_wins
    clc
    adc save_losses
    sta long_d
    lda save_wins + 1
    adc save_losses + 1
    sta long_d + 1
    lda save_wins + 2
    adc save_losses + 2
    sta long_d + 2
    lda #0
    adc #0
    sta long_d + 3
    lda long_d
    ora long_d + 1
    ora long_d + 2
    ora long_d + 3
    beq @none
    ldx #2
@copy:
    lda save_wins, x
    sta long_n, x
    dex
    bpl @copy
    lda #0
    sta long_n + 3
    lda #100
    jsr mul32x8
    jsr div32
    jsr long_to_number
    sec
    rts
@none:
    clc
    rts
.endproc

; Writes counter X / counter Y (both offsets into `save`) to three decimals,
; rounded half up as toFixed(3) rounds, or N/A if counter Y is 0.
.proc ppu_ratio
    jsr ratio_setup
    bcs :+
    jmp ppu_na
:   jsr div32
    lda long_n          ; the whole part
    sta ratio_whole
    lda long_n + 1
    sta ratio_whole + 1
    lda long_n + 2
    sta ratio_whole + 2
    ; Three decimals, as a number 0-999, then the fourth decides.
    lda #0
    sta ratio_fraction
    sta ratio_fraction + 1
    lda #3
    sta s_count
@digit:
    lda ratio_fraction  ; fraction = fraction * 10 + the next digit
    sta factor
    lda ratio_fraction + 1
    sta factor + 1
    lda #10
    jsr mul16x8
    jsr next_decimal
    clc
    adc product
    sta ratio_fraction
    lda product + 1
    adc #0
    sta ratio_fraction + 1
    dec s_count
    bne @digit
    jsr remainder_half
    bcc @print
    inc ratio_fraction  ; up, and past .999 into the whole part
    bne :+
    inc ratio_fraction + 1
:   lda ratio_fraction
    cmp #<1000
    bne @print
    lda ratio_fraction + 1
    cmp #>1000
    bne @print
    lda #0
    sta ratio_fraction
    sta ratio_fraction + 1
    inc ratio_whole
    bne @print
    inc ratio_whole + 1
    bne @print
    inc ratio_whole + 2
@print:
    lda ratio_whole
    sta number
    lda ratio_whole + 1
    sta number + 1
    lda ratio_whole + 2
    sta number + 2
    jsr ppu_decimal
    lda #'.'
    sta PPUDATA
    ; The fraction with its leading zeros.
    lda ratio_fraction
    sta number
    lda ratio_fraction + 1
    sta number + 1
    lda #0
    sta number + 2
    jsr format_number
    lda #3
    sec
    sbc number_length
    tax
    beq @digits
    lda #TILE_DIGIT_0
:   sta PPUDATA
    dex
    bne :-
@digits:
    lda number_length
    jmp ppu_number
.endproc

; Carry set if twice the remainder of the last division is at least its
; divisor: the rest of the number is a half or more.
.proc remainder_half
    lda long_r
    asl a
    sta s_temp
    lda long_r + 1
    rol a
    sta s_temp + 1
    lda long_r + 2
    rol a
    sta s_temp + 2
    lda long_r + 3
    rol a
    sta s_temp + 3
    bcs @done           ; past 32 bits: more than any divisor
    lda s_temp
    cmp long_d
    lda s_temp + 1
    sbc long_d + 1
    lda s_temp + 2
    sbc long_d + 2
    lda s_temp + 3
    sbc long_d + 3
@done:
    rts
.endproc

; long_n = counter X, long_d = counter Y; carry clear if counter Y is 0.
.proc ratio_setup
    lda save, x
    sta long_n
    lda save + 1, x
    sta long_n + 1
    lda save + 2, x
    sta long_n + 2
    lda #0
    sta long_n + 3
    sta long_d + 3
    lda save, y
    sta long_d
    lda save + 1, y
    sta long_d + 1
    lda save + 2, y
    sta long_d + 2
    ora long_d + 1
    ora long_d
    cmp #1
    rts
.endproc

; The next decimal digit of the division div32 last did (its remainder
; times ten, over the same divisor), in A; the remainder moves on.
.proc next_decimal
    ldx #3
@copy:
    lda long_r, x
    sta long_n, x
    dex
    bpl @copy
    lda #10
    jsr mul32x8
    jsr div32
    lda long_n
    rts
.endproc

; sl_term = long_n / long_d in units of 10^-7, rounded down (32 bits:
; ratios up to 429).
.proc ratio_e7
    jsr div32           ; the whole part...
    ldx #3
@whole:
    lda long_n, x
    sta sl_term, x
    dex
    bpl @whole
    lda #7
    sta s_count
@digit:
    ; ...then sl_term = sl_term * 10 + each next digit.
    jsr term_times_ten
    jsr next_decimal
    clc
    adc sl_term
    sta sl_term
    bcc :+
    inc sl_term + 1
    bne :+
    inc sl_term + 2
    bne :+
    inc sl_term + 3
:   dec s_count
    bne @digit
    rts
.endproc

; sl_term *= 10: eight times it plus twice it.
.proc term_times_ten
    asl sl_term
    rol sl_term + 1
    rol sl_term + 2
    rol sl_term + 3
    ldx #3
@copy:
    lda sl_term, x
    sta s_temp, x
    dex
    bpl @copy
    asl sl_term
    rol sl_term + 1
    rol sl_term + 2
    rol sl_term + 3
    asl sl_term
    rol sl_term + 1
    rol sl_term + 2
    rol sl_term + 3
    clc
    ldx #0
@add:
    lda sl_term, x
    adc s_temp, x
    sta sl_term, x
    inx
    txa
    eor #4
    bne @add
    rts
.endproc

; The SL Rating (computeStats, after the original): 100/6 (a + b + c + d),
; each term kept to 0-2.375, with
;   a = (win% - 30) * 0.04
;   b = (combos / shots - 0.3) * 5.9375
;   c = (pieces / combos - 3) * 11.875
;   d = stars / min(150, reached) * 2.375
; worked in units of 10^-7, shown rounded to a tenth; N/A until a game has
; been played, a shot fired and a combo made.
.proc sl_rating
    jsr win_percent     ; (carry clear: no game played)
    bcc @none
    lda number
    sta rating_percent
    ldx #save_combos - save
    ldy #save_shots - save
    jsr ratio_setup     ; (carry clear: no shot fired)
    bcc @none
    lda save_combos
    ora save_combos + 1
    ora save_combos + 2
    bne @rated
@none:
    jmp ppu_na
@rated:
    lda #0
    ldx #3
@clear:
    sta sl_sum, x
    dex
    bpl @clear
    ; a: (win% - 30) * 400000.
    lda rating_percent
    sec
    sbc #30
    bcc @b
    sta long_n
    lda #0
    sta long_n + 1
    sta long_n + 2
    sta long_n + 3
    jsr scale_term_by_400000
    jsr add_term
@b:
    ; b: (combos / shots in 10^-7 - 3000000) * 95 / 16.
    ldx #save_combos - save
    ldy #save_shots - save
    jsr ratio_setup
    jsr ratio_e7
    ldx #TERM_B
    jsr term_minus
    bcc @c
    lda #95
    jsr scale_term
    jsr add_term
@c:
    ; c: (pieces / combos in 10^-7 - 30000000) * 190 / 16.
    ldx #save_pieces - save
    ldy #save_combos - save
    jsr ratio_setup
    jsr ratio_e7
    ldx #TERM_C
    jsr term_minus
    bcc @d
    lda #190
    jsr scale_term
    jsr add_term
@d:
    ; d: stars / min(150, reached) in 10^-7 * 38 / 16.
    jsr reached_less_one
    clc
    adc #1
    sta long_d
    lda factor + 1
    adc #0
    sta long_d + 1
    lda #0
    sta long_d + 2
    sta long_d + 3
    lda long_d + 1
    bne @cap
    lda long_d
    cmp #150
    bcc :+
@cap:
    lda #150
    sta long_d
    lda #0
    sta long_d + 1
:   lda star_count
    sta long_n
    lda #0
    sta long_n + 1
    sta long_n + 2
    sta long_n + 3
    jsr ratio_e7
    ldx #3
@term:
    lda sl_term, x
    sta long_n, x
    dex
    bpl @term
    lda #38
    jsr scale_term
    jsr add_term
    ; The rating in tenths: sum / 60000, rounded half up.
    ldx #3
@copy:
    lda sl_sum, x
    sta long_n, x
    dex
    bpl @copy
    lda #<60000
    sta long_d
    lda #>60000
    sta long_d + 1
    lda #^60000
    sta long_d + 2
    lda #0
    sta long_d + 3
    jsr div32
    jsr remainder_half
    bcc :+
    inc long_n
    bne :+
    inc long_n + 1
:   lda long_n          ; whole and tenths
    sta dividend
    lda long_n + 1
    sta dividend + 1
    lda #0
    sta dividend + 2
    lda #10
    sta divisor
    lda #0
    sta divisor + 1
    jsr div24
    lda dividend
    ldx dividend + 1
    jsr ppu_word
    lda #'.'
    sta PPUDATA
    lda remainder
    clc
    adc #TILE_DIGIT_0
    sta PPUDATA
    rts
.endproc

; long_n = sl_term less the threshold at offset X of term_thresholds. Carry
; clear if that is below zero (the term is 0).
.proc term_minus
    sec
    lda sl_term
    sbc term_thresholds, x
    sta long_n
    lda sl_term + 1
    sbc term_thresholds + 1, x
    sta long_n + 1
    lda sl_term + 2
    sbc term_thresholds + 2, x
    sta long_n + 2
    lda sl_term + 3
    sbc term_thresholds + 3, x
    sta long_n + 3
    rts
.endproc

.segment "RODATA"
; The ratios terms b and c start from, in units of 10^-7: 0.3 and 3.
TERM_B = 0
TERM_C = 4
term_thresholds: .dword 3000000, 30000000

.segment "CODE2"

; long_n *= 400000 (term a: percentage points, 0.04 each, in units of
; 10^-7), as 250 * 200 * 8.
.proc scale_term_by_400000
    lda #250
    jsr mul32x8
    lda #200
    jsr mul32x8
    ldx #3
@double:
    asl long_n
    rol long_n + 1
    rol long_n + 2
    rol long_n + 3
    dex
    bne @double
    rts
.endproc

; long_n = long_n * A / 16, or past the cap when long_n is 2^24 or more
; (A is at least 38, so the term is capped anyway; and below that the
; product fits 32 bits).
.proc scale_term
    ldx long_n + 3
    beq :+
    ldx #$FF            ; huge: add_term caps it
    stx long_n + 3
    rts
:   jsr mul32x8
    ldx #4
@shift:
    lsr long_n + 3
    ror long_n + 2
    ror long_n + 1
    ror long_n
    dex
    bne @shift
    rts
.endproc

; Adds long_n, capped at 23750000 (2.375 in 10^-7), to sl_sum.
.proc add_term
    lda long_n
    cmp #<23750000
    lda long_n + 1
    sbc #>23750000
    lda long_n + 2
    sbc #^23750000
    lda long_n + 3
    sbc #(23750000 >> 24)
    bcc :+
    lda #<23750000
    sta long_n
    lda #>23750000
    sta long_n + 1
    lda #^23750000
    sta long_n + 2
    lda #(23750000 >> 24)
    sta long_n + 3
:   clc
    ldx #0
@add:
    lda sl_sum, x
    adc long_n, x
    sta sl_sum, x
    inx
    txa
    eor #4
    bne @add
    rts
.endproc

.segment "BSS"
sl_term: .res 4
sl_sum:  .res 4
ratio_whole:    .res 3
ratio_fraction: .res 2
rating_percent: .res 1

.segment "RODATA"
stats_word:       .byte "Stats: File ", TEXT_END
chicken_word:     .byte "I HATE CHICKEN", TEXT_END
win_percent_word: .byte "Win percentage: ", TEXT_END
stars_title:      .byte "Stars: ", TEXT_END
time_played_word: .byte "Time played: ", TEXT_END
average_word:     .byte "Average combo: ", TEXT_END
shots_per_word:   .byte "Shots per combo: ", TEXT_END
shots_word:       .byte "Shots: ", TEXT_END
rating_word:      .byte "SL Rating: ", TEXT_END
na_word:          .byte "N/A", TEXT_END
stats_help:
    text_at 26, 6, "Any button: back"
    .byte 0
