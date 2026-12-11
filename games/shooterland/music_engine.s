; The music engine: plays a song of music.s, a frame at a time.
;
; Each channel (pulse 1, pulse 2, triangle, noise) reads its own stream
; (web/src/games/shooterland/music.ts describes the commands)
; from its own program bank, and steps its instrument's volumes every
; frame. While a sound effect has a channel (sound.s) the music keeps time
; on it but leaves its registers alone; when the effect ends, music_reclaim
; has the channel's registers written in full again.
;
; Reference: https://www.nesdev.org/wiki/APU

MUSIC_NONE = $FF

.segment "ZEROPAGE"
music_song:    .res 1   ; the song playing, or MUSIC_NONE
music_pointer: .res 2   ; the stream being read

.segment "BSS"
channel_bank:   .res 4  ; $FF: silent in this song
channel_low:    .res 4  ; the next command
channel_high:   .res 4
channel_left:   .res 4  ; frames until the next command
channel_inst:   .res 4
channel_step:   .res 4  ; the volume step of the instrument
channel_on:     .res 4  ; nonzero while a note sounds
channel_note:   .res 4  ; its timer period, or the noise's period
channel_note_high: .res 4
channel_written: .res 4 ; the period's high byte last written; $FF: write all

.segment "CODE"

; Plays the title's song, unless it is playing already.
.proc music_play_menu
    lda #SONG_TITLE
    jmp music_play
.endproc

; Plays world A's song (0-5), unless it is playing already.
.proc music_play_world
    clc
    adc #SONG_WORLD1
.endproc
; Plays song A from its start, unless it is playing already.
.proc music_play
    cmp music_song
    beq @done
    sta music_song
    asl a
    asl a
    sta temp            ; the song's first entry in the tables
    ldx #0
@channel:
    ldy temp
    lda song_bank, y
    sta channel_bank, x
    lda song_low, y
    sta channel_low, x
    lda song_high, y
    sta channel_high, x
    lda #1
    sta channel_left, x ; its first command this frame
    lda #0
    sta channel_inst, x
    sta channel_step, x
    sta channel_on, x
    lda #$FF
    sta channel_written, x
    jsr channel_quiet
    inc temp
    inx
    cpx #4
    bne @channel
@done:
    rts
.endproc

; Stops the music.
.proc music_stop
    lda #MUSIC_NONE
    sta music_song
    ldx #3
@channel:
    jsr channel_quiet
    dex
    bpl @channel
    rts
.endproc

; The music writes channel X's registers in full next time: a sound effect
; has finished with them. Keeps X.
.proc music_reclaim
    lda #$FF
    sta channel_written, x
    rts
.endproc

; Moves the music on by a frame.
.proc music_update
    lda music_song
    cmp #MUSIC_NONE
    beq @done
    ldx #3
@channel:
    lda channel_bank, x
    cmp #$FF
    beq @next
    dec channel_left, x
    bne :+
    jsr channel_read
:   jsr channel_sound
@next:
    dex
    bpl @channel
    lda bank_r6         ; back to the bank the rest of the game set
    jsr bank_switch
@done:
    rts
.endproc

; Puts program bank A at $8000 without making it the game's bank_r6.
.proc bank_switch
    tay
    lda #MMC3_R6
    sta bank_select
    sta MMC3_BANK_SELECT
    sty MMC3_BANK_DATA
    rts
.endproc

; Reads channel X's commands up to the next that takes time. Keeps X.
.proc channel_read
    lda channel_bank, x
    jsr bank_switch
    lda channel_low, x
    sta music_pointer
    lda channel_high, x
    sta music_pointer + 1
@command:
    ldy #0
    lda (music_pointer), y
    bmi @control
    ; A note: its pitch, then its length.
    jsr channel_pitch
    lda #1
    sta channel_on, x
    lda #0
    sta channel_step, x
    beq @length
