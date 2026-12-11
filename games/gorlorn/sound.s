; Sound effects. The original is silent; these are new for the NES.
;
; An effect plays on one channel as rows of register values, each held for
; some frames. A channel plays one effect at a time: a new effect takes the
; channel if its priority is at least that of the one playing.
;
; Reference: https://www.nesdev.org/wiki/APU

SOUND_PULSE_1  = 0
SOUND_PULSE_2  = 1
SOUND_TRIANGLE = 2
SOUND_NOISE    = 3

; Effects, by index into the tables below.
SFX_SHOT        = 0
SFX_KILL        = 1
SFX_HIT         = 2
SFX_HEART       = 3
SFX_DEATH_NOISE = 4
SFX_DEATH_TONE  = 5
SFX_MENU_MOVE   = 6
SFX_MENU_SELECT = 7

.segment "ZEROPAGE"
sound_pitch:    .res 1          ; subtracted from the next effect's timers: higher
sound_rows:     .res 2 * 4      ; each channel's next row, or 0 when silent
sound_left:     .res 4          ; frames left on each channel's current row
sound_priority: .res 4
sound_offset:   .res 4          ; each channel's pitch offset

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

; Starts effect A, with sound_pitch, unless its channel plays something
; more important. Changes A, X and Y.
.proc sound_play
    tay
    ldx effect_channel, y
    lda effect_priority, y
    cmp sound_priority, x
    bcc @done
    sta sound_priority, x
    lda sound_pitch
    sta sound_offset, x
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
    lda #0
    sta sound_pitch
@done:
    rts
.endproc

; Moves every channel on by a frame.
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
    sta pointer
    lda sound_rows + 1, y
    sta pointer + 1
    tya
    pha
    ldy #0
    lda (pointer), y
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
    lda (pointer), y
    ldy temp + 1
    sta PULSE1_VOLUME, y
    ldy #2
    lda (pointer), y
    sec
    sbc sound_offset, x
    ldy temp + 1
    sta PULSE1_LOW, y
    ldy #3
    lda (pointer), y
    ldy temp + 1
    sta PULSE1_HIGH, y
    pla
    tay
    lda pointer
    clc
    adc #4
    sta sound_rows, y
    lda pointer + 1
    adc #0
    sta sound_rows + 1, y
    rts
.endproc

; Silences channel X. Keeps X.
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
    rts
.endproc

.segment "RODATA"
; Register 0 values that silence each channel: volume 0 for the pulses and
; noise, a linear counter of 0 for the triangle.
silent_volume: .byte $30, $30, $80, $30

effect_channel:
    .byte SOUND_PULSE_1, SOUND_PULSE_2, SOUND_NOISE, SOUND_TRIANGLE
    .byte SOUND_NOISE, SOUND_PULSE_2, SOUND_PULSE_1, SOUND_PULSE_1
effect_priority:
    .byte 1, 2, 3, 2, 4, 4, 2, 2
effect_low:
    .lobytes sfx_shot, sfx_kill, sfx_hit, sfx_heart
    .lobytes sfx_death_noise, sfx_death_tone, sfx_menu_move, sfx_menu_select
effect_high:
    .hibytes sfx_shot, sfx_kill, sfx_hit, sfx_heart
    .hibytes sfx_death_noise, sfx_death_tone, sfx_menu_move, sfx_menu_select

; Rows: frames, then the channel's registers 0, 2 and 3. For the pulses,
; register 0 is duty, length halt, constant volume, volume; registers 2 and
; 3 the timer (lower is higher). The noise's register 2 is its period.
sfx_shot:               ; a quiet falling blip: it plays four times a second
    .byte 2, $54, $60, $00
    .byte 2, $53, $70, $00
    .byte 2, $52, $80, $00
    .byte 0
sfx_kill:               ; pitched up by the chain (sound_pitch)
    .byte 2, $9C, $C0, $00
    .byte 2, $9A, $A0, $00
    .byte 3, $98, $80, $00
    .byte 4, $94, $80, $00
    .byte 0
sfx_hit:
    .byte 4, $3F, $0A, $08
    .byte 4, $3C, $0B, $08
    .byte 6, $39, $0C, $08
    .byte 8, $35, $0D, $08
    .byte 8, $32, $0E, $08
    .byte 0
sfx_heart:              ; C5, E5, G5, C6 on the triangle
    .byte 4, $FF, 213, $00
    .byte 4, $FF, 169, $00
    .byte 4, $FF, 142, $00
    .byte 8, $FF, 106, $00
    .byte 0
sfx_death_noise:
    .byte 10, $3F, $0E, $08
    .byte 10, $3D, $0E, $08
    .byte 10, $3B, $0F, $08
    .byte 15, $38, $0F, $08
    .byte 15, $34, $0F, $08
    .byte 20, $32, $0F, $08
    .byte 0
sfx_death_tone:         ; falling an octave and more
    .byte 8, $9F, $00, $01
    .byte 8, $9D, $40, $01
    .byte 8, $9B, $80, $01
    .byte 12, $98, $00, $02
    .byte 16, $94, $80, $02
    .byte 0
sfx_menu_move:
    .byte 3, $96, $90, $00
    .byte 0
sfx_menu_select:
    .byte 4, $98, $A0, $00
    .byte 6, $98, $6B, $00
    .byte 0
