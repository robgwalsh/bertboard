//! The CPU's view of the system bus.
//!
//! Reference: <https://www.nesdev.org/wiki/CPU_memory_map>

use std::ops::{Index, IndexMut};

/// One of the 2A03's two DMA units.
///
/// Reference: <https://www.nesdev.org/wiki/DMA>
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum DmaUnit {
    /// Sprite DMA, which copies a page of memory into the PPU's OAM.
    Oam,
    /// Sample DMA, which fetches the APU's DMC channel its next sample byte.
    Dmc,
}

/// Why the 2A03 is reading from the bus.
///
/// Memory and devices respond the same way to every kind of read. The kind
/// exists for observers: the 6502 raises its SYNC pin during an opcode fetch,
/// which lets tracers mark instruction boundaries, and DMA cycles are told
/// apart from the CPU's own.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ReadKind {
    /// The first cycle of an instruction: the opcode fetch (SYNC high).
    OpcodeFetch,
    /// Any other read by the CPU: operands, pointers, data and dummy reads.
    Data,
    /// The CPU repeating a read while a DMA unit holds it halted. When both
    /// units are at work, the cycle is put down to sprite DMA.
    Halted(DmaUnit),
    /// A DMA unit reading: a byte to copy to OAM, or a sample byte.
    Dma(DmaUnit),
}

/// Who is writing to the bus. Like [`ReadKind`], it is for observers only.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum WriteKind {
    /// A write by the CPU.
    Data,
    /// Sprite DMA writing a byte it copied to OAMDATA (`$2004`).
    Dma,
}

/// Everything the CPU is wired to.
///
/// Each call to [`read`](Bus::read) or [`write`](Bus::write) is exactly one CPU
/// cycle. An implementation that models other chips (the PPU, the APU) advances
/// them inside these calls, so the whole system stays in lockstep with the CPU.
pub trait Bus {
    /// Performs one read cycle and returns the byte on the data bus.
    fn read(&mut self, addr: u16, kind: ReadKind) -> u8;

    /// Performs one write cycle.
    fn write(&mut self, addr: u16, data: u8, kind: WriteKind);

    /// Whether the /NMI line is currently asserted (pulled low).
    ///
    /// The CPU samples this after every cycle and reacts to the asserting edge.
    fn nmi_asserted(&self) -> bool {
        false
    }

    /// Whether the /IRQ line is currently asserted (pulled low).
    ///
    /// The CPU samples this level after every cycle.
    fn irq_asserted(&self) -> bool {
        false
    }

    /// The address of the sample byte the APU's DMC channel wants fetched,
    /// while it is asking for one.
    ///
    /// The CPU checks this before each of its read cycles (DMA can only halt
    /// it on a read) and before each cycle of a DMA under way. Sample DMA
    /// then reads the byte with [`ReadKind::Dma`] and hands it over with
    /// [`dmc_dma_complete`](Bus::dmc_dma_complete).
    fn dmc_dma_request(&self) -> Option<u16> {
        None
    }

    /// Delivers the sample byte that sample DMA read for the DMC channel.
    fn dmc_dma_complete(&mut self, _data: u8) {}

    /// Tells the bus where the CPU core's own address lines are while a DMA
    /// unit holds it halted (`Some` of the address it was about to read), or
    /// that it runs again (`None`). The 2A03 decodes its registers partly
    /// from those lines, so DMA reads can reach them only while the core
    /// holds an address among them.
    fn cpu_halted(&mut self, _at: Option<u16>) {}
}

/// A full 64 KiB of RAM with no memory-mapped devices.
///
/// Not an NES memory map: it exists for CPU-level work such as conformance
/// tests and tracing a program in isolation.
#[derive(Clone)]
pub struct FlatMemory {
    /// Always exactly 64 KiB, so indexing by any `u16` is in bounds.
    bytes: Box<[u8]>,
}

impl FlatMemory {
    /// Creates 64 KiB of zeroed memory.
    #[must_use]
    pub fn new() -> Self {
        Self {
            bytes: vec![0; 0x1_0000].into_boxed_slice(),
        }
    }

    /// Copies `data` into memory starting at `addr`.
    ///
    /// # Panics
    ///
    /// Panics if `data` would run past `$FFFF`.
    pub fn load(&mut self, addr: u16, data: &[u8]) {
        let start = usize::from(addr);
        self.bytes[start..start + data.len()].copy_from_slice(data);
    }
}

impl Default for FlatMemory {
    fn default() -> Self {
        Self::new()
    }
}

impl std::fmt::Debug for FlatMemory {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("FlatMemory").finish_non_exhaustive()
    }
}

impl Index<u16> for FlatMemory {
    type Output = u8;

    fn index(&self, addr: u16) -> &u8 {
        &self.bytes[usize::from(addr)]
    }
}

impl IndexMut<u16> for FlatMemory {
    fn index_mut(&mut self, addr: u16) -> &mut u8 {
        &mut self.bytes[usize::from(addr)]
    }
}

impl Bus for FlatMemory {
    fn read(&mut self, addr: u16, _kind: ReadKind) -> u8 {
        self[addr]
    }

    fn write(&mut self, addr: u16, data: u8, _kind: WriteKind) {
        self[addr] = data;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn load_places_bytes_at_address() {
        let mut memory = FlatMemory::new();
        memory.load(0xC000, &[0xA9, 0x42]);
        assert_eq!(memory[0xC000], 0xA9);
        assert_eq!(memory[0xC001], 0x42);
        assert_eq!(memory[0xC002], 0x00);
    }

    #[test]
    fn load_can_fill_the_last_byte() {
        let mut memory = FlatMemory::new();
        memory.load(0xFFFE, &[0x34, 0x12]);
        assert_eq!(memory[0xFFFF], 0x12);
    }

    #[test]
    fn bus_reads_what_was_written() {
        let mut memory = FlatMemory::new();
        memory.write(0x0200, 0x99, WriteKind::Data);
        assert_eq!(memory.read(0x0200, ReadKind::Data), 0x99);
    }
}
