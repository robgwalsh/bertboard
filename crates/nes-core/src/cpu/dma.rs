//! The 2A03's two DMA units, which take over the bus from the CPU.
//!
//! - **Sprite (OAM) DMA** copies a page of CPU memory into the PPU's object
//!   attribute memory. A write of `$XX` to [`OAM_DMA`] schedules a copy of
//!   `$XX00`–`$XXFF` to `$2004` (OAMDATA).
//! - **Sample (DMC) DMA** fetches one byte for the APU's DMC channel whenever
//!   its sample buffer runs empty. The board asks for it through
//!   [`Bus::dmc_dma_request`].
//!
//! Either unit halts the CPU at its next read cycle (the 2A03 cannot halt its
//! CPU during a write) and then works cycle by cycle:
//!
//! - The first cycle is the *halt*, in which the halted CPU repeats the read
//!   it was about to make. On the 2A03 that repeated read is visible on the
//!   bus, side effects and all.
//! - Get and put cycles alternate: they are the two halves of each APU clock.
//!   DMA can only read on a get cycle and only write on a put cycle. A cycle
//!   on which no unit can do anything is an *alignment* cycle, another
//!   repeated read.
//! - Sprite DMA makes 256 pairs of a read and a write to `$2004`: 513 or 514
//!   cycles in all.
//! - Sample DMA spends one more *dummy* cycle after its halt, then reads its
//!   byte on the next get cycle: 3 or 4 cycles in all. Its read takes
//!   precedence over sprite DMA's, which waits and may need to realign, but
//!   the idle cycles of the two units overlap.
//!
//! Then the CPU makes the read it was halted on.
//!
//! The real 2A03 powers up with cycle 0 as a get or a put cycle at random;
//! this emulator fixes cycle 0 as a get cycle so that runs are reproducible.
//! The halted CPU keeps its address on its own lines, which the 2A03 uses to
//! decode its registers ([`Bus::cpu_halted`]), so DMA reads conflict with
//! them only when the CPU was halted reading `$4000`–`$401F`.
//!
//! A sample that stops at an unlucky moment leaves a one-cycle, *aborted*
//! request: the DMC decides that ([`Bus::dmc_dma_request`]), and this unit
//! halts the CPU for it like any other.
//!
//! Reference: <https://www.nesdev.org/wiki/DMA>

use super::execute::Exec;
use crate::bus::{Bus, DmaUnit, ReadKind, WriteKind};

/// The 2A03 register that starts a sprite DMA.
pub(super) const OAM_DMA: u16 = 0x4014;

/// OAMDATA, the PPU register sprite DMA writes every byte to.
const OAM_DATA: u16 = 0x2004;

/// Cycles sample DMA spends before it can read: its halt and its dummy cycle.
const DMC_SETUP_CYCLES: u8 = 2;

/// A sprite DMA copy in progress.
#[derive(Debug, Clone, Copy)]
struct OamCopy {
    page: u8,
    /// How many bytes have been written to OAM so far.
    copied: u16,
    /// The byte read and not yet written.
    latched: Option<u8>,
}

impl OamCopy {
    const LEN: u16 = 256;

    const fn new(page: u8) -> Self {
        Self {
            page,
            copied: 0,
            latched: None,
        }
    }

    const fn is_done(self) -> bool {
        self.copied == Self::LEN
    }

    /// The address of the next byte to read, if one is due.
    fn next_read(self) -> Option<u16> {
        let [low, _] = self.copied.to_le_bytes();
        (self.latched.is_none() && !self.is_done()).then(|| u16::from_le_bytes([low, self.page]))
    }
}

/// What the DMA units do with one cycle.
#[derive(Debug, Clone, Copy)]
enum Action {
    /// Sample DMA reads its byte.
    DmcRead(u16),
    /// Sprite DMA reads the next byte to copy.
    OamRead(u16),
    /// Sprite DMA writes the byte it read to OAMDATA.
    OamWrite(u8),
    /// No unit can work: the halted CPU repeats its read. The cycle is put
    /// down to this unit.
    Idle(DmaUnit),
}

