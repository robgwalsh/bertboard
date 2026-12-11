; Sound effects, made for the APU after the original's WAVs (shoot, thingy
; hit, combo, bomb, pop) plus the menus' blips.
;
; An effect plays on one channel as rows of register values, each held for
; some frames. A channel plays one effect at a time: a new effect takes the
; channel if its priority is at least that of the one playing. While an
; effect has a channel the music (music.s) leaves that channel alone.
;
; Reference: https://www.nesdev.org/wiki/APU

SOUND_PULSE_1  = 0
SOUND_PULSE_2  = 1
SOUND_TRIANGLE = 2
SOUND_NOISE    = 3

; Effects, by index into the tables below.
SFX_SHOOT       = 0
SFX_LAND        = 1
SFX_COMBO       = 2
SFX_BOMB        = 3
SFX_POP         = 4
SFX_STOLE       = 5
SFX_WIN         = 6
SFX_LOSE        = 7
SFX_MENU_MOVE   = 8
SFX_MENU_SELECT = 9
SFX_BUZZ        = 10
SFX_BUY         = 11

.segment "ZEROPAGE"
sound_rows:     .res 2 * 4  ; each channel's next row, or 0 when silent
sound_left:     .res 4      ; frames left on each channel's current row
sound_priority: .res 4

.segment "CODE"

; Turns on the channels and silences them.
.proc sound_init
    lda #%00001111
    sta APU_STATUS
    lda #$08            ; sweep units off, so they never mute a low note
    sta PULSE1_SWEEP
    sta PULSE1_SWEEP + 4
    ldx #3
@channel:
    jsr sound_silence
    dex
    bpl @channel
    rts
.endproc

; Starts effect A unless its channel plays something more important.
; Changes A, X and Y.
.proc sound_play
    tay
    ldx effect_channel, y
    lda effect_priority, y
    cmp sound_priority, x
    bcc @done
    sta sound_priority, x
    txa
    asl a
    tax
    lda effect_low, y
    sta sound_rows, x
    lda effect_high, y
    sta sound_rows + 1, x
    txa
    lsr a
    tax
    lda #1
    sta sound_left, x   ; its first row starts this frame
@done:
    rts
.endproc

; The sim's events this tick, as sounds.
.proc play_sounds
    lda sim_events
    and #EVENT_FIRED
    beq :+
    lda #SFX_SHOOT
    jsr sound_play
:   lda sim_events
    and #EVENT_CANT_FIRE
    beq :+
    lda #SFX_BUZZ
    jsr sound_play
:   lda sim_events
    and #EVENT_LANDED
    beq :+
    lda #SFX_LAND
    jsr sound_play
:   lda sim_events
    and #EVENT_COMBO
    beq :+
    lda #SFX_COMBO
    jsr sound_play
:   lda sim_events
    and #EVENT_KILL
    beq :+
    lda #SFX_POP
    jsr sound_play
:   lda sim_events
    and #EVENT_BOMB
    beq :+
    lda #SFX_BOMB
    jsr sound_play
:   lda sim_events
    and #EVENT_STOLE
    beq :+
    lda #SFX_STOLE
    jsr sound_play
:   rts
.endproc

; Moves every channel's effect on by a frame.
.proc sound_update
    ldx #3
@channel:
    lda sound_left, x
    beq @next           ; silent
    dec sound_left, x
    bne @next           ; the row holds
    jsr sound_row
@next:
    dex
    bpl @channel
    rts
.endproc

; Plays channel X's next row: frames, then 3 register values (for the
; channel's registers 0, 2 and 3). A row of 0 frames ends the effect.
; Keeps X.
.proc sound_row
    txa
    asl a
    tay
    lda sound_rows, y
    sta pointer2
    lda sound_rows + 1, y
    sta pointer2 + 1
    tya
    pha
    ldy #0
    lda (pointer2), y
    bne :+
    pla
    jmp sound_silence
:
    sta sound_left, x
    txa
    asl a
    asl a
    sta temp + 1        ; the channel's first register, from $4000
    ldy #1
    lda (pointer2), y
    ldy temp + 1
    sta PULSE1_VOLUME, y
    ldy #2
    lda (pointer2), y
    ldy temp + 1
    sta PULSE1_LOW, y
    ldy #3
    lda (pointer2), y
    ldy temp + 1
    sta PULSE1_HIGH, y
    pla
    tay
    lda pointer2
    clc
    adc #4
    sta sound_rows, y
    lda pointer2 + 1
    adc #0
    sta sound_rows + 1, y
    rts
