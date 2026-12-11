; Statistics: this game's, and the career totals the cartridge's battery
; keeps between sessions, as the original kept them in the browser's
; localStorage.
;
; The saved block starts with a signature and ends with a checksum. A block
; that fails either (a new cartridge, or power lost while saving) starts
; again from zero.
;
; Reference: https://www.nesdev.org/wiki/MMC3#PRG_RAM_protect_($A001-$BFFF,_odd)

SAVE_VERSION = 1

.segment "SAVE"
save_start:
save_signature: .res 8          ; "GORLORN" and SAVE_VERSION
save_high_score: .res DIGITS
save_career_score: .res DIGITS
save_shots:     .res DIGITS
save_kills:     .res DIGITS
save_games:     .res DIGITS
save_hearts:    .res DIGITS
save_combo:     .res 1          ; the highest combo
save_hours:     .res 1          ; time played (hours stop at 255)
save_minutes:   .res 1
save_seconds:   .res 1
save_end:
save_checksum:  .res 1
SAVE_LENGTH = save_end - save_start

.segment "BSS"
game_score:   .res DIGITS
game_shots:   .res DIGITS
game_kills:   .res DIGITS
game_hearts:  .res DIGITS
game_combo:   .res 1
game_frames:  .res 1            ; time played this game: frames of a second...
game_seconds: .res 1            ; ...seconds...
game_minutes: .res 1            ; ...minutes...
game_hours:   .res 1            ; ...and hours (stop at 255)
new_high_score: .res 1          ; nonzero if the game just lost beat the best

.segment "RODATA"
save_signature_text:
    .byte "GORLORN", SAVE_VERSION   ; (in tiles, not ASCII: it only has to match)

.segment "CODE"

; Checks the saved block, and clears it if it is not a valid save.
.proc stats_load
    ldx #7
@signature:
    lda save_signature, x
    cmp save_signature_text, x
    bne @clear
    dex
    bpl @signature
    jsr save_sum
    cmp save_checksum
    beq @done
@clear:
    lda #0
    ldx #SAVE_LENGTH - 1
@zero:
    sta save_start, x
    dex
    bpl @zero
    ldx #7
@sign:
    lda save_signature_text, x
    sta save_signature, x
    dex
    bpl @sign
    jsr save_sum
    sta save_checksum
@done:
    rts
.endproc

; Returns the saved block's checksum in A: its bytes added, plus $5A, so a
; block of zeroes does not pass.
.proc save_sum
    lda #$5A
    ldx #SAVE_LENGTH - 1
@byte:
    clc
    adc save_start, x
    dex
    bpl @byte
    rts
.endproc

; Clears this game's statistics.
.proc stats_new_game
    lda #0
    ldx #game_hours - game_score
@byte:
    sta game_score, x
    dex
    bpl @byte
    sta new_high_score
    rts
.endproc

; Counts a frame of play.
.proc stats_tick
    inc game_frames
    lda game_frames
    cmp #60             ; NTSC runs 60.1 frames a second: close enough
    bcc @done
    lda #0
    sta game_frames
    inc game_seconds
    lda game_seconds
    cmp #60
    bcc @done
    lda #0
    sta game_seconds
    inc game_minutes
    lda game_minutes
    cmp #60
    bcc @done
    lda #0
    sta game_minutes
    lda game_hours
    cmp #255
    beq @done
    inc game_hours
@done:
    rts
.endproc

; Adds the game just lost to the career totals, and sets new_high_score if
; it beat the best score.
.proc stats_record_game
    point_at game_score
    point2_at save_high_score
    jsr digits_greater
    lda #0
    rol a
    sta new_high_score
    beq @high_done
    point_at save_high_score
    point2_at game_score
    jsr digits_copy
@high_done:
    point_at save_career_score
    point2_at game_score
    jsr digits_add
    point_at save_shots
    point2_at game_shots
    jsr digits_add
    point_at save_kills
    point2_at game_kills
    jsr digits_add
    point_at save_hearts
    point2_at game_hearts
    jsr digits_add
    point_at save_games
    jsr digits_increment

    lda game_combo
    cmp save_combo
    bcc :+
    sta save_combo
:
    ; Time, in base 60 with a carry into the next unit.
    clc
    lda save_seconds
    adc game_seconds
    cmp #60
    bcc :+
    sbc #60
:
    sta save_seconds
    lda save_minutes
    adc game_minutes
    cmp #60
    bcc :+
    sbc #60
:
    sta save_minutes
    lda save_hours
    adc game_hours
    bcc :+
    lda #255
:
    sta save_hours

    jsr save_sum
    sta save_checksum
    rts
.endproc
