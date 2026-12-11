# Conformance Scoreboard

<!-- Written by `nes conformance run --write` from crates/nes-conformance/scoreboard.json. Do not edit it by hand. -->

Every test ROM that judges an NES emulator by itself, run on this emulator's core. A test passes or fails on what the ROM reports, with no one looking at the picture or listening to the sound.

**540 of 540 tests pass (100.0%)** across 29 suites, as of 2026-12-11.

2 more tests run but are not counted: each [conflicts with another](#conflicting-tests), so no emulator can pass both.

## By part of the console

| | Part | Passed | Share |
|---|---|--:|--:|
| ✅ | CPU | 374 / 374 | 100.0% |
| ✅ | PPU | 69 / 69 | 100.0% |
| ✅ | APU | 34 / 34 | 100.0% |
| ✅ | DMA | 18 / 18 | 100.0% |
| ✅ | Cartridge | 45 / 45 | 100.0% |

## What fails

Nothing: every test counted passes.

## Conflicting tests

Consoles differ: chips changed between revisions, and some behaviour depends on the chip or even its temperature. Tests written on different consoles can therefore contradict each other, so that passing one means failing another. These tests still run and their results are kept, but they are not counted in the score. Each is listed with the test it contradicts and why both cannot pass.

### instr_test v5: `03-immediate`

Conflicts with **SingleStepTests nes6502 › $AB *LAX #imm**.

`ATX #n` (opcode `$AB`, also called `LAX #imm` or `LXA`) ORs A with a "magic" constant before ANDing it with the operand, and that constant differs from one CPU to another, even with its temperature. SingleStepTests recorded `$EE` from a real console, in 10,000 cases, and the core uses it; this test was written on a CPU whose constant was different. No one constant passes both.

Here it fails:

```text
failed #1
AB ATX #n
03-immediate
Failed
```

### sprite_overflow_tests: `5.Emulator`

Conflicts with **AccuracyCoin › Sprite Evaluation › OAM Corruption**.

Switching rendering off in the middle of a line and on again corrupts a row of sprite memory on the PPUs that AccuracyCoin and NESdev's errata describe, and AccuracyCoin checks it. Check #3 of this test switches rendering off at line 126, dot 17, which on those PPUs overwrites sprites 16 and 17, two of the sprites it then waits on to overflow. NESdev says the corruption depends on the PPU's revision and on how the CPU and PPU line up at power-on, so the console this test was written on in 2005 evidently did not show it.

Here it fails:

```text
failed #3
SPRITE OVERFLOW EMULATION
FAILED: #3
```

## Suites

| | Suite | By | What it checks | Passed |
|---|---|---|---|--:|
| ✅ | [AccuracyCoin](https://github.com/100thCoin/AccuracyCoin) | 100thCoin (Chris Siebert) | 147 tests of the CPU, PPU, APU and DMA in one ROM, from bus quirks to sprite evaluation's corners. | 147 / 147 |
| ✅ | [nestest](https://github.com/christopherpow/nes-test-roms/tree/95d8f621ae55cee0d09b91519a8989ae0e64753b/other) | kevtris | Every opcode, official then unofficial, checked against a golden log after each instruction. | 1 / 1 |
| ✅ | [SingleStepTests nes6502](https://github.com/SingleStepTests/65x02/tree/main/nes6502) | Tom Harte and contributors | 10,000 random cases per opcode, each checking every bus cycle, the registers and memory. | 244 / 244 |
| ✅ | [instr_test v5](https://github.com/christopherpow/nes-test-roms/tree/95d8f621ae55cee0d09b91519a8989ae0e64753b/instr_test-v5) | blargg (Shay Green) | Every instruction's results and flags, by addressing mode. | 15 / 15 (and 1 ⚖️) |
| ✅ | [instr_misc](https://github.com/christopherpow/nes-test-roms/tree/95d8f621ae55cee0d09b91519a8989ae0e64753b/instr_misc) | blargg (Shay Green) | Address wrapping and the dummy reads instructions make. | 4 / 4 |
| ✅ | [instr_timing](https://github.com/christopherpow/nes-test-roms/tree/95d8f621ae55cee0d09b91519a8989ae0e64753b/instr_timing) | blargg (Shay Green) | How many cycles each instruction and branch takes. | 2 / 2 |
| ✅ | [cpu_timing_test6](https://github.com/christopherpow/nes-test-roms/tree/95d8f621ae55cee0d09b91519a8989ae0e64753b/cpu_timing_test6) | blargg (Shay Green) | Instruction timing, page crossings included, timed against the PPU. | 1 / 1 |
| ✅ | [branch_timing_tests](https://github.com/christopherpow/nes-test-roms/tree/95d8f621ae55cee0d09b91519a8989ae0e64753b/branch_timing_tests) | blargg (Shay Green) | Branch timing, taken and not, across pages. | 3 / 3 |
| ✅ | [cpu_dummy_reads](https://github.com/christopherpow/nes-test-roms/tree/95d8f621ae55cee0d09b91519a8989ae0e64753b/cpu_dummy_reads) | blargg (Shay Green) | The extra reads indexed instructions make, seen through PPU registers. | 1 / 1 |
| ✅ | [cpu_dummy_writes](https://github.com/christopherpow/nes-test-roms/tree/95d8f621ae55cee0d09b91519a8989ae0e64753b/cpu_dummy_writes) | Joel Yliluoma (Bisqwit) | The extra writes read-modify-write instructions make. | 2 / 2 |
| ✅ | [cpu_exec_space](https://github.com/christopherpow/nes-test-roms/tree/95d8f621ae55cee0d09b91519a8989ae0e64753b/cpu_exec_space) | Joel Yliluoma (Bisqwit) | Running code from anywhere the CPU can address, I/O registers included. | 2 / 2 |
| ✅ | [cpu_interrupts_v2](https://github.com/christopherpow/nes-test-roms/tree/95d8f621ae55cee0d09b91519a8989ae0e64753b/cpu_interrupts_v2) | blargg (Shay Green) | Interrupt latency, and NMI and IRQ arriving during BRK, other interrupts and DMA. | 5 / 5 |
| ✅ | [cpu_reset](https://github.com/christopherpow/nes-test-roms/tree/95d8f621ae55cee0d09b91519a8989ae0e64753b/cpu_reset) | blargg (Shay Green) | What the reset button does to RAM and the registers. | 2 / 2 |
| ✅ | [blargg_ppu_tests](https://github.com/christopherpow/nes-test-roms/tree/95d8f621ae55cee0d09b91519a8989ae0e64753b/blargg_ppu_tests_2005.09.15b) | blargg (Shay Green) | Palette RAM, sprite RAM, VRAM access and when vblank clears. | 4 / 4 |
| ✅ | [sprite_hit_tests](https://github.com/christopherpow/nes-test-roms/tree/95d8f621ae55cee0d09b91519a8989ae0e64753b/sprite_hit_tests_2005.10.05) | blargg (Shay Green) | Sprite 0 hit: where it happens, flipping, clipping and its timing to the dot. | 11 / 11 |
| ✅ | [ppu_vbl_nmi](https://github.com/christopherpow/nes-test-roms/tree/95d8f621ae55cee0d09b91519a8989ae0e64753b/ppu_vbl_nmi) | blargg (Shay Green) | The vblank flag and NMI to the PPU dot, and the odd frame's skipped dot. | 10 / 10 |
| ✅ | [sprite_overflow_tests](https://github.com/christopherpow/nes-test-roms/tree/95d8f621ae55cee0d09b91519a8989ae0e64753b/sprite_overflow_tests) | blargg (Shay Green) | The sprite overflow flag, its timing and the hardware bug in how it is found. | 4 / 4 (and 1 ⚖️) |
| ✅ | [oam_read](https://github.com/christopherpow/nes-test-roms/tree/95d8f621ae55cee0d09b91519a8989ae0e64753b/oam_read) | blargg (Shay Green) | Reading sprite memory back through $2004. | 1 / 1 |
| ✅ | [oam_stress](https://github.com/christopherpow/nes-test-roms/tree/95d8f621ae55cee0d09b91519a8989ae0e64753b/oam_stress) | blargg (Shay Green) | Sprite memory under random reads and writes. | 1 / 1 |
| ✅ | [ppu_open_bus](https://github.com/christopherpow/nes-test-roms/tree/95d8f621ae55cee0d09b91519a8989ae0e64753b/ppu_open_bus) | blargg (Shay Green) | What the PPU's registers return for bits they do not drive, and how it fades. | 1 / 1 |
| ✅ | [test_ppu_read_buffer](https://github.com/christopherpow/nes-test-roms/tree/95d8f621ae55cee0d09b91519a8989ae0e64753b/ppu_read_buffer) | Joel Yliluoma (Bisqwit) | The $2007 read buffer, through every way of reaching it. | 1 / 1 |
| ✅ | [apu_test](https://github.com/christopherpow/nes-test-roms/tree/95d8f621ae55cee0d09b91519a8989ae0e64753b/apu_test) | blargg (Shay Green) | Length counters, the frame counter's interrupt and the DMC. | 8 / 8 |
| ✅ | [blargg_apu_2005](https://github.com/christopherpow/nes-test-roms/tree/95d8f621ae55cee0d09b91519a8989ae0e64753b/blargg_apu_2005.07.30) | blargg (Shay Green) | The frame counter timed to the cycle, and its state at power-up. | 11 / 11 |
| ✅ | [apu_reset](https://github.com/christopherpow/nes-test-roms/tree/95d8f621ae55cee0d09b91519a8989ae0e64753b/apu_reset) | blargg (Shay Green) | What the reset button does to the APU. | 6 / 6 |
| ✅ | [dmc_dma_during_read4](https://github.com/christopherpow/nes-test-roms/tree/95d8f621ae55cee0d09b91519a8989ae0e64753b/dmc_dma_during_read4) | blargg (Shay Green) | Sample DMA landing on register reads and writes. | 5 / 5 |
| ✅ | [sprdma_and_dmc_dma](https://github.com/christopherpow/nes-test-roms/tree/95d8f621ae55cee0d09b91519a8989ae0e64753b/sprdma_and_dmc_dma) | blargg (Shay Green) | Sample DMA during sprite DMA. | 2 / 2 |
| ✅ | [read_joy3](https://github.com/christopherpow/nes-test-roms/tree/95d8f621ae55cee0d09b91519a8989ae0e64753b/read_joy3) | blargg (Shay Green) | Reading the controller while sample DMA can corrupt a read, at every timing. | 1 / 1 |
| ✅ | [mmc3_test_2](https://github.com/christopherpow/nes-test-roms/tree/95d8f621ae55cee0d09b91519a8989ae0e64753b/mmc3_test_2) | blargg (Shay Green) | The MMC3's scanline counter and IRQ, down to the PPU dot. | 5 / 5 |
| ✅ | [Holy Mapperel](https://github.com/pinobatch/holy-mapperel) | Damian Yerrick | Each board's mirroring, ROM and RAM sizes, every bank of every window and its IRQ. | 40 / 40 |

## Every test

✅ passes, ❌ fails, ⚖️ conflicts with another test and is not counted.

<details>
<summary>✅ AccuracyCoin: 147 / 147</summary>

**CPU Behavior**

- ✅ `ROM is not writable`
- ✅ `RAM Mirroring`
- ✅ `PC Wraparound`
- ✅ `The Decimal Flag`
- ✅ `The B Flag`
- ✅ `Dummy read cycles`
- ✅ `Dummy write cycles`
- ✅ `Open Bus`
- ✅ `All NOP instructions`

**Addressing mode wraparound**

- ✅ `Absolute Indexed`
- ✅ `Zero Page Indexed`
- ✅ `Indirect`
- ✅ `Indirect, X`
- ✅ `Indirect, Y`
- ✅ `Relative`

**Unofficial Instructions SLO**

- ✅ `$03 SLO Indirect,X`
- ✅ `$07 SLO Zero Page`
- ✅ `$0F SLO Absolute`
- ✅ `$13 SLO Indirect,Y`
- ✅ `$17 SLO Zero Page,X`
- ✅ `$1B SLO Absolute,Y`
- ✅ `$1F SLO Absolute,X`

**Unofficial Instructions RLA**

- ✅ `$23 RLA Indirect,X`
- ✅ `$27 RLA Zero Page`
- ✅ `$2F RLA Absolute`
- ✅ `$33 RLA Indirect,Y`
- ✅ `$37 RLA Zero Page,X`
- ✅ `$3B RLA Absolute,Y`
- ✅ `$3F RLA Absolute,X`

**Unofficial Instructions SRE**

- ✅ `$43 SRE Indirect,X`
- ✅ `$47 SRE Zero Page`
- ✅ `$4F SRE Absolute`
- ✅ `$53 SRE Indirect,Y`
- ✅ `$57 SRE Zero Page,X`
- ✅ `$5B SRE Absolute,Y`
- ✅ `$5F SRE Absolute,X`

**Unofficial Instructions RRA**

- ✅ `$63 RRA Indirect,X`
- ✅ `$67 RRA Zero Page`
- ✅ `$6F RRA Absolute`
- ✅ `$73 RRA Indirect,Y`
- ✅ `$77 RRA Zero Page,X`
- ✅ `$7B RRA Absolute,Y`
- ✅ `$7F RRA Absolute,X`

**Unofficial Instructions *AX**

- ✅ `$83 SAX Indirect,X`
- ✅ `$87 SAX Zero Page`
- ✅ `$8F SAX Absolute`
- ✅ `$97 SAX Zero Page,Y`
- ✅ `$A3 LAX Indirect,X`
- ✅ `$A7 LAX Zero Page`
- ✅ `$AF LAX Absolute`
- ✅ `$B3 LAX Indirect,Y`
- ✅ `$B7 LAX Zero Page,Y`
- ✅ `$BF LAX Absolute,Y`

**Unofficial Instructions DCP**

- ✅ `$C3 DCP Indirect,X`
- ✅ `$C7 DCP Zero Page`
- ✅ `$CF DCP Absolute`
- ✅ `$D3 DCP Indirect,Y`
- ✅ `$D7 DCP Zero Page,X`
- ✅ `$DB DCP Absolute,Y`
- ✅ `$DF DCP Absolute,X`

**Unofficial Instructions ISC**

- ✅ `$E3 ISC Indirect,X`
- ✅ `$E7 ISC Zero Page`
- ✅ `$EF ISC Absolute`
- ✅ `$F3 ISC Indirect,Y`
- ✅ `$F7 ISC Zero Page,X`
- ✅ `$FB ISC Absolute,Y`
- ✅ `$FF ISC Absolute,X`

**Unofficial Instructions SH***

- ✅ `$93 SHA Indirect,Y`
- ✅ `$9F SHA Absolute,Y`
- ✅ `$9B SHS Absolute,Y`
- ✅ `$9C SHY Absolute,X`
- ✅ `$9E SHX Absolute,Y`
- ✅ `$BB LAE Absolute,Y`

**Unofficial Immediates**

- ✅ `$0B ANC Immediate`
- ✅ `$2B ANC Immediate`
- ✅ `$4B ASR Immediate`
- ✅ `$6B ARR Immediate`
- ✅ `$8B ANE Immediate`
- ✅ `$AB LXA Immediate`
- ✅ `$CB AXS Immediate`
- ✅ `$EB SBC Immediate`

**CPU Interrupts**

- ✅ `Interrupt flag latency`
- ✅ `NMI Overlap BRK`
- ✅ `NMI Overlap IRQ`

**APU Registers and DMA tests**

- ✅ `DMA + Open Bus`
- ✅ `DMA + $2002 Read`
- ✅ `DMA + $2007 Read`
- ✅ `DMA + $2007 Write`
- ✅ `DMA + $4015 Read`
- ✅ `DMA + $4016 Read`
- ✅ `DMC DMA Bus Conflicts`
- ✅ `DMC DMA + OAM DMA`
- ✅ `Explicit DMA Abort`
- ✅ `Implicit DMA Abort`

**APU Tests**

- ✅ `Length Counter`
- ✅ `Length Table`
- ✅ `Frame Counter IRQ`
- ✅ `Frame Counter 4-step`
- ✅ `Frame Counter 5-step`
- ✅ `Delta Modulation Channel`
- ✅ `APU Register Activation`
- ✅ `Controller Strobing`
- ✅ `Controller Clocking`

**CPU Behavior 2**

- ✅ `Instruction Timing`
- ✅ `Implied Dummy Reads`
- ✅ `Branch Dummy Reads`
- ✅ `JSR Edge Cases`
- ✅ `Internal Data Bus`
- ✅ `DMA Landing on Write`
- ✅ `DMC Reload Timing`
- ✅ `DMC Playback Rate`

**PPU Behavior**

- ✅ `CHR ROM is not writable`
- ✅ `PPU Register Mirroring`
- ✅ `PPU Register Open Bus`
- ✅ `PPU Read Buffer`
- ✅ `Palette RAM Quirks`

**PPU VBlank Timing**

- ✅ `VBlank beginning`
- ✅ `VBlank end`
- ✅ `NMI Control`
- ✅ `NMI Timing`
- ✅ `NMI Suppression`
- ✅ `NMI at VBlank end`
- ✅ `NMI disabled at VBlank`

**Sprite Evaluation**

- ✅ `Sprite overflow behavior`
- ✅ `Sprite 0 Hit behavior`
- ✅ `$2002 flag timing`
- ✅ `Suddenly Resize Sprite`
- ✅ `Misaligned OAM DMA`
- ✅ `Arbitrary Sprite zero`
- ✅ `Misaligned OAM behavior`
- ✅ `OAM Corruption`

**PPU Misc.**

- ✅ `t Register Quirks`
- ✅ `Address $2004 behavior`
- ✅ `INC $4014`
- ✅ `Rendering Flag Behavior`
- ✅ `$2007 read w/ rendering`
- ✅ `$2004 Stress Test`
- ✅ `$2007 Stress Test`

**Advanced Background Evaluation**

- ✅ `Attributes As Tiles`
- ✅ `Stale BG Shift Registers`
- ✅ `BG Serial In`
- ✅ `ALE + Read`
- ✅ `Hybrid Addresses`

**Advanced Sprite Evaluation**

- ✅ `Sprites On Scanline 0`
- ✅ `Stale Sprite Shift Regs`
- ✅ `Frozen OAM2 Increment`
- ✅ `Misaligned OAM2 Address`

</details>

<details>
<summary>✅ nestest: 1 / 1</summary>

- ✅ `golden log`

</details>

<details>
<summary>✅ SingleStepTests nes6502: 244 / 244</summary>

**Official opcodes**

- ✅ `$00 BRK`
- ✅ `$01 ORA (zp,X)`
- ✅ `$05 ORA zp`
- ✅ `$06 ASL zp`
- ✅ `$08 PHP`
- ✅ `$09 ORA #imm`
- ✅ `$0A ASL A`
- ✅ `$0D ORA abs`
- ✅ `$0E ASL abs`
- ✅ `$10 BPL rel`
- ✅ `$11 ORA (zp),Y`
- ✅ `$15 ORA zp,X`
- ✅ `$16 ASL zp,X`
- ✅ `$18 CLC`
- ✅ `$19 ORA abs,Y`
- ✅ `$1D ORA abs,X`
- ✅ `$1E ASL abs,X`
- ✅ `$20 JSR abs`
- ✅ `$21 AND (zp,X)`
- ✅ `$24 BIT zp`
- ✅ `$25 AND zp`
- ✅ `$26 ROL zp`
- ✅ `$28 PLP`
- ✅ `$29 AND #imm`
- ✅ `$2A ROL A`
- ✅ `$2C BIT abs`
- ✅ `$2D AND abs`
- ✅ `$2E ROL abs`
- ✅ `$30 BMI rel`
- ✅ `$31 AND (zp),Y`
- ✅ `$35 AND zp,X`
- ✅ `$36 ROL zp,X`
- ✅ `$38 SEC`
- ✅ `$39 AND abs,Y`
- ✅ `$3D AND abs,X`
- ✅ `$3E ROL abs,X`
- ✅ `$40 RTI`
- ✅ `$41 EOR (zp,X)`
- ✅ `$45 EOR zp`
- ✅ `$46 LSR zp`
- ✅ `$48 PHA`
- ✅ `$49 EOR #imm`
- ✅ `$4A LSR A`
- ✅ `$4C JMP abs`
- ✅ `$4D EOR abs`
- ✅ `$4E LSR abs`
- ✅ `$50 BVC rel`
- ✅ `$51 EOR (zp),Y`
- ✅ `$55 EOR zp,X`
- ✅ `$56 LSR zp,X`
- ✅ `$58 CLI`
- ✅ `$59 EOR abs,Y`
- ✅ `$5D EOR abs,X`
- ✅ `$5E LSR abs,X`
- ✅ `$60 RTS`
- ✅ `$61 ADC (zp,X)`
- ✅ `$65 ADC zp`
- ✅ `$66 ROR zp`
- ✅ `$68 PLA`
- ✅ `$69 ADC #imm`
- ✅ `$6A ROR A`
- ✅ `$6C JMP (abs)`
- ✅ `$6D ADC abs`
- ✅ `$6E ROR abs`
- ✅ `$70 BVS rel`
- ✅ `$71 ADC (zp),Y`
- ✅ `$75 ADC zp,X`
- ✅ `$76 ROR zp,X`
- ✅ `$78 SEI`
- ✅ `$79 ADC abs,Y`
- ✅ `$7D ADC abs,X`
- ✅ `$7E ROR abs,X`
- ✅ `$81 STA (zp,X)`
- ✅ `$84 STY zp`
- ✅ `$85 STA zp`
- ✅ `$86 STX zp`
- ✅ `$88 DEY`
- ✅ `$8A TXA`
- ✅ `$8C STY abs`
- ✅ `$8D STA abs`
- ✅ `$8E STX abs`
- ✅ `$90 BCC rel`
- ✅ `$91 STA (zp),Y`
- ✅ `$94 STY zp,X`
- ✅ `$95 STA zp,X`
- ✅ `$96 STX zp,Y`
- ✅ `$98 TYA`
- ✅ `$99 STA abs,Y`
- ✅ `$9A TXS`
- ✅ `$9D STA abs,X`
- ✅ `$A0 LDY #imm`
- ✅ `$A1 LDA (zp,X)`
- ✅ `$A2 LDX #imm`
- ✅ `$A4 LDY zp`
- ✅ `$A5 LDA zp`
- ✅ `$A6 LDX zp`
- ✅ `$A8 TAY`
- ✅ `$A9 LDA #imm`
- ✅ `$AA TAX`
- ✅ `$AC LDY abs`
- ✅ `$AD LDA abs`
- ✅ `$AE LDX abs`
- ✅ `$B0 BCS rel`
- ✅ `$B1 LDA (zp),Y`
- ✅ `$B4 LDY zp,X`
- ✅ `$B5 LDA zp,X`
- ✅ `$B6 LDX zp,Y`
- ✅ `$B8 CLV`
- ✅ `$B9 LDA abs,Y`
- ✅ `$BA TSX`
- ✅ `$BC LDY abs,X`
- ✅ `$BD LDA abs,X`
- ✅ `$BE LDX abs,Y`
- ✅ `$C0 CPY #imm`
- ✅ `$C1 CMP (zp,X)`
- ✅ `$C4 CPY zp`
- ✅ `$C5 CMP zp`
- ✅ `$C6 DEC zp`
- ✅ `$C8 INY`
- ✅ `$C9 CMP #imm`
- ✅ `$CA DEX`
- ✅ `$CC CPY abs`
- ✅ `$CD CMP abs`
- ✅ `$CE DEC abs`
- ✅ `$D0 BNE rel`
- ✅ `$D1 CMP (zp),Y`
- ✅ `$D5 CMP zp,X`
- ✅ `$D6 DEC zp,X`
- ✅ `$D8 CLD`
- ✅ `$D9 CMP abs,Y`
- ✅ `$DD CMP abs,X`
- ✅ `$DE DEC abs,X`
- ✅ `$E0 CPX #imm`
- ✅ `$E1 SBC (zp,X)`
- ✅ `$E4 CPX zp`
- ✅ `$E5 SBC zp`
- ✅ `$E6 INC zp`
- ✅ `$E8 INX`
- ✅ `$E9 SBC #imm`
- ✅ `$EA NOP`
- ✅ `$EC CPX abs`
- ✅ `$ED SBC abs`
- ✅ `$EE INC abs`
- ✅ `$F0 BEQ rel`
- ✅ `$F1 SBC (zp),Y`
- ✅ `$F5 SBC zp,X`
- ✅ `$F6 INC zp,X`
- ✅ `$F8 SED`
- ✅ `$F9 SBC abs,Y`
- ✅ `$FD SBC abs,X`
- ✅ `$FE INC abs,X`

**Unofficial opcodes**

- ✅ `$03 *SLO (zp,X)`
- ✅ `$04 *NOP zp`
- ✅ `$07 *SLO zp`
- ✅ `$0B *ANC #imm`
- ✅ `$0C *NOP abs`
- ✅ `$0F *SLO abs`
- ✅ `$13 *SLO (zp),Y`
- ✅ `$14 *NOP zp,X`
- ✅ `$17 *SLO zp,X`
- ✅ `$1A *NOP`
- ✅ `$1B *SLO abs,Y`
- ✅ `$1C *NOP abs,X`
- ✅ `$1F *SLO abs,X`
- ✅ `$23 *RLA (zp,X)`
- ✅ `$27 *RLA zp`
- ✅ `$2B *ANC #imm`
- ✅ `$2F *RLA abs`
- ✅ `$33 *RLA (zp),Y`
- ✅ `$34 *NOP zp,X`
- ✅ `$37 *RLA zp,X`
- ✅ `$3A *NOP`
- ✅ `$3B *RLA abs,Y`
- ✅ `$3C *NOP abs,X`
- ✅ `$3F *RLA abs,X`
- ✅ `$43 *SRE (zp,X)`
- ✅ `$44 *NOP zp`
- ✅ `$47 *SRE zp`
- ✅ `$4B *ALR #imm`
- ✅ `$4F *SRE abs`
- ✅ `$53 *SRE (zp),Y`
- ✅ `$54 *NOP zp,X`
- ✅ `$57 *SRE zp,X`
- ✅ `$5A *NOP`
- ✅ `$5B *SRE abs,Y`
- ✅ `$5C *NOP abs,X`
- ✅ `$5F *SRE abs,X`
- ✅ `$63 *RRA (zp,X)`
- ✅ `$64 *NOP zp`
- ✅ `$67 *RRA zp`
- ✅ `$6B *ARR #imm`
- ✅ `$6F *RRA abs`
- ✅ `$73 *RRA (zp),Y`
- ✅ `$74 *NOP zp,X`
- ✅ `$77 *RRA zp,X`
- ✅ `$7A *NOP`
- ✅ `$7B *RRA abs,Y`
- ✅ `$7C *NOP abs,X`
- ✅ `$7F *RRA abs,X`
- ✅ `$80 *NOP #imm`
- ✅ `$82 *NOP #imm`
- ✅ `$83 *SAX (zp,X)`
- ✅ `$87 *SAX zp`
- ✅ `$89 *NOP #imm`
- ✅ `$8B *XAA #imm`
- ✅ `$8F *SAX abs`
- ✅ `$93 *AHX (zp),Y`
- ✅ `$97 *SAX zp,Y`
- ✅ `$9B *TAS abs,Y`
- ✅ `$9C *SHY abs,X`
- ✅ `$9E *SHX abs,Y`
- ✅ `$9F *AHX abs,Y`
- ✅ `$A3 *LAX (zp,X)`
- ✅ `$A7 *LAX zp`
- ✅ `$AB *LAX #imm`
- ✅ `$AF *LAX abs`
- ✅ `$B3 *LAX (zp),Y`
- ✅ `$B7 *LAX zp,Y`
- ✅ `$BB *LAS abs,Y`
- ✅ `$BF *LAX abs,Y`
- ✅ `$C2 *NOP #imm`
- ✅ `$C3 *DCP (zp,X)`
- ✅ `$C7 *DCP zp`
- ✅ `$CB *AXS #imm`
- ✅ `$CF *DCP abs`
- ✅ `$D3 *DCP (zp),Y`
- ✅ `$D4 *NOP zp,X`
- ✅ `$D7 *DCP zp,X`
- ✅ `$DA *NOP`
- ✅ `$DB *DCP abs,Y`
- ✅ `$DC *NOP abs,X`
- ✅ `$DF *DCP abs,X`
- ✅ `$E2 *NOP #imm`
- ✅ `$E3 *ISC (zp,X)`
- ✅ `$E7 *ISC zp`
- ✅ `$EB *SBC #imm`
- ✅ `$EF *ISC abs`
- ✅ `$F3 *ISC (zp),Y`
- ✅ `$F4 *NOP zp,X`
- ✅ `$F7 *ISC zp,X`
- ✅ `$FA *NOP`
- ✅ `$FB *ISC abs,Y`
- ✅ `$FC *NOP abs,X`
- ✅ `$FF *ISC abs,X`

</details>

<details>
<summary>✅ instr_test v5: 15 / 15</summary>

- ✅ `01-basics`
- ✅ `02-implied`
- ⚖️ `03-immediate`
- ✅ `04-zero_page`
- ✅ `05-zp_xy`
- ✅ `06-absolute`
- ✅ `07-abs_xy`
- ✅ `08-ind_x`
- ✅ `09-ind_y`
- ✅ `10-branches`
- ✅ `11-stack`
- ✅ `12-jmp_jsr`
- ✅ `13-rts`
- ✅ `14-rti`
- ✅ `15-brk`
- ✅ `16-special`

</details>

<details>
<summary>✅ instr_misc: 4 / 4</summary>

- ✅ `01-abs_x_wrap`
- ✅ `02-branch_wrap`
- ✅ `03-dummy_reads`
- ✅ `04-dummy_reads_apu`

</details>

<details>
<summary>✅ instr_timing: 2 / 2</summary>

- ✅ `1-instr_timing`
- ✅ `2-branch_timing`

</details>

<details>
<summary>✅ cpu_timing_test6: 1 / 1</summary>

- ✅ `cpu_timing_test`

</details>

<details>
<summary>✅ branch_timing_tests: 3 / 3</summary>

- ✅ `1.Branch_Basics`
- ✅ `2.Backward_Branch`
- ✅ `3.Forward_Branch`

</details>

<details>
<summary>✅ cpu_dummy_reads: 1 / 1</summary>

- ✅ `cpu_dummy_reads`

</details>

<details>
<summary>✅ cpu_dummy_writes: 2 / 2</summary>

- ✅ `cpu_dummy_writes_oam`
- ✅ `cpu_dummy_writes_ppumem`

</details>

<details>
<summary>✅ cpu_exec_space: 2 / 2</summary>

- ✅ `test_cpu_exec_space_apu`
- ✅ `test_cpu_exec_space_ppuio`

</details>

<details>
<summary>✅ cpu_interrupts_v2: 5 / 5</summary>

- ✅ `1-cli_latency`
- ✅ `2-nmi_and_brk`
- ✅ `3-nmi_and_irq`
- ✅ `4-irq_and_dma`
- ✅ `5-branch_delays_irq`

</details>

<details>
<summary>✅ cpu_reset: 2 / 2</summary>

- ✅ `ram_after_reset`
- ✅ `registers`

</details>

<details>
<summary>✅ blargg_ppu_tests: 4 / 4</summary>

- ✅ `palette_ram`
- ✅ `sprite_ram`
- ✅ `vbl_clear_time`
- ✅ `vram_access`

</details>

<details>
<summary>✅ sprite_hit_tests: 11 / 11</summary>

- ✅ `01.basics`
- ✅ `02.alignment`
- ✅ `03.corners`
- ✅ `04.flip`
- ✅ `05.left_clip`
- ✅ `06.right_edge`
- ✅ `07.screen_bottom`
- ✅ `08.double_height`
- ✅ `09.timing_basics`
- ✅ `10.timing_order`
- ✅ `11.edge_timing`

</details>

<details>
<summary>✅ ppu_vbl_nmi: 10 / 10</summary>

- ✅ `01-vbl_basics`
- ✅ `02-vbl_set_time`
- ✅ `03-vbl_clear_time`
- ✅ `04-nmi_control`
- ✅ `05-nmi_timing`
- ✅ `06-suppression`
- ✅ `07-nmi_on_timing`
- ✅ `08-nmi_off_timing`
- ✅ `09-even_odd_frames`
- ✅ `10-even_odd_timing`

</details>

<details>
<summary>✅ sprite_overflow_tests: 4 / 4</summary>

- ✅ `1.Basics`
- ✅ `2.Details`
- ✅ `3.Timing`
- ✅ `4.Obscure`
- ⚖️ `5.Emulator`

</details>

<details>
<summary>✅ oam_read: 1 / 1</summary>

- ✅ `oam_read`

</details>

<details>
<summary>✅ oam_stress: 1 / 1</summary>

- ✅ `oam_stress`

</details>

<details>
<summary>✅ ppu_open_bus: 1 / 1</summary>

- ✅ `ppu_open_bus`

</details>

<details>
<summary>✅ test_ppu_read_buffer: 1 / 1</summary>

- ✅ `test_ppu_read_buffer`

</details>

<details>
<summary>✅ apu_test: 8 / 8</summary>

- ✅ `1-len_ctr`
- ✅ `2-len_table`
- ✅ `3-irq_flag`
- ✅ `4-jitter`
- ✅ `5-len_timing`
- ✅ `6-irq_flag_timing`
- ✅ `7-dmc_basics`
- ✅ `8-dmc_rates`

</details>

<details>
<summary>✅ blargg_apu_2005: 11 / 11</summary>

- ✅ `01.len_ctr`
- ✅ `02.len_table`
- ✅ `03.irq_flag`
- ✅ `04.clock_jitter`
- ✅ `05.len_timing_mode0`
- ✅ `06.len_timing_mode1`
- ✅ `07.irq_flag_timing`
- ✅ `08.irq_timing`
- ✅ `09.reset_timing`
- ✅ `10.len_halt_timing`
- ✅ `11.len_reload_timing`

</details>

<details>
<summary>✅ apu_reset: 6 / 6</summary>

- ✅ `4015_cleared`
- ✅ `4017_timing`
- ✅ `4017_written`
- ✅ `irq_flag_cleared`
- ✅ `len_ctrs_enabled`
- ✅ `works_immediately`

</details>

<details>
<summary>✅ dmc_dma_during_read4: 5 / 5</summary>

- ✅ `dma_2007_read`
- ✅ `dma_2007_write`
- ✅ `dma_4016_read`
- ✅ `double_2007_read`
- ✅ `read_write_2007`

</details>

<details>
<summary>✅ sprdma_and_dmc_dma: 2 / 2</summary>

- ✅ `sprdma_and_dmc_dma`
- ✅ `sprdma_and_dmc_dma_512`

</details>

<details>
<summary>✅ read_joy3: 1 / 1</summary>

- ✅ `thorough_test`

</details>

<details>
<summary>✅ mmc3_test_2: 5 / 5</summary>

- ✅ `1-clocking`
- ✅ `2-details`
- ✅ `3-A12_clocking`
- ✅ `4-scanline_timing`
- ✅ `5-MMC3`

</details>

<details>
<summary>✅ Holy Mapperel: 40 / 40</summary>

- ✅ `M0_P32K_C8K_V`
- ✅ `M0_P32K_CR32K_V`
- ✅ `M0_P32K_CR8K_V`
- ✅ `M1_P128K`
- ✅ `M1_P128K_C128K`
- ✅ `M1_P128K_C128K_S8K`
- ✅ `M1_P128K_C128K_W8K`
- ✅ `M1_P128K_C32K`
- ✅ `M1_P128K_C32K_S8K`
- ✅ `M1_P128K_C32K_W8K`
- ✅ `M1_P128K_CR8K`
- ✅ `M1_P512K_CR8K_S32K`
- ✅ `M1_P512K_CR8K_S8K`
- ✅ `M1_P512K_S32K`
- ✅ `M1_P512K_S8K`
- ✅ `M2_P128K_CR8K_V`
- ✅ `M2_P128K_V`
- ✅ `M3_P32K_C32K_H`
- ✅ `M4_P128K`
- ✅ `M4_P128K_CR32K`
- ✅ `M4_P128K_CR8K`
- ✅ `M4_P256K_C256K`
- ✅ `M7_P128K`
- ✅ `M7_P128K_CR8K`
- ✅ `M9_P128K_C64K`
- ✅ `M10_P128K_C64K_S8K`
- ✅ `M10_P128K_C64K_W8K`
- ✅ `M11_P64K_C64K_V`
- ✅ `M11_P64K_CR32K_V`
- ✅ `M28_P512K`
- ✅ `M28_P512K_CR32K`
- ✅ `M34_P128K_CR8K_H`
- ✅ `M34_P128K_H`
- ✅ `M66_P64K_C16K_V`
- ✅ `M69_P128K_C64K_S8K`
- ✅ `M69_P128K_C64K_W8K`
- ✅ `M78.3_P128K_C64K`
- ✅ `M118_P128K_C64K`
- ✅ `M180_P128K_CR8K_H`
- ✅ `M180_P128K_H`

</details>

## History

The score on each day it changed. The total moves when tests are added, or set aside as conflicting.

| Date | Passed | Share |
|---|--:|--:|
| 2026-12-09 | 493 / 542 | 90.9% |
| 2026-12-10 | 540 / 542 | 99.6% |
| 2026-12-11 | 540 / 540 | 100.0% |

## Left out

Christopher Pow's collection holds more test ROMs than are run here. These are left out:

- **Demos and visual tests: a person has to look at the picture**: `other`, `240pee`, `MMC1_A12`, `blargg_litewall`, `full_palette`, `m22chrbankingtest`, `nes15-1.0.0`, `nmi_sync`, `nrom368`, `ny2011`, `scanline`, `scanline-a1`, `scrolltest`, `spritecans-2011`, `stars_se`, `stomper`, `stress`, `tutor`, `tvpassfail`, `window5`, `dpcmletterbox`, `read_joy3/count_errors.nes`, `read_joy3/count_errors_fast.nes`
- **Sound tests: a person has to listen**: `apu_mixer`, `volume_tests`, `soundtest`, `dmc_tests`
- **A person has to hold the controller, the paddle or the Zapper**: `read_joy3/test_buttons.nes`, `PaddleTest3`, `vaus-test`
- **For PAL consoles; this one is NTSC**: `pal_apu_tests`
- **Chips that differ between consoles, or variants not modelled here**: `blargg_ppu_tests_2005.09.15b/power_up_palette.nes`, `mmc3_test_2/rom_singles/6-MMC3_alt.nes`
- **For boards not emulated yet, and with no result a program can read**: `mmc5test`, `mmc5test_v2`, `exram`
- **Earlier versions, or all-in-one builds, of tests scored here**: `instr_test-v3`, `nes_instr_test`, `blargg_nes_cpu_test5`, `mmc3_test`, `mmc3_irq_tests`, `vbl_nmi_timing`, `instr_test-v5/all_instrs.nes`, `instr_test-v5/official_only.nes`, `instr_misc/instr_misc.nes`, `instr_timing/instr_timing.nes`, `cpu_interrupts_v2/cpu_interrupts.nes`, `ppu_vbl_nmi/ppu_vbl_nmi.nes`, `apu_test/apu_test.nes`