.endproc

; Silences channel X, and gives it back to the music. Keeps X.
.proc sound_silence
    lda #0
    sta sound_left, x
    sta sound_priority, x
    txa
    asl a
    asl a
    tay
    lda silent_volume, x
    sta PULSE1_VOLUME, y
    cpx #SOUND_TRIANGLE
    bne @done
    sta PULSE1_HIGH, y  ; reload the triangle's linear counter: to 0
@done:
    jmp music_reclaim
.endproc

.segment "RODATA"
; Register 0 values that silence each channel: volume 0 for the pulses and
; noise, a linear counter of 0 for the triangle.
silent_volume: .byte $30, $30, $80, $30

effect_channel:
    .byte SOUND_PULSE_1, SOUND_NOISE, SOUND_PULSE_2, SOUND_NOISE
    .byte SOUND_PULSE_2, SOUND_PULSE_2, SOUND_PULSE_1, SOUND_PULSE_1
    .byte SOUND_PULSE_1, SOUND_PULSE_1, SOUND_PULSE_1, SOUND_PULSE_2
effect_priority:
    .byte 1, 1, 3, 4, 2, 3, 5, 5
    .byte 2, 2, 2, 3
effect_low:
    .lobytes sfx_shoot, sfx_land, sfx_combo, sfx_bomb, sfx_pop, sfx_stole
    .lobytes sfx_win, sfx_lose, sfx_menu_move, sfx_menu_select, sfx_buzz, sfx_buy
effect_high:
    .hibytes sfx_shoot, sfx_land, sfx_combo, sfx_bomb, sfx_pop, sfx_stole
    .hibytes sfx_win, sfx_lose, sfx_menu_move, sfx_menu_select, sfx_buzz, sfx_buy

; Rows: frames, then the channel's registers 0, 2 and 3. For the pulses,
; register 0 is duty, length halt, constant volume, volume; registers 2 and
; 3 the timer (lower is higher). The noise's register 2 is its period.
sfx_shoot:              ; a quick rising zip
    .byte 1, $9A, $40, $01
    .byte 1, $99, $00, $01
    .byte 1, $98, $D0, $00
    .byte 1, $97, $A0, $00
    .byte 2, $94, $80, $00
    .byte 0
sfx_land:               ; a soft thud
    .byte 2, $36, $0A, $08
    .byte 2, $33, $0B, $08
    .byte 2, $31, $0C, $08
    .byte 0
sfx_combo:              ; a bright arpeggio
    .byte 3, $9A, $D5, $00  ; C5
    .byte 3, $9A, $A9, $00  ; E5
    .byte 3, $9A, $8E, $00  ; G5
    .byte 6, $98, $6A, $00  ; C6
    .byte 4, $93, $6A, $00
    .byte 0
sfx_bomb:               ; a long rumble
    .byte 4, $3F, $0D, $08
    .byte 6, $3D, $0E, $08
    .byte 8, $3A, $0E, $08
    .byte 10, $37, $0F, $08
    .byte 12, $33, $0F, $08
    .byte 0
sfx_pop:                ; a short pop, high then higher
    .byte 2, $5C, $80, $00
    .byte 2, $5A, $50, $00
    .byte 3, $56, $40, $00
    .byte 0
sfx_stole:              ; a falling "uh oh"
    .byte 8, $9A, $00, $01
    .byte 12, $98, $80, $01
    .byte 6, $94, $80, $01
    .byte 0
sfx_win:                ; C E G C, held
    .byte 6, $9C, $AB, $01
    .byte 6, $9C, $52, $01
    .byte 6, $9C, $1C, $01
    .byte 16, $9C, $D5, $00
    .byte 12, $96, $D5, $00
    .byte 0
sfx_lose:               ; down a minor third and fall
    .byte 10, $9B, $1C, $01
    .byte 10, $9A, $52, $01
    .byte 20, $98, $AB, $01
    .byte 12, $94, $FC, $01
    .byte 0
sfx_menu_move:
    .byte 3, $96, $90, $00
    .byte 0
sfx_menu_select:
    .byte 4, $98, $A0, $00
    .byte 6, $98, $6B, $00
    .byte 0
sfx_buzz:
    .byte 8, $1A, $80, $03
    .byte 0
sfx_buy:                ; a coin: two quick high notes
    .byte 4, $9A, $8E, $00
    .byte 10, $98, $6A, $00
    .byte 0
