use std::num::NonZeroUsize;

use nes_core::{Board, Bus, ReadKind, WriteKind};

use crate::{AccessKind, BusEvent, EventRing, Place};

/// The PPU's address space, which `$2007` writes reach.
const VRAM_LEN: usize = 0x4000;
/// PPUDATA, and its mirrors every 8 bytes up to `$3FFF`.
const PPU_DATA: u16 = 0x2007;

/// The instruction that wrote a byte of the PPU's memory through `$2007`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct VramWriter {
    /// The CPU address of the writing instruction's opcode.
    pub addr: u16,
    /// Where that opcode was fetched from.
    pub place: Place,
    /// The cycle of the write, counted as [`BusEvent::cycle`] is.
    pub cycle: u64,
}

/// A [`Bus`] wrapper that records every cycle passing through it.
///
/// It wraps a [`Board`], or anything else that holds one, and takes the beam
/// position for each event from the board's PPU. Each read or write is one CPU
/// cycle, so counting accesses here gives a cycle number for every event
/// without any help from the CPU. Recording can be switched off at runtime;
/// the wrapper then only forwards.
///
/// It also remembers, for each byte of the PPU's memory, the instruction that
/// last wrote it through `$2007` ([`vram_writer`](Self::vram_writer)), so a
/// tile on screen can be traced to the code that put it there.
#[derive(Debug, Clone)]
pub struct TracingBus<B> {
    inner: B,
    events: EventRing,
    cycle: u64,
    recording: bool,
    /// The CPU address of the instruction running now, and where it was
    /// fetched from.
    instruction: Option<(u16, Place)>,
    /// The last writer of each byte, by [`vram_key`](Self::vram_key).
    vram_writers: Box<[Option<VramWriter>]>,
}

impl<B: Bus + AsRef<Board>> TracingBus<B> {
    /// Wraps `inner`, keeping the last `capacity` events. Recording starts on.
    #[must_use]
    pub fn new(inner: B, capacity: NonZeroUsize) -> Self {
        Self {
            inner,
            events: EventRing::with_capacity(capacity),
            cycle: 0,
            recording: true,
            instruction: None,
            vram_writers: vec![None; VRAM_LEN].into_boxed_slice(),
        }
    }

    /// The instruction that last wrote the byte at `addr` (`$0000`–`$3FFF`)
    /// of the PPU's memory through `$2007`, since this bus was made. A
    /// nametable or palette byte is found through any of its mirrors. Bytes
    /// the CPU never wrote, such as character ROM, have none.
    #[must_use]
    pub fn vram_writer(&self, addr: u16) -> Option<VramWriter> {
        self.vram_writers[self.vram_key(addr)]
    }

    /// Where the byte at `addr` really is, so mirrors share one entry:
    /// pattern tables by address, nametables by their byte of the board's
    /// RAM, palettes by their byte of palette RAM.
    fn vram_key(&self, addr: u16) -> usize {
        let addr = addr & 0x3FFF;
        match addr {
            0..0x2000 => usize::from(addr),
            0x2000..0x3F00 => 0x2000 + self.inner.as_ref().nametable_offset(addr),
            _ => {
                let entry = usize::from(addr & 0x1F);
                0x3F00
                    + if entry & 0x13 == 0x10 {
                        entry & 0x0F
                    } else {
                        entry
                    }
            }
        }
    }

    /// The number the next cycle will be recorded with: cycles since this
    /// bus was made.
    #[must_use]
    pub fn cycle(&self) -> u64 {
        self.cycle
    }

    /// The recorded events.
    #[must_use]
    pub fn events(&self) -> &EventRing {
        &self.events
    }

    /// The recorded events, mutably, for example to clear them.
    pub fn events_mut(&mut self) -> &mut EventRing {
        &mut self.events
    }

    /// Turns recording on or off. Cycles are counted either way.
    pub fn set_recording(&mut self, recording: bool) {
        self.recording = recording;
    }

    /// The wrapped bus.
    #[must_use]
    pub fn inner(&self) -> &B {
        &self.inner
    }

    /// The wrapped bus, mutably.
    pub fn inner_mut(&mut self) -> &mut B {
        &mut self.inner
    }

    /// Unwraps the bus, discarding the recorded events.
    #[must_use]
    pub fn into_inner(self) -> B {
        self.inner
    }

