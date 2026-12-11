; The three save files, in the cartridge's battery-backed RAM: where the
; player last was on the map, the best time of every level, and the totals
; the stats screen shows (the shooterland package's SaveData). The file in
; play is copied to `save` and written back after every level.
;
; A file sits behind a signature, a version and a checksum: one that does
; not check out starts again as a new game.

SAVE_VERSION   = 1
SAVE_SIGNATURE_LENGTH = 7
FILE_COUNT     = 3

.segment "SAVE"
save_files:    .res FILE_COUNT * $140

.segment "PLAY"
; The file in play. Its layout is the layout of a file in save_files.
save:
save_signature: .res SAVE_SIGNATURE_LENGTH ; "SHOOTER" ...
save_version:  .res 1   ; ...and SAVE_VERSION
save_world:    .res 1   ; where the map was, 0-based
save_level:    .res 1
save_wins:     .res 3   ; counters, least significant byte first
save_losses:   .res 3
save_shots:    .res 3
save_combos:   .res 3
save_pieces:   .res 3   ; thingies cleared in combos
save_seconds:  .res 3   ; seconds played
save_best:     .res 2 * LEVEL_COUNT ; best time per level, 0: not cleared
save_checksum: .res 1
SAVE_SIZE = save_checksum - save
.assert SAVE_SIZE + 1 <= $140, error, "a save file does not fit its slot"

.segment "ZEROPAGE"
save_slot:     .res 1   ; the file in play, 0-2

.segment "CODE"

; Points pointer2 at file X's slot in battery RAM.
.proc file_address
    lda file_lo, x
    sta pointer2
    lda file_hi, x
    sta pointer2 + 1
    rts
.endproc

.segment "RODATA"
file_lo: .lobytes save_files, save_files + $140, save_files + $280
file_hi: .hibytes save_files, save_files + $140, save_files + $280
; "SHOOTER" in ASCII (a string would go through the charmap, into tiles).
save_signature_text: .byte $53, $48, $4F, $4F, $54, $45, $52

.segment "CODE"

; Copies file X from battery RAM to `save`. (pointer2, and the copy's
; length is over 256 bytes: two passes.)
.proc file_read
    jsr file_address
    ldy #0
@low:
    lda (pointer2), y
    sta save, y
    iny
    bne @low
    inc pointer2 + 1
@high:
    lda (pointer2), y
    sta save + 256, y
    iny
    cpy #SAVE_SIZE + 1 - 256
    bne @high
    rts
.endproc

; Writes `save` (with its checksum) to file X in battery RAM.
.proc file_write
    stx temp
    jsr save_sum        ; (changes X)
    sta save_checksum
    ldx temp
    jsr file_address
    ldy #0
@low:
    lda save, y
    sta (pointer2), y
    iny
    bne @low
    inc pointer2 + 1
@high:
    lda save + 256, y
    sta (pointer2), y
    iny
    cpy #SAVE_SIZE + 1 - 256
    bne @high
    rts
.endproc

; The checksum of `save` in A: its bytes added up, plus $5A. Changes X.
.proc save_sum
    lda #$5A
    ldx #0
@low:
    clc
    adc save, x
    inx
    bne @low
@high:
    clc
    adc save + 256, x
    inx
    cpx #SAVE_SIZE - 256
    bne @high
    rts
.endproc

; Makes `save` a new game.
.proc save_clear
    lda #0
    ldx #0
@low:
    sta save, x
    inx
    bne @low
@high:
    sta save + 256, x
    inx
    cpx #SAVE_SIZE + 1 - 256
    bne @high
    ldx #SAVE_SIGNATURE_LENGTH - 1
@signature:
    lda save_signature_text, x
    sta save_signature, x
    dex
    bpl @signature
    lda #SAVE_VERSION
    sta save_version
    rts
.endproc

; At power-on: every file that does not check out becomes a new game.
.proc saves_check
    ldx #FILE_COUNT - 1
@file:
    stx save_slot
    jsr file_read
    jsr save_valid
    bcs @next
    jsr save_clear
    ldx save_slot
    jsr file_write
@next:
    ldx save_slot
    dex
    bpl @file
    lda #0
    sta save_slot
    rts
.endproc

; Carry set if `save` has the signature, the version and its checksum.
.proc save_valid
    ldx #SAVE_SIGNATURE_LENGTH - 1
@signature:
    lda save_signature, x
    cmp save_signature_text, x
    bne @bad
    dex
    bpl @signature
    lda save_version
    cmp #SAVE_VERSION
    bne @bad
    jsr save_sum
    cmp save_checksum
    bne @bad
    sec
    rts
@bad:
    clc
    rts
.endproc

; Loads file save_slot into `save`.
.proc save_load
    ldx save_slot
    jmp file_read
.endproc

; Writes `save` back to file save_slot.
.proc save_store
    ldx save_slot
    jmp file_write
.endproc

; ---------------------------------------------------------------------------
; Results

; Adds A (0-255) to the 3-byte counter at save + X.
.proc counter_add
    clc
    adc save, x
    sta save, x
    bcc @done
    inc save + 1, x
    bne @done
    inc save + 2, x
@done:
    rts
.endproc

; Adds the 16-bit value at (pointer) to the counter at save + X.
.proc counter_add16
    ldy #0
    lda (pointer), y
    clc
    adc save, x
    sta save, x
    iny
    lda (pointer), y
    adc save + 1, x
    sta save + 1, x
    bcc @done
    inc save + 2, x
@done:
    rts
.endproc

; Records the level just finished (recordResult): its shots, combos and
; pieces, its seconds, a win or a loss, and on a win the best time.
.proc record_result
    point_at stat_shots
    ldx #save_shots - save
    jsr counter_add16
    point_at stat_combos
    ldx #save_combos - save
    jsr counter_add16
    point_at stat_pieces
    ldx #save_pieces - save
    jsr counter_add16
    jsr record_seconds
    lda status
    cmp #STATUS_WON
    beq @won
    ldx #save_losses - save
    lda #1
    jsr counter_add
    jmp save_store
@won:
    ldx #save_wins - save
    lda #1
    jsr counter_add
    ; A win in under a second counts as 1: 0 means never cleared.
    lda seconds
    sta s_temp
    lda seconds + 1
    sta s_temp + 1
    ora s_temp
    bne :+
    inc s_temp
:   jsr best_pointer
    ldy #0
    lda (pointer), y
    iny
    ora (pointer), y
    beq @best           ; never cleared before
    lda s_temp          ; better than the best?
    ldy #0
    cmp (pointer), y
    lda s_temp + 1
    iny
    sbc (pointer), y
    bcs @done
@best:
    ldy #0
    lda s_temp
    sta (pointer), y
    iny
    lda s_temp + 1
    sta (pointer), y
@done:
    jmp save_store
.endproc

; Points `pointer` at level level_number's best time in `save`.
.proc best_pointer
    lda level_number
    ; fall through
.endproc
; Points `pointer` at level A's best time in `save`.
.proc best_of
    asl a
    sta pointer
    lda #0
    rol a
    sta pointer + 1
    lda pointer
    clc
    adc #<save_best
    sta pointer
    lda pointer + 1
    adc #>save_best
    sta pointer + 1
    rts
.endproc

; Leaving a level partway (retry, quit) counts as a loss after 5 seconds of
; play; nothing else of it is kept but the seconds.
.proc record_quit
    lda ticks + 2
    bne @loss
    lda ticks + 1
    cmp #>301
    bcc @done
    bne @loss
    lda ticks
    cmp #<301
    bcc @done
@loss:
    jsr record_seconds
    ldx #save_losses - save
    lda #1
    jsr counter_add
    jmp save_store
@done:
    rts
.endproc

; Adds the level's whole seconds to the time played.
.proc record_seconds
    point_at seconds
    ldx #save_seconds - save
    jmp counter_add16
.endproc

; ---------------------------------------------------------------------------
; Progress

; Carry set if level A has been cleared (its best time is not 0).
.proc level_cleared
    jsr best_of
    ldy #0
    lda (pointer), y
    iny
    ora (pointer), y
    cmp #1              ; carry set if nonzero
    rts
.endproc

; Carry set if level A has its star: cleared within its time to beat.
.proc level_starred
    sta s_temp + 3
    jsr best_of
    ldy #0
    lda (pointer), y
    iny
    ora (pointer), y
    beq @no
    ldx s_temp + 3
    ldy #0
    lda level_ttb_lo, x
    cmp (pointer), y
    iny
    lda level_ttb_hi, x
    sbc (pointer), y    ; carry set if time to beat >= best
    rts
@no:
    clc
    rts
.endproc

; The stars of the file in play, in star_count.
.proc count_stars
    lda #0
    sta star_count
    ldx #LEVEL_COUNT - 1
@level:
    stx s_temp + 2
    txa
    jsr level_starred
    bcc :+
    inc star_count
:   ldx s_temp + 2
    dex
    cpx #$FF
    bne @level
    rts
.endproc

; Carry set if world A (0-based) is open: the first always; another once
; the last level of the world before it is cleared and the file has the
; stars the world asks (FUN_0040609e).
.proc world_unlocked
    cmp #0
    beq @open
    tax
    lda world_first, x
    sec
    sbc #1              ; the world before's last level
    stx s_temp + 2
    jsr level_cleared
    bcc @closed
    ldx s_temp + 2
    lda star_count
    cmp world_stars, x
    rts
@open:
    sec
    rts
@closed:
    clc
    rts
.endproc

; Carry set if level A (in world level_world... any) is open: its world is,
; and it is its world's first level or the one before it is cleared.
.proc level_unlocked
    sta s_temp + 1
    ; Its world.
    ldx #WORLD_COUNT - 1
@world:
    cmp world_first, x
    bcs @found
    dex
    bne @world
@found:
    txa
    jsr world_unlocked
    bcc @done
    ldx #WORLD_COUNT - 1
    lda s_temp + 1
@first:
    cmp world_first, x
    beq @open
    dex
    bpl @first
    lda s_temp + 1
    sec
    sbc #1
    jmp level_cleared
@open:
    sec
@done:
    rts
.endproc

.segment "RODATA"
; Stars needed to open each world (starThresholds; world 1 needs none).
world_stars: .byte 0, 10, 30, 50, 75, 100

.segment "ZEROPAGE"
star_count: .res 1