impl<B: Bus> Exec<'_, B> {
    /// Runs the DMA units while they hold the CPU halted. `halted_addr` is the
    /// address of the read the CPU was about to make.
    pub(super) fn dma(&mut self, halted_addr: u16) {
        self.bus.cpu_halted(Some(halted_addr));
        self.run_dma(halted_addr);
        self.bus.cpu_halted(None);
    }

    fn run_dma(&mut self, halted_addr: u16) {
        let mut oam = self.cpu.oam_dma.take().map(OamCopy::new);
        // Cycles sample DMA has spent since its halt, while it wants a byte.
        let mut dmc: Option<u8> = None;
        let mut halt = true;
        loop {
            if dmc.is_none() && self.bus.dmc_dma_request().is_some() {
                dmc = Some(0);
            }
            let get = is_get_cycle(self.cpu.cycles);
            let idle_unit = if oam.is_some_and(|copy| !copy.is_done()) {
                DmaUnit::Oam
            } else {
                DmaUnit::Dmc
            };
            let action = if halt {
                Action::Idle(idle_unit)
            } else if get && dmc.is_some_and(|spent| spent >= DMC_SETUP_CYCLES) {
                // Only the CPU can withdraw the request (by writing $4015), and
                // it is halted, so the request is still there.
                self.bus
                    .dmc_dma_request()
                    .map_or(Action::Idle(DmaUnit::Dmc), Action::DmcRead)
            } else if let Some(addr) = oam.and_then(OamCopy::next_read).filter(|_| get) {
                Action::OamRead(addr)
            } else if let Some(data) = oam.and_then(|copy| copy.latched).filter(|_| !get) {
                Action::OamWrite(data)
            } else {
                Action::Idle(idle_unit)
            };

            match action {
                Action::DmcRead(addr) => {
                    let data = self.cycle_read(addr, ReadKind::Dma(DmaUnit::Dmc));
                    self.bus.dmc_dma_complete(data);
                }
                Action::OamRead(addr) => {
                    let data = self.cycle_read(addr, ReadKind::Dma(DmaUnit::Oam));
                    if let Some(copy) = &mut oam {
                        copy.latched = Some(data);
                    }
                }
                Action::OamWrite(data) => {
                    self.cycle_write(OAM_DATA, data, WriteKind::Dma);
                    if let Some(copy) = &mut oam {
                        copy.latched = None;
                        copy.copied += 1;
                    }
                }
                Action::Idle(unit) => {
                    self.cycle_read(halted_addr, ReadKind::Halted(unit));
                }
            }
            dmc = match action {
                Action::DmcRead(_) => None,
                _ if self.bus.dmc_dma_request().is_none() => None,
                _ => dmc.map(|spent| spent + 1),
            };
            halt = false;

            let oam_done = oam.is_none_or(OamCopy::is_done);
            if oam_done && dmc.is_none() && self.bus.dmc_dma_request().is_none() {
                return;
            }
        }
    }
}

/// Whether the cycle with this number is a get cycle.
const fn is_get_cycle(cycle: u64) -> bool {
    cycle.is_multiple_of(2)
}

#[cfg(test)]
mod tests {
    use crate::bus::FlatMemory;
    use crate::cpu::Cpu;

    use super::*;

    const OAM_HALT: ReadKind = ReadKind::Halted(DmaUnit::Oam);
    const DMC_HALT: ReadKind = ReadKind::Halted(DmaUnit::Dmc);
    const OAM_READ: ReadKind = ReadKind::Dma(DmaUnit::Oam);
    const DMC_READ: ReadKind = ReadKind::Dma(DmaUnit::Dmc);
    /// Where the test DMC fetches its sample byte from.
    const SAMPLE: u16 = 0xC000;

    /// One bus cycle as a test sees it.
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    enum Cycle {
        Read(u16, ReadKind),
        Write(u16, u8, WriteKind),
    }

    /// A bus that records every cycle, with a DMC that asks for one sample
    /// byte from cycle `dmc_from` on.
    #[derive(Default)]
    struct RecordingBus {
        memory: FlatMemory,
        cycles: Vec<Cycle>,
        dmc_from: Option<usize>,
        delivered: Vec<u8>,
    }

    impl Bus for RecordingBus {
        fn read(&mut self, addr: u16, kind: ReadKind) -> u8 {
            self.cycles.push(Cycle::Read(addr, kind));
            self.memory[addr]
        }

        fn write(&mut self, addr: u16, data: u8, kind: WriteKind) {
            self.cycles.push(Cycle::Write(addr, data, kind));
            self.memory[addr] = data;
        }

        fn dmc_dma_request(&self) -> Option<u16> {
            let due = self.dmc_from.is_some_and(|from| self.cycles.len() >= from);
            (due && self.delivered.is_empty()).then_some(SAMPLE)
        }

        fn dmc_dma_complete(&mut self, data: u8) {
            self.delivered.push(data);
        }
    }