    /// Records the cycle that just happened. The beam is read after the
    /// cycle's last PPU dot.
    fn record(&mut self, addr: u16, data: u8, kind: AccessKind, rom_offset: Option<u32>) {
        if self.recording {
            self.events.push(BusEvent {
                cycle: self.cycle,
                beam: self.inner.as_ref().ppu().beam(),
                addr,
                data,
                kind,
                rom_offset,
            });
        }
        self.cycle += 1;
    }
}

impl<B> AsRef<Board> for TracingBus<B>
where
    B: AsRef<Board>,
{
    fn as_ref(&self) -> &Board {
        self.inner.as_ref()
    }
}

impl<B> AsMut<Board> for TracingBus<B>
where
    B: AsMut<Board>,
{
    fn as_mut(&mut self) -> &mut Board {
        self.inner.as_mut()
    }
}

impl<B: Bus + AsRef<Board>> Bus for TracingBus<B> {
    fn read(&mut self, addr: u16, kind: ReadKind) -> u8 {
        // Taken before the read, which cannot switch banks: only writes do.
        let rom_offset = self
            .inner
            .as_ref()
            .prg_rom_offset(addr)
            .and_then(|offset| u32::try_from(offset).ok());
        let data = self.inner.read(addr, kind);
        if kind == ReadKind::OpcodeFetch {
            self.instruction = Some((addr, rom_offset.map_or(Place::Cpu(addr), Place::Rom)));
        }
        self.record(addr, data, kind.into(), rom_offset);
        data
    }

    fn write(&mut self, addr: u16, data: u8, kind: WriteKind) {
        if (0x2000..0x4000).contains(&addr)
            && addr & 0x0007 == PPU_DATA & 0x0007
            && let Some((instruction, place)) = self.instruction
        {
            let key = self.vram_key(self.inner.as_ref().ppu().vram_address());
            self.vram_writers[key] = Some(VramWriter {
                addr: instruction,
                place,
                cycle: self.cycle,
            });
        }
        self.inner.write(addr, data, kind);
        self.record(addr, data, kind.into(), None);
    }

    fn nmi_asserted(&self) -> bool {
        self.inner.nmi_asserted()
    }

    fn irq_asserted(&self) -> bool {
        self.inner.irq_asserted()
    }

    fn dmc_dma_request(&self) -> Option<u16> {
        self.inner.dmc_dma_request()
    }

    fn dmc_dma_complete(&mut self, data: u8) {
        self.inner.dmc_dma_complete(data);
    }

    fn cpu_halted(&mut self, at: Option<u16>) {
        self.inner.cpu_halted(at);
    }
}

#[cfg(test)]
mod tests {
    use nes_core::{Cartridge, Cpu, Mirroring};

    use super::*;
    use crate::Place;

    /// A CPU about to run `program` from `$8000` on a real board.
    fn traced(program: &[u8]) -> (Cpu, TracingBus<Board>) {
        let mut prg = vec![0xEA; 0x4000];
        prg[..program.len()].copy_from_slice(program);
        let cartridge = Cartridge::new(prg, vec![0; 0x2000], 0, Mirroring::Horizontal);
        let board = Board::new(cartridge).unwrap();
        let mut cpu = Cpu::new();
        cpu.regs.pc = 0x8000;
        let bus = TracingBus::new(board, NonZeroUsize::new(1024).unwrap());
        (cpu, bus)
    }

    #[test]
    fn records_each_cycle_of_an_instruction() {
        // STA $0200
        let (mut cpu, mut bus) = traced(&[0x8D, 0x00, 0x02]);
        cpu.regs.a = 0x42;
        cpu.step(&mut bus).unwrap();

        let events: Vec<_> = bus
            .events()
            .iter()
            .map(|e| (e.cycle, e.addr, e.data, e.kind, e.place()))
            .collect();
        let expected = [
            (0, 0x8000, 0x8D, AccessKind::OpcodeFetch, Place::Rom(0)),
            (1, 0x8001, 0x00, AccessKind::Read, Place::Rom(1)),
            (2, 0x8002, 0x02, AccessKind::Read, Place::Rom(2)),
            (3, 0x0200, 0x42, AccessKind::Write, Place::Cpu(0x0200)),
        ];
        assert_eq!(events, expected);
        assert_eq!(bus.inner().peek(0x0200), Some(0x42));
    }

