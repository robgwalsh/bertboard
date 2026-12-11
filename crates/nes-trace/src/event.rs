use std::fmt;

use nes_core::{Beam, DmaUnit, ReadKind, WriteKind};

/// What kind of bus cycle an event records.
///
/// `#[repr(u8)]` keeps the discriminants stable, so the ring buffer's column
/// of kinds can be shared with JavaScript as a plain byte array.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
#[repr(u8)]
pub enum AccessKind {
    /// The CPU fetched an opcode: the first cycle of an instruction.
    OpcodeFetch = 0,
    /// Any other read by the CPU.
    Read = 1,
    /// A write by the CPU.
    Write = 2,
    /// The CPU repeating a read while sprite DMA holds it halted.
    OamHalted = 3,
    /// Sprite DMA reading a byte to copy.
    OamRead = 4,
    /// Sprite DMA writing a byte it copied to OAMDATA.
    OamWrite = 5,
    /// The CPU repeating a read while sample DMA holds it halted.
    DmcHalted = 6,
    /// Sample DMA reading a byte for the APU's DMC channel.
    DmcRead = 7,
}

impl AccessKind {
    /// A short lowercase name, such as `fetch` or `oam write`.
    #[must_use]
    pub const fn name(self) -> &'static str {
        match self {
            Self::OpcodeFetch => "fetch",
            Self::Read => "read",
            Self::Write => "write",
            Self::OamHalted => "oam halt",
            Self::OamRead => "oam read",
            Self::OamWrite => "oam write",
            Self::DmcHalted => "dmc halt",
            Self::DmcRead => "dmc read",
        }
    }
}

impl From<ReadKind> for AccessKind {
    fn from(kind: ReadKind) -> Self {
        match kind {
            ReadKind::OpcodeFetch => Self::OpcodeFetch,
            ReadKind::Data => Self::Read,
            ReadKind::Halted(DmaUnit::Oam) => Self::OamHalted,
            ReadKind::Dma(DmaUnit::Oam) => Self::OamRead,
            ReadKind::Halted(DmaUnit::Dmc) => Self::DmcHalted,
            ReadKind::Dma(DmaUnit::Dmc) => Self::DmcRead,
        }
    }
}

impl From<WriteKind> for AccessKind {
    fn from(kind: WriteKind) -> Self {
        match kind {
            WriteKind::Data => Self::Write,
            WriteKind::Dma => Self::OamWrite,
        }
    }
}

impl fmt::Display for AccessKind {
    /// Writes [`name`](Self::name), honouring width and alignment flags.
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.pad(self.name())
    }
}

/// Where a byte the CPU read or wrote lives.
///
/// Bank-switched programs put different code at the same CPU address, so a
/// read of program ROM is identified by where it landed in the ROM. Anything
/// else, such as RAM and registers, by its CPU address.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum Place {
    /// An offset into the cartridge's program ROM.
    Rom(u32),
    /// A CPU address outside program ROM.
    Cpu(u16),
}

/// One bus cycle: what was on the address and data lines, and when.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct BusEvent {
    /// Cycle number, counted from when tracing started.
    pub cycle: u64,
    /// Where the PPU's beam was at the end of the cycle.
    pub beam: Beam,
    /// Value on the address bus.
    pub addr: u16,
    /// Value on the data bus.
    pub data: u8,
    /// Who drove the cycle, and whether it was a read or a write.
    pub kind: AccessKind,
    /// Where a read landed in program ROM, if it was a read of program ROM.
    pub rom_offset: Option<u32>,
}

impl BusEvent {
    /// Where the byte read or written lives.
    #[must_use]
    pub fn place(&self) -> Place {
        self.rom_offset.map_or(Place::Cpu(self.addr), Place::Rom)
    }
}

impl fmt::Display for BusEvent {
    /// Formats as fixed-width columns: `cycle  scanline:dot  kind  $addr  $data`.
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "{:>10}  {:>3}:{:<3}  {:<9}  ${:04X}  ${:02X}",
            self.cycle, self.beam.scanline, self.beam.dot, self.kind, self.addr, self.data
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn displays_as_columns() {
        let event = BusEvent {
            cycle: 7,
            beam: Beam {
                scanline: 0,
                dot: 21,
                rendering: false,
            },
            addr: 0xC000,
            data: 0x4C,
            kind: AccessKind::OpcodeFetch,
            rom_offset: Some(0x4000),
        };
        assert_eq!(event.place(), Place::Rom(0x4000));
        assert_eq!(
            event.to_string(),
            "         7    0:21   fetch      $C000  $4C"
        );
    }
}