    /// A CPU at `$8000` running `program`, with page `$03` holding its own
    /// offsets, `$00` holding 3 and a sample byte of `$5A`.
    fn boot(program: &[u8]) -> (Cpu, RecordingBus) {
        let mut bus = RecordingBus::default();
        bus.memory.load(0x8000, program);
        for low in 0..=u8::MAX {
            bus.memory[u16::from_le_bytes([low, 0x03])] = low;
        }
        bus.memory[0x0000] = 0x03;
        bus.memory[SAMPLE] = 0x5A;
        let mut cpu = Cpu::new();
        cpu.regs.pc = 0x8000;
        (cpu, bus)
    }

    fn run(cpu: &mut Cpu, bus: &mut RecordingBus, instructions: usize) {
        for _ in 0..instructions {
            cpu.step(bus).unwrap();
        }
    }

    /// Runs `program` for `instructions` instructions, the last of which
    /// writes `$03` to `$4014`, then one more step. Returns the cycles of
    /// that last step: the DMA and the instruction it delayed.
    fn step_after_dma_request(program: &[u8], instructions: usize) -> Vec<Cycle> {
        let (mut cpu, mut bus) = boot(program);
        run(&mut cpu, &mut bus, instructions);
        assert_eq!(
            bus.cycles.last(),
            Some(&Cycle::Write(OAM_DMA, 0x03, WriteKind::Data))
        );
        let before = bus.cycles.len();
        cpu.step(&mut bus).unwrap();
        bus.cycles.split_off(before)
    }

    /// The cycles of copying page `$03` to OAM.
    fn copy() -> impl Iterator<Item = Cycle> {
        (0..=u8::MAX).flat_map(|low| {
            [
                Cycle::Read(u16::from_le_bytes([low, 0x03]), OAM_READ),
                Cycle::Write(OAM_DATA, low, WriteKind::Dma),
            ]
        })
    }

    /// The expected cycles: halted reads of the next opcode, the copy of page
    /// `$03`, then the `NOP` at `nop_addr` that was delayed.
    fn expected(halted_reads: usize, nop_addr: u16) -> Vec<Cycle> {
        let halted = std::iter::repeat_n(Cycle::Read(nop_addr, OAM_HALT), halted_reads);
        let nop = [
            Cycle::Read(nop_addr, ReadKind::OpcodeFetch),
            Cycle::Read(nop_addr + 1, ReadKind::Data),
        ];
        halted.chain(copy()).chain(nop).collect()
    }

    #[test]
    fn halt_on_a_get_cycle_needs_alignment_and_takes_514_cycles() {
        // LDA #$03 is cycles 0-1 and STA $4014 is 2-5, so the halt is cycle 6:
        // a get. Cycle 7 is a put and cannot read, so it becomes alignment.
        let cycles = step_after_dma_request(&[0xA9, 0x03, 0x8D, 0x14, 0x40, 0xEA], 2);
        assert_eq!(cycles, expected(2, 0x8005));
        assert_eq!(cycles.len() - 2, 514);
    }

    #[test]
    fn halt_on_a_put_cycle_takes_513_cycles() {
        // LDA $00 is cycles 0-2 and STA $4014 is 3-6, so the halt is cycle 7:
        // a put. Cycle 8 is a get, so copying starts at once.
        let cycles = step_after_dma_request(&[0xA5, 0x00, 0x8D, 0x14, 0x40, 0xEA], 2);
        assert_eq!(cycles, expected(1, 0x8005));
        assert_eq!(cycles.len() - 2, 513);
    }

    #[test]
    fn halt_waits_for_a_read_cycle() {
        // INC $4014 ends with two writes (the dummy write of the old value,
        // then the new one), so the halt comes after the second.
        let (mut cpu, mut bus) = boot(&[0xEE, 0x14, 0x40, 0xEA]);
        bus.memory[OAM_DMA] = 0x02;
        run(&mut cpu, &mut bus, 1);
        assert_eq!(
            bus.cycles[4..],
            [
                Cycle::Write(OAM_DMA, 0x02, WriteKind::Data),
                Cycle::Write(OAM_DMA, 0x03, WriteKind::Data),
            ]
        );
        run(&mut cpu, &mut bus, 1);
        assert_eq!(bus.cycles[6], Cycle::Read(0x8003, OAM_HALT));
        assert_eq!(
            bus.cycles[8],
            Cycle::Read(0x0300, OAM_READ),
            "copies the page of the last write"
        );
    }

