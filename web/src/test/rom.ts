/**
 * Builds an NROM iNES image around a program assembled by hand, for tests.
 * The program is placed at $8000, and every vector points there.
 */
export function nromImage(program: readonly number[]): Uint8Array<ArrayBuffer> {
  const header = [0x4e, 0x45, 0x53, 0x1a, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const prg = new Uint8Array(0x4000).fill(0xea);
  prg.set(program);
  prg.set([0x00, 0x80, 0x00, 0x80, 0x00, 0x80], 0x3ffa);
  const image = new Uint8Array(header.length + prg.length + 0x2000);
  image.set(header);
  image.set(prg, header.length);
  return image;
}

/**
 * Waits for the second vertical blank (the PPU ignores $2006 until it has
 * warmed up), writes colour $21 to palette entry 0, the backdrop, through
 * $2006/$2007, then loops forever. With rendering off the PPU shows the
 * palette entry the VRAM address points at, so the program points it away
 * from the palette again.
 */
export const BACKDROP_PROGRAM: readonly number[] = [
  [0x2c, 0x02, 0x20], // wait1: BIT PPUSTATUS
  [0x10, 0xfb], //       BPL wait1
  [0x2c, 0x02, 0x20], // wait2: BIT PPUSTATUS
  [0x10, 0xfb], //       BPL wait2
  [0xa9, 0x3f], //       LDA #$3F
  [0x8d, 0x06, 0x20], // STA PPUADDR
  [0xa9, 0x00], //       LDA #$00
  [0x8d, 0x06, 0x20], // STA PPUADDR
  [0xa9, 0x21], //       LDA #$21
  [0x8d, 0x07, 0x20], // STA PPUDATA
  [0xa9, 0x00], //       LDA #$00
  [0x8d, 0x06, 0x20], // STA PPUADDR
  [0x8d, 0x06, 0x20], // STA PPUADDR
  [0x4c, 0x21, 0x80], // loop: JMP loop
].flat();

/** Where {@link BACKDROP_PROGRAM} ends up looping. */
export const BACKDROP_LOOP = 0x8021;

/**
 * Plays a 440 Hz square wave on pulse 1 at full constant volume, then loops
 * forever. The period is 1789773 / (16 × 440) − 1 ≈ 253 ($0FD).
 */
export const TONE_PROGRAM: readonly number[] = [
  [0xa9, 0x01], //       LDA #$01
  [0x8d, 0x15, 0x40], // STA $4015: enable pulse 1
  [0xa9, 0xbf], //       LDA #$BF
  [0x8d, 0x00, 0x40], // STA $4000: 50% duty, constant volume 15
  [0xa9, 0xfd], //       LDA #$FD
  [0x8d, 0x02, 0x40], // STA $4002: period low
  [0xa9, 0x08], //       LDA #$08
  [0x8d, 0x03, 0x40], // STA $4003: period high 0, a long length
  [0x4c, 0x14, 0x80], // loop: JMP loop
].flat();

/**
 * Polls both controllers forever: strobes them through `$4016`, then reads
 * `$4016` and `$4017` ten times each, two past the buttons. With `samples`,
 * it first starts the DMC looping a one-byte sample at its fastest rate, so
 * sample DMA keeps interrupting the reads, as it does in games with DPCM.
 */
export function padsProgram({ samples }: { samples: boolean }): number[] {
  const dmc = samples
    ? [
        [0xa9, 0x4f], //       LDA #$4F
        [0x8d, 0x10, 0x40], // STA $4010: loop, rate 15
        [0xa9, 0x00], //       LDA #$00
        [0x8d, 0x12, 0x40], // STA $4012: sample at $C000
        [0x8d, 0x13, 0x40], // STA $4013: 1 byte long
        [0xa9, 0x10], //       LDA #$10
        [0x8d, 0x15, 0x40], // STA $4015: start the DMC
      ].flat()
    : [];
  const poll = 0x8000 + dmc.length;
  return [
    ...dmc,
    [0xa9, 0x01], //       poll: LDA #1
    [0x8d, 0x16, 0x40], // STA $4016: strobe high
    [0xa9, 0x00], //       LDA #0
    [0x8d, 0x16, 0x40], // STA $4016: strobe low, the buttons latched
    [0xa2, 0x0a], //       LDX #10
    [0xad, 0x16, 0x40], // read: LDA $4016
    [0xad, 0x17, 0x40], // LDA $4017
    [0xca], //             DEX
    [0xd0, 0xf7], //       BNE read
    [0x4c, poll & 0xff, poll >> 8], // JMP poll
  ].flat();
}
