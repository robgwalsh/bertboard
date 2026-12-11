; The screens, as in the original: the menu, the hero's summoning, play,
; death, the statistics and the about page. Each has an update routine, run
; once a frame, and a sprite routine; a screen changes by setting `screen`
; (and drawing what it needs first).

SCREEN_MENU   = 0
SCREEN_SUMMON = 1
SCREEN_PLAY   = 2
SCREEN_DEATH  = 3
SCREEN_STATS  = 4
SCREEN_ABOUT  = 5

; The grid's speed: its lines slide 25.6 pixels a second at the horizon
; (the original: a tenth of the screen's width), which is 1.05 of a bar
; spacing's 64 phases a frame (8.8).
GRID_SPEED = 269
; The sky drifts through a cosine every 12.6 seconds (the original's
; cos(t / 2)): 256 steps in 754 frames (8.8).
SKY_SPEED  = 87
; Frames the grid takes to slide away or back (the original: 300 ms).
GRID_SLIDE = 8          ; lines a frame: 16 frames

.segment "ZEROPAGE"
screen:      .res 1
phase:       .res 1     ; the screen's current step
phase_timer: .res 1     ; frames into it
job:         .res 1     ; rows written so far by a multi-frame drawing job
menu_choice: .res 1
sky_angle:   .res 2     ; 8.8
beam_y:      .res 1     ; the summoning beam's bottom line

.segment "CODE"

; Runs the current screen's frame, after moving the background along.
.proc screen_update
    jsr background_update
    ldx screen
    lda update_high, x
    pha
    lda update_low, x
    pha
    rts
.endproc

; Adds the current screen's sprites.
.proc screen_sprites
    ldx screen
    lda sprites_high, x
    pha
    lda sprites_low, x
    pha
    rts
.endproc

; The grid's lines slide, and the sky drifts, on every screen.
.proc background_update
    clc
    lda grid_phase
    adc #<GRID_SPEED
    sta grid_phase
    lda grid_phase + 1
    adc #>GRID_SPEED
    and #PHASES - 1
    sta grid_phase + 1
    clc
    lda sky_angle
    adc #<SKY_SPEED
    sta sky_angle
    lda sky_angle + 1
    adc #>SKY_SPEED
    sta sky_angle + 1
    ; sway = (127 - cos) / 16: 0 to 15 pixels
    clc
    adc #64
    tax
    lda #127
    sec
    sbc sine, x
    lsr a
    lsr a
    lsr a
    lsr a
    sta sky_sway
    rts
.endproc

; ---------------------------------------------------------------------------
; Layouts, drawn with rendering off

; Draws nametable 1 (the sky, and the right of the templates) and
; nametable 0 from row 12 down (the templates), with their attributes.
.proc draw_world
    ; Nametable 1's sky: rows 0-11.
    ldx #>NAMETABLE_1
    ldy #<NAMETABLE_1
    jsr ppu_address
    lda #0
@sky:
    pha
    jsr star_row
    ldx #0
:
    lda row_buffer, x
    sta PPUDATA
    inx
    cpx #32
    bne :-
    pla
    clc
    adc #1
    cmp #TEMPLATE_ROW
    bne @sky
    ; The templates' right ends, then blank to the row's end.
    lda #0
@right:
    pha
    jsr template_build
    ldx #32
:
    lda template_tiles, x
    sta PPUDATA
    inx
    cpx #TEMPLATE_WIDTH
    bne :-
    lda #0
    ldx #64 - TEMPLATE_WIDTH
    jsr ppu_fill
    pla
    clc
    adc #1
    cmp #TEMPLATES
    bne @right
    lda #0              ; row 29
    ldx #32
    jsr ppu_fill
    ; Attributes: the sky (rows 0-11) palette 0, the templates palette 1.
    lda #0
    ldx #3 * 8
    jsr ppu_fill
    lda #$55
    ldx #5 * 8
    jsr ppu_fill

    ; Nametable 0's templates, row 29 and attributes from row 12.
    lda #0
    jsr template_address
    jsr ppu_address
    lda #0
@left:
    pha
    jsr template_build
    ldx #0
:
    lda template_tiles, x
    sta PPUDATA
    inx
    cpx #32
    bne :-
    pla
    clc
    adc #1
    cmp #TEMPLATES
    bne @left
    lda #0
    ldx #32
    jsr ppu_fill
    ldx #>(NAMETABLE_0 + ATTRIBUTES + 3 * 8)
    ldy #<(NAMETABLE_0 + ATTRIBUTES + 3 * 8)
    jsr ppu_address
    lda #$55
    ldx #5 * 8
    jmp ppu_fill
.endproc

; Draws nametable 0's rows 0-11 for the menu: the logo, the three choices,
; and stars around them.
.proc draw_menu_top
    lda #0
@row:
    pha
    jsr menu_build_row
    pla
    pha
    jsr ppu_row_buffer
    pla
    clc
    adc #1
    cmp #TEMPLATE_ROW
    bne @row
    jsr menu_attributes
    ldx #>(NAMETABLE_0 + ATTRIBUTES)
    ldy #<(NAMETABLE_0 + ATTRIBUTES)
    jsr ppu_address
    ldx #0
:
    lda attribute_buffer, x
    sta PPUDATA
    inx
    cpx #3 * 8
    bne :-
    rts
.endproc

MENU_LOGO_ROW    = 1
MENU_LOGO_COLUMN = 5
MENU_CHOICE_ROWS = 7    ; and 9 and 11

; Builds the menu's row A in row_buffer.
.proc menu_build_row
    sta temp + 4
    jsr star_row
    lda temp + 4
    sec
    sbc #MENU_LOGO_ROW
    cmp logo_map + 1    ; the logo's height
    bcs @choices
    ; A row of the logo: its map row times its width.
    tax
    lda #0
    clc
:
    dex
    bmi :+
    adc logo_map
    jmp :-
:
    tax
    ldy #0
:
    lda logo_map + 2, x
    sta row_buffer + MENU_LOGO_COLUMN, y
    inx
    iny
    cpy logo_map
    bne :-
    rts
@choices:
    lda temp + 4
    sec
    sbc #MENU_CHOICE_ROWS
    bcc @done
    lsr a
    bcs @done           ; the rows between the choices keep their stars
    cmp #3
    bcs @done
    tax                 ; the choice
    lda #0              ; a clear row, then its text centred
    ldy #31
:
    sta row_buffer, y
    dey
    bpl :-
    lda choice_text_low, x
    sta pointer
    lda choice_text_high, x
    sta pointer + 1
    jmp centre_text
@done:
    rts
.endproc

; Copies the string at (pointer) into row_buffer, centred.
.proc centre_text
    ldy #0
:
    lda (pointer), y
    cmp #TEXT_END
    beq :+
    iny
    bne :-
:
    sty temp + 5        ; its length
    lda #32
    sec
    sbc temp + 5
    lsr a
    tax
    ldy #0
:
    cpy temp + 5
    beq @done
    lda (pointer), y
    sta row_buffer, x
    inx
    iny
    bne :-
@done:
    rts
.endproc

; Builds the menu's attribute rows 0-2 in attribute_buffer. The logo uses
; palette 3; the chosen choice palette 2 (white), the others palette 0.
; Row 1 holds the logo's bottom and the first choice; row 2 the second and
; third choices.
.proc menu_attributes
    ldx #0
    lda #$50            ; the first choice's quadrants (bottom), palette 1...
    ldy menu_choice
    beq :+
    lda #0
:
    asl a               ; ...doubled: palette 2
    sta temp
    lda #$05            ; the second's (top)
    cpy #1
    beq :+
    lda #0
:
    asl a
    sta temp + 1
    lda #$50            ; the third's (bottom)
    cpy #2
    beq :+
    lda #0
:
    asl a
    ora temp + 1
    sta temp + 1
@column:
    lda #$FF            ; row 0: the logo across columns 4-27
    cpx #0
    beq :+
    cpx #7
    bne :++
:
    lda #0
:
    sta attribute_buffer, x
    and #$0F            ; row 1: the logo's last rows on top...
    ora temp            ; ...and the first choice below
    sta attribute_buffer + 8, x
    lda temp + 1
    sta attribute_buffer + 16, x
    inx
    cpx #8
    bne @column
    rts
.endproc

; Draws nametable 0's rows 0-11 for play: the HUD, then stars (rows 3-11
; show only where the sky drifts into nametable 0's last columns).
.proc draw_game_top
    lda #0
@hud:
    pha
    jsr hud_draw_row
    pla
    clc
    adc #1
    cmp #3
    bne @hud
@stars:
    pha
    jsr star_row
    pla
    pha
    jsr ppu_row_buffer
    pla
    clc
    adc #1
    cmp #TEMPLATE_ROW
    bne @stars
    ldx #>(NAMETABLE_0 + ATTRIBUTES)
    ldy #<(NAMETABLE_0 + ATTRIBUTES)
    jsr ppu_address
    ldx #0
:
    lda hud_attributes, x
    sta PPUDATA
    inx
    cpx #8
    bne :-
    lda #0
    ldx #2 * 8
    jmp ppu_fill
.endproc

.segment "BSS"
attribute_buffer: .res 3 * 8

.segment "CODE"

; ---------------------------------------------------------------------------
; The menu

.proc menu_enter
    jsr rendering_off
    point_at menu_palette
    jsr palette_load
    lda #0
    sta backdrop
    lda #CHR_WORLD
    sta chr_bg
    lda #CHR_TITLE
    sta chr_bg + 1
    jsr draw_world
    jsr draw_menu_top
    lda #0
    sta grid_drop
    sta text_line
    jsr menu_return
    jmp rendering_on
.endproc

; Back to the menu from a page whose grid is back in place.
.proc menu_return
    lda #TOP_MENU
    sta top_mode
    lda #SCREEN_MENU
    sta screen
    lda #0
    sta phase           ; 1: the choice's attributes wait to be queued
    rts
.endproc

.proc menu_update
    lda pressed
    and #BUTTON_UP
    beq @not_up
    dec menu_choice
    bpl @moved
    lda #2
    sta menu_choice
    bne @moved
@not_up:
    lda pressed
    and #BUTTON_DOWN | BUTTON_SELECT
    beq @not_down
    inc menu_choice
    lda menu_choice
    cmp #3
    bcc @moved
    lda #0
    sta menu_choice
@moved:
    lda #SFX_MENU_MOVE
    jsr sound_play
    lda #1
    sta phase
@not_down:
    lda phase
    beq @choose
    ; The choice's highlight: attribute rows 1-2.
    jsr menu_attributes
    ldx #>(NAMETABLE_0 + ATTRIBUTES + 8)
    ldy #<(NAMETABLE_0 + ATTRIBUTES + 8)
    lda #16
    jsr vram_begin
    bcs @choose
    ldy #0
:
    lda attribute_buffer + 8, y
    sta vram_queue, x
    inx
    iny
    cpy #16
    bne :-
    lda #0
    sta phase
@choose:
    lda pressed
    and #BUTTON_A | BUTTON_START
    beq @done
    lda #SFX_MENU_SELECT
    jsr sound_play
    lda menu_choice
    beq @play
    cmp #1
    beq @stats
    jmp about_enter
@stats:
    jmp stats_enter
@play:
    jmp summon_from_menu
@done:
    rts
.endproc

.proc no_sprites
    rts
.endproc

; ---------------------------------------------------------------------------
; Summoning the hero: the logo fades (from the menu), a beam comes down,
; the hero fades in, and the beam goes back up.

SUMMON_FADE_TITLE = 0
SUMMON_BEAM_DOWN  = 1
SUMMON_FADE_HERO  = 2
SUMMON_BEAM_UP    = 3

BEAM_SPEED  = 24        ; lines a frame (the original: 6 screens a second)
BEAM_LEFT   = 120       ; two 8-pixel columns around the middle
FADE_FRAMES = 60        ; a second, in 4 steps

; A new game: nothing on the field, full health, no score.
.proc game_init
    jsr hero_reset
    jsr bullets_reset
    jsr enemies_reset
    jsr hearts_reset
    jsr popups_reset
    jsr stats_new_game
    lda #0
    sta hud_score_dirty
    sta hud_health_dirty
    sta grid_drop
    sta text_line
    sta job
    point_at summon_palette
    jmp palette_load
.endproc

.proc summon_from_menu
    jsr game_init
    lda #TOP_LOGO       ; the menu's choices go; the logo stays and fades
    sta top_mode
    lda #SUMMON_FADE_TITLE
    sta phase
    lda #0
    sta phase_timer
    lda #SCREEN_SUMMON
    sta screen
    rts
.endproc

; From the death screen, which has redrawn the play layout.
.proc summon_from_death
    jsr game_init
    lda #3              ; the HUD's rows and attributes are already drawn
    sta job
    jmp beam_start
.endproc

.proc beam_start
    lda #TOP_SKY        ; the HUD shows once the hero is here
    sta top_mode
    lda #CHR_TEXT
    sta chr_bg + 1
    lda #SUMMON_BEAM_DOWN
    sta phase
    lda #0
    sta beam_y
    lda #SCREEN_SUMMON
    sta screen
    lda #4
    sta fade_levels + 4 ; the hero's palette: hidden until it fades in
    rts
.endproc

.proc summon_update
    jsr hud_job
    lda phase
    cmp #SUMMON_FADE_TITLE
    bne @down
    inc phase_timer
    lda phase_timer
    jsr fade_step
    sta fade_levels + 3 ; the logo's palette
    lda phase_timer
    cmp #FADE_FRAMES
    bcc @done
    jmp beam_start
@down:
    cmp #SUMMON_BEAM_DOWN
    bne @hero
    lda beam_y
    clc
    adc #BEAM_SPEED
    sta beam_y
    cmp #240
    bcc @done
    lda #240
    sta beam_y
    lda #SUMMON_FADE_HERO
    sta phase
    lda #0
    sta phase_timer
    rts
@hero:
    cmp #SUMMON_FADE_HERO
    bne @up
    inc phase_timer
    lda phase_timer
    jsr fade_step
    eor #$FF            ; 4 - step: fading in
    clc
    adc #5
    sta fade_levels + 4
    lda phase_timer
    cmp #FADE_FRAMES
    bcc @done
    lda #SUMMON_BEAM_UP
    sta phase
    rts
@up:
    lda beam_y
    sec
    sbc #BEAM_SPEED
    bcc @play
    beq @play
    sta beam_y
    rts
@play:
    lda job
    cmp #4
    bcc @done           ; the HUD is still being drawn
    jmp play_enter
@done:
    rts
.endproc

; The fade level (0-4) A frames into a FADE_FRAMES fade: A / 15.
.proc fade_step
    ldx #0
:
    cmp #FADE_FRAMES / 4
    bcc :+
    sbc #FADE_FRAMES / 4
    inx
    bne :-
:
    txa
    rts
.endproc

; Queues the HUD over the frames of the summoning: rows 0-2, then its
; attributes (job 3), while the top of the screen shows only sky.
.proc hud_job
    lda phase
    cmp #SUMMON_BEAM_DOWN
    bcc @done           ; the logo is still on show in those rows
@next:
    lda job
    cmp #3
    beq @attributes
    bcs @done
    jsr hud_build_row
    lda job
    jsr queue_row_buffer
    bcs @done
    inc job
    jmp @next
@attributes:
    ldx #>(NAMETABLE_0 + ATTRIBUTES)
    ldy #<(NAMETABLE_0 + ATTRIBUTES)
    lda #8
    jsr vram_begin
    bcs @done
    ldy #0
:
    lda hud_attributes, y
    sta vram_queue, x
    inx
    iny
    cpy #8
    bne :-
    inc job
@done:
    rts
.endproc

.proc summon_sprites
    lda phase
    cmp #SUMMON_FADE_HERO
    bcc :+
    jsr hero_draw
:
    lda phase
    cmp #SUMMON_BEAM_DOWN
    bcc @done
    ; The beam: from the top to beam_y, two sprites every 16 lines.
    lda #PALETTE_COMBO
    sta sprite_attr
    lda #0
    sta temp + 4
@row:
    lda temp + 4
    cmp beam_y
    bcs @done
    sta sprite_y
    lda #BEAM_LEFT
    sta sprite_x
    lda #SPRITE_BEAM
    sta sprite_tile
    jsr put_sprite
    lda #BEAM_LEFT + 8
    sta sprite_x
    jsr put_sprite
    lda temp + 4
    clc
    adc #16
    sta temp + 4
    bcc @row
@done:
    rts
.endproc

; ---------------------------------------------------------------------------
; Play

.proc play_enter
    point_at game_palette
    jsr palette_load
    lda #TOP_HUD
    sta top_mode
    lda #SCREEN_PLAY
    sta screen
    rts
.endproc

.proc play_update
    lda pressed
    and #BUTTON_START
    beq :+
    jmp menu_enter      ; as Escape did in the original
:
    jsr enemies_update
    jsr bullets_update
    jsr hero_update
    jsr popups_update
    jsr hearts_update
    jsr hud_update
    jsr stats_tick
    jsr swap_decide
    lda hero_dead
    beq :+
    jmp death_enter
:
    rts
.endproc

; In order of importance: a zone's page takes what it has room for.
.proc play_sprites
    jsr hero_draw
    jsr enemies_draw
    jsr hearts_draw
    jsr popups_draw
    jmp bullets_draw
.endproc

; ---------------------------------------------------------------------------
; Death: everything fades to black over 2 seconds, a red flash, then YOU
; HAVE DIED, and the score if it was a new high score. A or Start plays
; again.

DEATH_FADE  = 0
DEATH_FLASH = 1
DEATH_DONE  = 2
DEATH_FADE_FRAMES = 120
DEATH_TEXT_ROW = 13
DEATH_TEXT_COLUMN = 2
HIGH_SCORE_ROW = 3
WAVE_Y      = 54        ; the high score's line (22.5% down)
WAVE_DIGIT  = 10        ; pixels a digit takes (4% of 800, scaled)
WAVE_COMMA  = 3         ; and a comma

.proc death_enter
    jsr stats_record_game
    lda #SFX_DEATH_NOISE
    jsr sound_play
    lda #SFX_DEATH_TONE
    jsr sound_play
    lda #TOP_SKY        ; the HUD goes
    sta top_mode
    lda #DEATH_FADE
    sta phase
    lda #0
    sta phase_timer
    lda #SCREEN_DEATH
    sta screen
    rts
.endproc

.proc death_update
    lda phase
    cmp #DEATH_FADE
    bne @flash
    inc phase_timer
    lda phase_timer
    lsr a               ; / 24, to 4
    lsr a
    lsr a
    ldx #0
:
    cmp #3
    bcc :+
    sbc #3
    inx
    cpx #4
    bne :-
:
    txa
    jsr fade_all
    lda phase_timer
    cmp #DEATH_FADE_FRAMES
    bcc @done
    lda #DEATH_FLASH
    sta phase
    lda #0
    sta phase_timer
    rts
@flash:
    cmp #DEATH_FLASH
    bne @shown
    ldx phase_timer
    lda red_flash, x
    sta backdrop
    inc phase_timer
    lda phase_timer
    cmp #red_flash_end - red_flash
    bcc @done
    jmp death_show
@shown:
    inc phase_timer     ; the wave's clock
    lda pressed
    and #BUTTON_A | BUTTON_START
    beq @done
    jmp death_restart
@done:
    rts
.endproc

; Draws the death screen: only YOU HAVE DIED and the high score, on black.
.proc death_show
    jsr rendering_off
    lda #0
    sta backdrop
    point_at death_palette
    jsr palette_load
    lda #CHR_DEATH
    sta chr_bg
    lda #CHR_TEXT
    sta chr_bg + 1
    lda #TOP_PLAIN
    sta top_mode
    ; A clear nametable 0, attributes and all.
    ldx #>NAMETABLE_0
    ldy #<NAMETABLE_0
    jsr ppu_address
    lda #0
    ldx #0
    jsr ppu_fill
    jsr ppu_fill
    jsr ppu_fill
    jsr ppu_fill
    ; YOU HAVE DIED, from its map.
    lda #0
    sta temp + 4        ; the map row
    lda #2
    sta temp + 5        ; the map's next tile
@row:
    lda temp + 4
    clc
    adc #DEATH_TEXT_ROW
    jsr row_address
    tya
    clc
    adc #DEATH_TEXT_COLUMN
    tay
    jsr ppu_address
    ldx #0
:
    ldy temp + 5
    lda death_map, y
    sta PPUDATA
    inc temp + 5
    inx
    cpx death_map
    bne :-
    inc temp + 4
    lda temp + 4
    cmp death_map + 1
    bne @row

    lda new_high_score
    beq @shown
    point_at new_high_score_text
    jsr ppu_string
    ldx #>(NAMETABLE_0 + ATTRIBUTES)
    ldy #<(NAMETABLE_0 + ATTRIBUTES)
    jsr ppu_address
    lda #$50            ; its row (3) in palette 1
    ldx #8
    jsr ppu_fill
    point2_at game_score
    sec
    jsr format_number
@shown:
    lda #DEATH_DONE
    sta phase
    lda #0
    sta phase_timer
    jmp rendering_on
.endproc

; Plays again: the play layout is drawn again, and the beam comes down.
.proc death_restart
    jsr rendering_off
    lda #CHR_WORLD
    sta chr_bg
    jsr draw_world
    jsr stats_new_game  ; so the HUD shows a score of 0
    jsr draw_game_top
    jsr summon_from_death
    jmp rendering_on
.endproc

.proc death_sprites
    lda phase
    cmp #DEATH_DONE
    beq @wave
    jsr hero_draw
    jsr enemies_draw
    jmp bullets_draw
@wave:
    lda new_high_score
    beq @done
    ; The score, centred, each character bobbing on its own phase.
    lda number_length
    asl a               ; 10 per character...
    sta temp + 4
    asl a
    asl a
    adc temp + 4        ; (carry is clear: at most 130)
    sta temp + 4
    lda #0
    sec
    sbc temp + 4
    lsr a
    sta sprite_x        ; ...centred: (256 - width) / 2
    lda #PALETTE_COMBO
    sta sprite_attr
    ldy #0
@character:
    cpy number_length
    beq @done
    ; y = WAVE_Y + cos(2 age + 33 i) / 32: the original's cos(3 (age - 50 i))
    ; in seconds, whose -150 radians per character are 33 steps of 256.
    tya
    sta temp + 4
    asl a
    asl a
    asl a
    asl a
    asl a
    clc
    adc temp + 4        ; 33 i
    clc
    adc phase_timer
    clc
    adc phase_timer
    clc
    adc #64             ; cosine
    tax
    lda sine, x
    cmp #$80            ; / 32, keeping the sign
    ror a
    cmp #$80
    ror a
    cmp #$80
    ror a
    cmp #$80
    ror a
    cmp #$80
    ror a
    clc
    adc #WAVE_Y
    sta sprite_y
    lda number_text, y
    ldx #WAVE_COMMA
    cmp #TILE_COMMA
    beq :+
    ldx #WAVE_DIGIT
:
    stx temp + 5
    jsr sprite_glyph
    sta sprite_tile
    jsr put_sprite
    lda sprite_x
    clc
    adc temp + 5
    sta sprite_x
    iny
    bne @character
@done:
    rts
.endproc

; ---------------------------------------------------------------------------
; Pages: the statistics and the about page. The grid slides down out of
; sight, the page is written over the template rows' left half and shown,
; and leaving puts the templates back and slides the grid up again.

PAGE_RETRACT = 0
PAGE_WRITE   = 1
PAGE_SHOW    = 2
PAGE_REDRAW  = 3
PAGE_EXTEND  = 4

STATS_TEXT_LINE = 52    ; the page's 136 lines, centred
ABOUT_TEXT_LINE = 64    ; below the logo

.proc stats_enter
    lda #TOP_SKY
    ldx #SCREEN_STATS
    jmp page_enter
.endproc

.proc about_enter
    lda #TOP_LOGO
    ldx #SCREEN_ABOUT
    jmp page_enter
.endproc

.proc page_enter
    sta top_mode
    stx screen
    lda #PAGE_RETRACT
    sta phase
    lda #0
    sta job
    rts
.endproc

.proc page_update
    lda phase
    cmp #PAGE_RETRACT
    bne @write
    lda grid_drop
    clc
    adc #GRID_SLIDE
    sta grid_drop
    cmp #GRID_HEIGHT
    bcc @done
    lda #GRID_HEIGHT
    sta grid_drop
    lda #PAGE_WRITE
    sta phase
    rts
@write:
    cmp #PAGE_WRITE
    bne @show
    jsr page_build_row
    lda job
    clc
    adc #TEMPLATE_ROW
    jsr queue_row_buffer
    bcs @done
    inc job
    lda job
    cmp #TEMPLATES
    bcc @write_more
    lda #PAGE_SHOW
    sta phase
    ldx #STATS_TEXT_LINE
    lda screen
    cmp #SCREEN_STATS
    beq :+
    ldx #ABOUT_TEXT_LINE
:
    stx text_line
    rts
@write_more:
    lda phase           ; a second row, if the queue has room
    jmp @write
@show:
    cmp #PAGE_SHOW
    bne @redraw
    lda pressed
    and #BUTTON_A | BUTTON_B | BUTTON_START
    beq @done
    lda #0
    sta text_line       ; sky over the page while the templates come back
    sta job
    lda #PAGE_REDRAW
    sta phase
    rts
@redraw:
    cmp #PAGE_REDRAW
    bne @extend
    lda job
    jsr template_queue
    bcs @done
    inc job
    lda job
    cmp #TEMPLATES
    bcc @redraw_more
    lda #PAGE_EXTEND
    sta phase
    rts
@redraw_more:
    lda phase
    jmp @redraw
@extend:
    lda grid_drop
    sec
    sbc #GRID_SLIDE
    bcc :+
    sta grid_drop
    bne @done
:
    lda #0
    sta grid_drop
    jmp menu_return
@done:
    rts
.endproc

; Builds page row `job` in row_buffer.
.proc page_build_row
    ldx #31
    lda #0
:
    sta row_buffer, x
    dex
    bpl :-
    lda screen
    cmp #SCREEN_STATS
    beq stats_build_row
    ; The about page: centred lines.
    ldx job
    lda about_lines_high, x
    beq @done
    sta pointer + 1
    lda about_lines_low, x
    sta pointer
    jmp centre_text
@done:
    rts
.endproc

STATS_LABEL_COLUMN = 2
STATS_VALUE_END    = 30 ; values end just before this column

; Builds row `job` of the statistics: a label on the left and its value on
; the right, every other row from row 1.
.proc stats_build_row
    lda job
    lsr a
    bcc @done           ; even rows are blank
    cmp #8
    bcs @done
    sta temp + 4        ; the statistic
    tax
    lda stats_label_low, x
    sta pointer
    lda stats_label_high, x
    sta pointer + 1
    ldy #0
    ldx #STATS_LABEL_COLUMN
:
    lda (pointer), y
    cmp #TEXT_END
    beq :+
    sta row_buffer, x
    inx
    iny
    bne :-
:
    ldx temp + 4
    cpx #STAT_COMBO
    beq @combo
    cpx #STAT_TIME
    beq @time
    lda stats_value_low, x
    sta pointer2
    lda stats_value_high, x
    sta pointer2 + 1
    sec
    jsr format_number
    jmp @value
@combo:
    point_at combo_digits
    lda save_combo
    jsr digits_from_byte
    point2_at combo_digits
    clc
    jsr format_number
    jmp @value
@time:
    jsr format_time
@value:
    lda #STATS_VALUE_END
    sec
    sbc number_length
    tax
    jmp copy_number
@done:
    rts
.endproc

; Writes the time played into number_text as HH:MM:SS.
.proc format_time
    lda #0
    sta number_length
    lda save_hours
    jsr two_digits
    lda save_minutes
    jsr two_digits
    lda save_seconds
    jsr two_digits
    dec number_length   ; no colon after the seconds
    rts
.endproc

; Appends A (0-255) to number_text as at least two digits and a colon.
.proc two_digits
    pha
    point_at combo_digits
    pla
    jsr digits_from_byte
    ldx number_length
    lda combo_digits + DIGITS - 3
    beq :+
    clc
    adc #TILE_DIGIT_0
    sta number_text, x
    inx
:
    lda combo_digits + DIGITS - 2
    clc
    adc #TILE_DIGIT_0
    sta number_text, x
    inx
    lda combo_digits + DIGITS - 1
    clc
    adc #TILE_DIGIT_0
    sta number_text, x
    inx
    lda #TILE_COLON
    sta number_text, x
    inx
    stx number_length
    rts
.endproc

.segment "BSS"
combo_digits: .res DIGITS

; ---------------------------------------------------------------------------
; Tables

.segment "RODATA"

update_low:
    .lobytes menu_update - 1, summon_update - 1, play_update - 1
    .lobytes death_update - 1, page_update - 1, page_update - 1
update_high:
    .hibytes menu_update - 1, summon_update - 1, play_update - 1
    .hibytes death_update - 1, page_update - 1, page_update - 1
sprites_low:
    .lobytes no_sprites - 1, summon_sprites - 1, play_sprites - 1
    .lobytes death_sprites - 1, no_sprites - 1, no_sprites - 1
sprites_high:
    .hibytes no_sprites - 1, summon_sprites - 1, play_sprites - 1
    .hibytes death_sprites - 1, no_sprites - 1, no_sprites - 1

; Colours: four background palettes, then four sprite palettes. The
; backdrop ($0F, black) repeats at the start of the sprites' half.
; https://www.nesdev.org/wiki/PPU_palettes
menu_palette:
    .byte $0F, $01, $12, $21    ; sky and choices (light blue)
    .byte $0F, $25, $12, $30    ; the grid (pink)
    .byte $0F, $01, $12, $30    ; the chosen choice (white)
    .byte $0F, $14, $15, $30    ; the logo
    .byte $0F, $0A, $2A, $30    ; the hero
    .byte $0F, $2D, $27, $16    ; enemies
    .byte $0F, $36, $16, $30    ; bullets, hearts, points
    .byte $0F, $34, $14, $16    ; combo bullets, big points
game_palette:
    .byte $0F, $01, $12, $30    ; sky and HUD text
    .byte $0F, $25, $12, $30    ; the grid
    .byte $0F, $00, $16, $30    ; the health bar
    .byte $0F, $14, $15, $30    ; the logo, fading
    .byte $0F, $0A, $2A, $30
    .byte $0F, $2D, $27, $16
    .byte $0F, $36, $16, $30
    .byte $0F, $34, $14, $16
summon_palette:
    .byte $0F, $01, $12, $30
    .byte $0F, $25, $12, $30
    .byte $0F, $00, $16, $30
    .byte $0F, $14, $15, $30
    .byte $0F, $0A, $2A, $30
    .byte $0F, $2D, $27, $16
    .byte $0F, $36, $16, $30
    .byte $0F, $34, $14, $38    ; the beam (pale yellow)
death_palette:
    .byte $0F, $06, $16, $15    ; YOU HAVE DIED
    .byte $0F, $0F, $0F, $21    ; NEW HIGH SCORE! (blue)
    .byte $0F, $0F, $0F, $0F
    .byte $0F, $0F, $0F, $0F
    .byte $0F, $0F, $0F, $0F
    .byte $0F, $0F, $0F, $0F
    .byte $0F, $0F, $0F, $0F
    .byte $0F, $0F, $0F, $21    ; the score's digits (blue)

; The backdrop while the screen flashes red: the original's red layer
; growing over 90 ms.
red_flash:
    .byte $06, $06, $16, $16, $16
red_flash_end:

logo_map:  .incbin "logo.nam"   ; width, height, then tiles
death_map: .incbin "death.nam"

choice_text_low:  .lobytes play_text, statistics_text, about_text
choice_text_high: .hibytes play_text, statistics_text, about_text
play_text:       .byte "PLAY GAME", TEXT_END
statistics_text: .byte "STATISTICS", TEXT_END
about_text:      .byte "ABOUT", TEXT_END

new_high_score_text:
    text_at HIGH_SCORE_ROW, 8, "NEW HIGH SCORE!"

STAT_COMBO = 2
STAT_TIME  = 7
stats_label_low:
    .lobytes high_label, career_label, combo_label, shots_label
    .lobytes kills_label, games_label, hearts_label, time_label
stats_label_high:
    .hibytes high_label, career_label, combo_label, shots_label
    .hibytes kills_label, games_label, hearts_label, time_label
stats_value_low:
    .lobytes save_high_score, save_career_score, 0, save_shots
    .lobytes save_kills, save_games, save_hearts, 0
stats_value_high:
    .hibytes save_high_score, save_career_score, 0, save_shots
    .hibytes save_kills, save_games, save_hearts, 0
high_label:   .byte "HIGH SCORE", TEXT_END
career_label: .byte "CAREER SCORE", TEXT_END
combo_label:  .byte "HIGHEST COMBO", TEXT_END
shots_label:  .byte "SHOTS FIRED", TEXT_END
kills_label:  .byte "ENEMIES KILLED", TEXT_END
games_label:  .byte "GAMES PLAYED", TEXT_END
hearts_label: .byte "HEARTS COLLECTED", TEXT_END
time_label:   .byte "TIME PLAYED", TEXT_END

; The about page, a line per template row (0: blank). The original's text,
; and a line for this version.
about_lines_low:
    .lobytes 0, about_1, 0, about_3, 0, about_5, 0, about_7
    .lobytes 0, about_9, 0, about_11, 0, about_13, 0, about_15, 0
about_lines_high:
    .hibytes 0, about_1, 0, about_3, 0, about_5, 0, about_7
    .hibytes 0, about_9, 0, about_11, 0, about_13, 0, about_15, 0
about_1:  .byte "VERSION 1.0", TEXT_END
about_3:  .byte "THIS SIMPLE GAME WAS CREATED", TEXT_END
about_5:  .byte "FOR FUN AND TO LEARN ANDROID", TEXT_END
about_7:  .byte "DEVELOPMENT. TO CHECK OUT SOME", TEXT_END
about_9:  .byte "REAL (AND FREE!) GAMES, GO TO:", TEXT_END
about_11: .byte "WWW.SMILEYSMAZEHUNT.COM", TEXT_END
about_13: .byte "PORTED TO THE NES IN 2026", TEXT_END
about_15: .byte "B: BACK", TEXT_END