    #[test]
    fn sample_dma_halting_on_a_get_cycle_takes_3_cycles() {
        // NOPs: the third NOP's fetch, at cycle 4, is a get.
        let (mut cpu, mut bus) = boot(&[0xEA; 4]);
        bus.dmc_from = Some(4);
        run(&mut cpu, &mut bus, 3);
        assert_eq!(
            bus.cycles[4..8],
            [
                Cycle::Read(0x8002, DMC_HALT),
                Cycle::Read(0x8002, DMC_HALT),
                Cycle::Read(SAMPLE, DMC_READ),
                Cycle::Read(0x8002, ReadKind::OpcodeFetch),
            ]
        );
        assert_eq!(bus.delivered, [0x5A]);
    }

    #[test]
    fn sample_dma_halting_on_a_put_cycle_needs_alignment_and_takes_4_cycles() {
        // The third NOP's second cycle, a dummy read at cycle 5, is a put.
        let (mut cpu, mut bus) = boot(&[0xEA; 4]);
        bus.dmc_from = Some(5);
        run(&mut cpu, &mut bus, 3);
        assert_eq!(
            bus.cycles[5..10],
            [
                Cycle::Read(0x8003, DMC_HALT),
                Cycle::Read(0x8003, DMC_HALT),
                Cycle::Read(0x8003, DMC_HALT),
                Cycle::Read(SAMPLE, DMC_READ),
                Cycle::Read(0x8003, ReadKind::Data),
            ]
        );
    }

    #[test]
    fn sample_dma_waits_for_a_read_cycle() {
        // STA $10 writes on cycle 2, so the halt is the next fetch, cycle 3.
        let (mut cpu, mut bus) = boot(&[0x85, 0x10, 0xEA]);
        bus.dmc_from = Some(2);
        run(&mut cpu, &mut bus, 2);
        assert_eq!(bus.cycles[2], Cycle::Write(0x0010, 0, WriteKind::Data));
        assert_eq!(bus.cycles[3], Cycle::Read(0x8002, DMC_HALT));
        assert_eq!(bus.cycles[6], Cycle::Read(SAMPLE, DMC_READ));
        assert_eq!(bus.cycles[7], Cycle::Read(0x8002, ReadKind::OpcodeFetch));
    }

    #[test]
    fn sample_dma_during_sprite_dma_costs_2_cycles() {
        // The sprite DMA of the 514-cycle case reads on even cycles from 8 and
        // writes on odd ones. The DMC halts during the write at cycle 101,
        // its dummy cycle is sprite DMA's read at 102, sprite DMA's write at
        // 103 serves as its alignment, and it reads at 104. Sprite DMA then
        // has to realign before its next read.
        let (mut cpu, mut bus) = boot(&[0xA9, 0x03, 0x8D, 0x14, 0x40, 0xEA]);
        bus.dmc_from = Some(101);
        run(&mut cpu, &mut bus, 3);
        assert_eq!(
            bus.cycles[101..107],
            [
                Cycle::Write(OAM_DATA, 46, WriteKind::Dma),
                Cycle::Read(0x032F, OAM_READ),
                Cycle::Write(OAM_DATA, 47, WriteKind::Dma),
                Cycle::Read(SAMPLE, DMC_READ),
                Cycle::Read(0x8005, OAM_HALT),
                Cycle::Read(0x0330, OAM_READ),
            ]
        );
        let dma = bus.cycles[6..]
            .iter()
            .take_while(|cycle| **cycle != Cycle::Read(0x8005, ReadKind::OpcodeFetch))
            .count();
        assert_eq!(dma, 514 + 2);
        assert_eq!(bus.delivered, [0x5A]);
    }

    #[test]
    fn sample_dma_on_the_last_sprite_dma_write_costs_3_cycles() {
        // Sprite DMA's last write is cycle 519.
        let (mut cpu, mut bus) = boot(&[0xA9, 0x03, 0x8D, 0x14, 0x40, 0xEA]);
        bus.dmc_from = Some(519);
        run(&mut cpu, &mut bus, 3);
        assert_eq!(
            bus.cycles[519..524],
            [
                Cycle::Write(OAM_DATA, 0xFF, WriteKind::Dma),
                Cycle::Read(0x8005, DMC_HALT),
                Cycle::Read(0x8005, DMC_HALT),
                Cycle::Read(SAMPLE, DMC_READ),
                Cycle::Read(0x8005, ReadKind::OpcodeFetch),
            ]
        );
    }
}