    #[test]
    fn records_where_the_beam_was() {
        // NOP; NOP: two cycles each, three dots a cycle.
        let (mut cpu, mut bus) = traced(&[0xEA, 0xEA]);
        cpu.step(&mut bus).unwrap();
        cpu.step(&mut bus).unwrap();

        let dots: Vec<_> = bus.events().iter().map(|e| e.beam.dot).collect();
        assert_eq!(dots, [3, 6, 9, 12]);
        assert!(bus.events().iter().all(|e| e.beam.scanline == 0));
    }

    #[test]
    fn records_dma_cycles_by_kind() {
        // STA $4014; NOP
        let (mut cpu, mut bus) = traced(&[0x8D, 0x14, 0x40, 0xEA]);
        cpu.regs.a = 0x03;
        cpu.step(&mut bus).unwrap();
        cpu.step(&mut bus).unwrap();

        let count = |kind| bus.events().iter().filter(|e| e.kind == kind).count();
        assert_eq!(count(AccessKind::OamHalted), 2, "halt and alignment");
        assert_eq!(count(AccessKind::OamRead), 256);
        assert_eq!(count(AccessKind::OamWrite), 256);
        assert_eq!(count(AccessKind::OpcodeFetch), 2);
    }

    #[test]
    fn passes_sample_dma_through_to_the_board() {
        // STA $4012 (sample at $C000 + 64 * $10); STA $4015 (start the DMC); NOPs
        let (mut cpu, mut bus) = traced(&[0x8D, 0x12, 0x40, 0x8D, 0x15, 0x40, 0xEA, 0xEA]);
        cpu.regs.a = 0x10;
        for _ in 0..4 {
            cpu.step(&mut bus).unwrap();
        }

        let fetch = bus
            .events()
            .iter()
            .find(|e| e.kind == AccessKind::DmcRead)
            .expect("a sample byte was fetched");
        assert_eq!(fetch.addr, 0xC400);
        let halted = bus
            .events()
            .iter()
            .filter(|e| e.kind == AccessKind::DmcHalted)
            .count();
        assert!((2..=3).contains(&halted), "{halted} halted cycles");
    }

    #[test]
    fn remembers_which_instruction_wrote_each_vram_byte() {
        // STA $2007 twice: VRAM $0000 and $0001, as the address starts at 0
        // and steps by 1. The second write is that STA's fourth cycle.
        let (mut cpu, mut bus) = traced(&[0x8D, 0x07, 0x20, 0x8D, 0x07, 0x20]);
        cpu.step(&mut bus).unwrap();
        cpu.step(&mut bus).unwrap();
        let writer = |addr| bus.vram_writer(addr).map(|writer| writer.place);
        assert_eq!(writer(0x0000), Some(Place::Rom(0)));
        assert_eq!(writer(0x0001), Some(Place::Rom(3)));
        assert_eq!(
            bus.vram_writer(0x0001).map(|writer| writer.addr),
            Some(0x8003)
        );
        assert_eq!(writer(0x0002), None);
        assert_eq!(bus.vram_writer(0x0001).map(|writer| writer.cycle), Some(7));
    }

    #[test]
    fn finds_vram_writers_through_mirrors() {
        let (_, bus) = traced(&[]);
        // Horizontal mirroring: $2000 and $2400 are the same byte.
        assert_eq!(bus.vram_key(0x2400), bus.vram_key(0x2000));
        assert_ne!(bus.vram_key(0x2800), bus.vram_key(0x2000));
        assert_eq!(bus.vram_key(0x3F10), bus.vram_key(0x3F00));
        assert_eq!(bus.vram_key(0x3F21), bus.vram_key(0x3F01));
        assert_eq!(bus.vram_key(0x7F11), 0x3F11);
    }

    #[test]
    fn counts_cycles_while_not_recording() {
        // NOP; NOP
        let (mut cpu, mut bus) = traced(&[0xEA, 0xEA]);
        bus.set_recording(false);
        cpu.step(&mut bus).unwrap();
        bus.set_recording(true);
        cpu.step(&mut bus).unwrap();

        let cycles: Vec<_> = bus.events().iter().map(|e| e.cycle).collect();
        assert_eq!(cycles, [2, 3]);
    }
}