@control:
    cmp #MUSIC_TIE
    beq @length
    cmp #MUSIC_REST
    bne :+
    lda #0
    sta channel_on, x
    beq @length
:   cmp #MUSIC_INSTRUMENT
    bne @loop
    iny
    lda (music_pointer), y
    sta channel_inst, x
    jsr advance
    jmp @command
@loop:
    ; Back to the stream's start (its entry in the song's tables).
    lda music_song
    asl a
    asl a
    stx temp
    adc temp
    tay
    lda song_low, y
    sta music_pointer
    lda song_high, y
    sta music_pointer + 1
    jmp @command
@length:
    ldy #1
    lda (music_pointer), y
    sta channel_left, x
    jsr advance
    lda music_pointer
    sta channel_low, x
    lda music_pointer + 1
    sta channel_high, x
    rts

; Moves music_pointer past a two-byte command.
advance:
    lda music_pointer
    clc
    adc #2
    sta music_pointer
    bcc :+
    inc music_pointer + 1
:   rts
.endproc

MUSIC_REST       = $80
MUSIC_TIE        = $81
MUSIC_INSTRUMENT = $82

; Sets channel X's note from note byte A: a timer period from the note
; table (the triangle's an octave below), or the noise's period. Keeps X.
.proc channel_pitch
    cpx #SOUND_NOISE
    bne :+
    sta channel_note, x
    rts
:   tay
    lda note_period_low, y
    sta channel_note, x
    lda note_period_high, y
    sta channel_note_high, x
    rts
.endproc

; Channel X's volume for this frame, from its instrument, written to its
; registers unless a sound effect has the channel. Keeps X.
.proc channel_sound
    lda channel_on, x
    beq @volume         ; silent: A = 0
    ldy channel_inst, x
    lda instrument_low, y
    sta music_pointer
    lda instrument_high, y
    sta music_pointer + 1
    ldy channel_step, x
    iny
    lda (music_pointer), y
    cmp #$FF
    beq :+
    inc channel_step, x ; the next volume, unless this is the last
:   dey
    lda (music_pointer), y
@volume:
    sta temp
    lda sound_left, x
    bne @done           ; a sound effect's
    cpx #SOUND_TRIANGLE
    beq @triangle
    cpx #SOUND_NOISE
    beq @noise
    ldy channel_inst, x
    lda instrument_duty, y
    ora #$30            ; length counter halted, constant volume
    ora temp
    ldy #0              ; pulse 1's registers, or pulse 2's
    cpx #0
    beq :+
    ldy #4
:   sta PULSE1_VOLUME, y
    lda channel_note, x
    sta PULSE1_LOW, y
    lda channel_note_high, x
    cmp channel_written, x
    beq @done           ; (a new high byte restarts the pulse's phase: a click)
    sta channel_written, x
    ora #$08            ; and loads the length counter
    sta PULSE1_HIGH, y
@done:
    rts
@noise:
    lda temp
    ora #$30
    sta NOISE_VOLUME
    lda channel_note, x
    sta NOISE_VOLUME + 2
    lda channel_written, x
    beq @done
    lda #0
    sta channel_written, x
    lda #$08
    sta NOISE_VOLUME + 3
    rts
@triangle:
    lda temp
    beq :+
    lda #$FF            ; sounding: the linear counter held full
:   ora #$80            ; silent: reloaded with 0
    sta TRIANGLE_LINEAR
    lda channel_note, x
    sta TRIANGLE_LINEAR + 2
    lda channel_note_high, x
    cmp channel_written, x
    beq @done
    sta channel_written, x
    ora #$08
    sta TRIANGLE_LINEAR + 3
    rts
.endproc

; Silences channel X, unless a sound effect has it. Keeps X.
.proc channel_quiet
    lda sound_left, x
    bne @done
    txa
    asl a
    asl a
    tay
    lda silent_volume, x
    sta PULSE1_VOLUME, y
@done:
    rts
.endproc
