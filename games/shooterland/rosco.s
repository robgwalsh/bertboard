; Rosco the raccoon (the package's Rosco class): after the lair delay he
; repeats a trip of period_ticks, out to the piggy bank and back. At the
; halfway point he takes steal_amount dollars. Each time the speed-up
; interval has passed, the trip is shortened to speedup_percent of itself
; (never below a second) and restarts.

.segment "CODE"

; Puts Rosco in his lair for the start of a level.
.proc rosco_start
    lda #0
    sta rosco_emerged
    sta rosco_cycle
    sta rosco_cycle + 1
    sta rosco_since
    sta rosco_since + 1
    sta rosco_steal_armed
    sta rosco_speedup_armed
    sta rosco_speedups
    jmp rosco_count_down
.endproc

; Moves Rosco to tick `ticks` (Rosco.tick).
.proc rosco_tick
    lda rosco_emerged
    bne @walking
    ; Still in the lair until ticks reach lair_ticks.
    lda ticks + 2
    bne @emerge
    lda ticks + 1
    cmp lair_ticks + 1
    bcc @lair
    bne @emerge
    lda ticks
    cmp lair_ticks
    bcs @emerge
@lair:
    rts
@emerge:
    lda #1
    sta rosco_emerged
    lda ticks           ; ticks since the lair delay...
    sec
    sbc lair_ticks
    sta dividend
    sta rosco_since
    lda ticks + 1
    sbc lair_ticks + 1
    sta dividend + 1
    sta rosco_since + 1
    lda ticks + 2
    sbc #0
    sta dividend + 2
    lda period_ticks    ; ...into the trip
    sta divisor
    lda period_ticks + 1
    sta divisor + 1
    jsr div24
    lda remainder
    sta rosco_cycle
    lda remainder + 1
    sta rosco_cycle + 1
    jmp @where
@walking:
    inc rosco_cycle
    bne :+
    inc rosco_cycle + 1
:   lda rosco_cycle
    cmp period_ticks
    lda rosco_cycle + 1
    sbc period_ticks + 1
    bcc :+
    lda #0              ; the trip starts over
    sta rosco_cycle
    sta rosco_cycle + 1
:   inc rosco_since
    bne @where
    inc rosco_since + 1
    bne @where
    dec rosco_since     ; it stays at $FFFF
    dec rosco_since + 1

@where:
    ; quarter = period / 4: going out along the top.
    lda period_ticks + 1
    sta s_temp + 1
    lda period_ticks
    lsr s_temp + 1
    ror a
    lsr s_temp + 1
    ror a
    sta s_temp          ; quarter
    lda rosco_cycle
    cmp s_temp
    lda rosco_cycle + 1
    sbc s_temp + 1
    bcs @past_quarter
    lda #1
    sta rosco_steal_armed
    jsr since_past_interval
    bcc @counted
    lda rosco_speedup_armed
    beq @counted
    jsr speed_up
    jmp @counted
@past_quarter:
    ; half = period / 2: coming down the side to the bank.
    lda period_ticks + 1
    lsr a
    sta s_temp + 1
    lda period_ticks
    ror a
    sta s_temp
    lda rosco_cycle
    cmp s_temp
    lda rosco_cycle + 1
    sbc s_temp + 1
    bcs @past_half
    lda #1
    sta rosco_steal_armed
    jmp @counted
@past_half:
    lda rosco_steal_armed
    beq :+
    lda #0
    sta rosco_steal_armed
    jsr steal
:   ; 4 cycle < 3 period: going back up the side; past it, along the top.
    lda rosco_cycle
    sta s_temp
    lda rosco_cycle + 1
    sta s_temp + 1
    asl s_temp
    rol s_temp + 1
    asl s_temp
    rol s_temp + 1      ; 4 cycle
    lda period_ticks
    asl a
    sta s_temp + 2
    lda period_ticks + 1
    rol a
    sta s_temp + 3
    lda s_temp + 2
    clc
    adc period_ticks
    sta s_temp + 2
    lda s_temp + 3
    adc period_ticks + 1
    sta s_temp + 3      ; 3 period
    lda s_temp
    cmp s_temp + 2
    lda s_temp + 1
    sbc s_temp + 3
    bcc @counted
    jsr since_past_interval
    bcc @counted
    lda #1
    sta rosco_speedup_armed
@counted:
    jmp rosco_count_down
.endproc

; Carry set if rosco_since > interval_ticks.
.proc since_past_interval
    lda interval_ticks
    cmp rosco_since
    lda interval_ticks + 1
    sbc rosco_since + 1 ; carry clear when interval < since...
    lda #0
    rol a
    eor #1
    lsr a               ; ...so the carry is turned over
    rts
.endproc

; Rosco takes his dollars.
.proc steal
    lda money
    sec
    sbc steal_amount
    sta money
    bcs :+
    dec money + 1
:   lda stat_stolen
    clc
    adc steal_amount
    sta stat_stolen
    bcc :+
    inc stat_stolen + 1
:   lda sim_events
    ora #EVENT_STOLE
    sta sim_events
    rts
.endproc

; The trip shrinks to speedup_percent of itself, at least a second, and
; restarts now.
.proc speed_up
    lda period_ms
    sta factor
    lda period_ms + 1
    sta factor + 1
    lda speedup_percent
    jsr mul16x8
    lda product
    sta dividend
    lda product + 1
    sta dividend + 1
    lda product + 2
    sta dividend + 2
    lda #100
    sta divisor
    lda #0
    sta divisor + 1
    jsr div24
    lda dividend + 1    ; at least MIN_PERIOD_MS
    cmp #>MIN_PERIOD_MS
    bcc @minimum
    bne @set
    lda dividend
    cmp #<MIN_PERIOD_MS
    bcs @set
@minimum:
    lda #<MIN_PERIOD_MS
    sta dividend
    lda #>MIN_PERIOD_MS
    sta dividend + 1
@set:
    lda dividend
    sta period_ms
    lda dividend + 1
    sta period_ms + 1
    jsr ms_to_ticks
    lda #0
    sta rosco_cycle
    sta rosco_cycle + 1
    sta rosco_since
    sta rosco_since + 1
    sta rosco_speedup_armed
    inc rosco_speedups
    rts
.endproc

; period_ticks = period_ms as 60ths of a second, rounded as the package
; rounds (msToTicks): (3 ms + 25) / 50, one less at the exact halves its
; floating point rounds down (levels.s lists them). At least 1.
.proc ms_to_ticks
    lda period_ms
    sta dividend
    lda period_ms + 1
    sta dividend + 1
    lda #0
    sta dividend + 2
    asl dividend        ; 2 ms...
    rol dividend + 1
    rol dividend + 2
    lda dividend        ; ...+ ms
    clc
    adc period_ms
    sta dividend
    lda dividend + 1
    adc period_ms + 1
    sta dividend + 1
    lda dividend + 2
    adc #0
    sta dividend + 2
    lda dividend        ; + 25
    clc
    adc #25
    sta dividend
    bcc :+
    inc dividend + 1
    bne :+
    inc dividend + 2
:   lda #50
    sta divisor
    lda #0
    sta divisor + 1
    jsr div24
    ldx #ROUND_DOWN_COUNT - 1
@exception:
    lda round_down_lo, x
    cmp period_ms
    bne @next
    lda round_down_hi, x
    cmp period_ms + 1
    bne @next
    lda dividend
    bne :+
    dec dividend + 1
:   dec dividend
    jmp @store
@next:
    dex
    bpl @exception
@store:
    lda dividend
    ora dividend + 1
    bne :+
    inc dividend        ; at least one tick
:   lda dividend
    sta period_ticks
    lda dividend + 1
    sta period_ticks + 1
    rts
.endproc

; rosco_countdown = whole seconds to the next speed-up: (interval - since)
; / 60, or 0 once it has passed.
.proc rosco_count_down
    lda interval_ticks
    sec
    sbc rosco_since
    sta dividend
    lda interval_ticks + 1
    sbc rosco_since + 1
    sta dividend + 1
    bcs :+
    lda #0
    sta rosco_countdown
    sta rosco_countdown + 1
    rts
:   lda #0
    sta dividend + 2
    lda #60
    sta divisor
    lda #0
    sta divisor + 1
    jsr div24
    lda dividend
    sta rosco_countdown
    lda dividend + 1
    sta rosco_countdown + 1
    rts
.endproc
