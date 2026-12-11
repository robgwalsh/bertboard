//! MMC3 (mapper 4, the TxROM boards): fine-grained bank switching and a
//! scanline counter that raises an IRQ.
//!
//! Registers, by address (even or odd) within each 8 KiB:
//!
//! | Address | Even                                   | Odd                       |
//! |---------|----------------------------------------|---------------------------|
//! | `$8000` | Bank select: which of R0–R7 `$8001` sets; bit 6 PRG mode; bit 7 CHR mode | Bank data |
//! | `$A000` | Mirroring: 0 vertical, 1 horizontal    | PRG RAM: bit 7 on, bit 6 read-only |
//! | `$C000` | IRQ latch: the count to reload         | IRQ reload: the counter reloads at its next clock |
//! | `$E000` | IRQ off, and acknowledged              | IRQ on                    |
//!
//! Program ROM is four 8 KiB windows: R6, R7, the second-last bank and the
//! last, with PRG mode swapping R6 and the second-last. Character memory is
//! two 2 KiB windows (R0, R1) and four 1 KiB windows (R2–R5), with CHR mode
//! swapping the two halves of the pattern tables.
//!
//! The counter clocks on each rise of the PPU's address line A12 that comes
//! after A12 has been low for long enough, measured in falls of M2, the CPU
//! clock. With backgrounds at `$0000` and sprites at `$1000`, that is once per
//! scanline, at the sprite fetches; with them the other way round, once, at
//! the fetch of the next line's first tiles. NESdev describes the filter as
//! three falls; this emulator needs four, counting the fall that ends the cycle
//! A12 dropped in, because between the end of one line and the first pattern
//! fetch of the next A12 is low for 9 dots, which always span three falls, and
//! blargg's `4-scanline_timing` shows the hardware does not clock there. A clock reloads the counter from the latch if it is
//! zero or a reload was asked for, and otherwise counts it down; if it is
//! then zero and the IRQ is on, /IRQ goes low until `$E000` is written. This
//! is the MMC3B and C behaviour; the MMC3A differs when the latch is zero.
//!
//! Two boards wire the character bank numbers' top bits elsewhere:
//!
//! - **TxSROM** (mapper 118) sends bit 7 (CHR A17) to the console's
//!   nametable RAM A10 instead, so each nametable shows the half of RAM that
//!   bit 7 of the bank for the same quarter of `$0000`–`$0FFF` picks: R0 and
//!   R1 for two nametables each, or R2–R5 for one each when CHR mode is set.
//!   `$A000` does nothing.
//! - **TQROM** (mapper 119) carries 64 KiB of character ROM and 8 KiB of
//!   character RAM; bit 6 of a bank number picks the RAM.
//!
//! References:
//! - <https://www.nesdev.org/wiki/MMC3>
//! - <https://www.nesdev.org/wiki/TxSROM>
//! - <https://www.nesdev.org/wiki/TQROM>

use super::{Banking, MapperError, check_sizes};
use crate::cartridge::{Mirroring, NametablePage};
use crate::inspect::MapperRegister;
use serde::{Deserialize, Serialize};

const PRG_BANK_LEN: usize = 8 * 1024;
const CHR_BANK_LEN: usize = 1024;
/// TQROM's character RAM.
pub(super) const TQROM_CHR_RAM_LEN: usize = 8 * 1024;
/// Falls of M2 that A12 must stay low for before a rise counts (see the
/// module documentation).
const A12_FILTER_CYCLES: u8 = 4;

/// How the board wires the MMC3's character bank outputs.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub(super) enum Wiring {
    /// Every bit addresses character memory (TxROM, mapper 4).
    Txrom,
    /// Bit 7 drives nametable RAM A10 (TxSROM, mapper 118).
    Txsrom,
    /// Bit 6 picks character RAM over ROM (TQROM, mapper 119).
    Tqrom,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct Mmc3 {
    wiring: Wiring,
    prg_banks: usize,
    /// 1 KiB banks of character memory, or on TQROM of character ROM alone.
    chr_banks: usize,
    select: u8,
    registers: [u8; 8],
    mirroring: Mirroring,
    ram: RamAccess,
    counter: ScanlineCounter,
    a12: A12Filter,
}

/// What `$A001` allows of PRG RAM.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
enum RamAccess {
    Off,
    ReadOnly,
    ReadWrite,
}

/// The IRQ counter and its registers.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct ScanlineCounter {
    latch: u8,
    count: u8,
    reload: bool,
    enabled: bool,
    /// Whether the counter holds /IRQ low.
    irq: bool,
}

impl ScanlineCounter {
    fn clock(&mut self) {
        if self.count == 0 || self.reload {
            self.count = self.latch;
            self.reload = false;
        } else {
            self.count -= 1;
        }
        if self.count == 0 && self.enabled {
            self.irq = true;
        }
    }
}

/// Watches the PPU's A12 for rises that come after it has been low long
/// enough.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct A12Filter {
    high: bool,
    /// Falls of M2 since A12 last fell.
    low_cycles: u8,
}

impl A12Filter {
    /// The PPU's address bus now shows `addr`. Returns whether A12 rose
    /// after being low long enough to count.
    fn rose(&mut self, addr: u16) -> bool {
        let high = addr & 0x1000 != 0;
        let counted = high && !self.high && self.low_cycles >= A12_FILTER_CYCLES;
        if !high && self.high {
            self.low_cycles = 0;
        }
        self.high = high;
        counted
    }

    fn cpu_cycle(&mut self) {
        if !self.high {
            self.low_cycles = self.low_cycles.saturating_add(1);
        }
    }
}

impl Mmc3 {
    pub(super) fn new(
        wiring: Wiring,
        prg_len: usize,
        chr_len: usize,
        mirroring: Mirroring,
    ) -> Result<Self, MapperError> {
        let chr_rom_len = match wiring {
            Wiring::Tqrom => chr_len.saturating_sub(TQROM_CHR_RAM_LEN),
            Wiring::Txrom | Wiring::Txsrom => chr_len,
        };
        let (prg_banks, chr_banks) =
            check_sizes("MMC3", prg_len, PRG_BANK_LEN, chr_rom_len, CHR_BANK_LEN)?;
        if prg_banks < 2 {
            return Err(MapperError::PrgRomSize {
                board: "MMC3",
                len: prg_len,
            });
        }
        Ok(Self {
            wiring,
            prg_banks,
            chr_banks,
            select: 0,
            registers: [0; 8],
            mirroring,
            // Power-on state is unspecified; games that use the RAM switch it on.
            ram: RamAccess::ReadWrite,
            counter: ScanlineCounter::default(),
            a12: A12Filter::default(),
        })
    }

    pub(super) fn wiring(&self) -> Wiring {
        self.wiring
    }

    /// The bank number, as written, that serves `addr` (`$0000`–`$1FFF`).
    fn chr_bank(&self, addr: u16) -> u8 {
        // CHR mode swaps the pattern tables' halves.
        let window = if self.select & 0x80 == 0 {
            addr
        } else {
            addr ^ 0x1000
        } >> 10;
        let [r0, r1, r2, r3, r4, r5, ..] = self.registers;
        match window {
            0 => r0 & !1,
            1 => r0 | 1,
            2 => r1 & !1,
            3 => r1 | 1,
            4 => r2,
            5 => r3,
            6 => r4,
            _ => r5,
        }
    }
}

impl Banking for Mmc3 {
    fn prg_offset(&self, addr: u16) -> usize {
        let second_last = self.prg_banks - 2;
        let r6 = usize::from(self.registers[6] & 0x3F);
        let r7 = usize::from(self.registers[7] & 0x3F);
        let swapped = self.select & 0x40 != 0;
        let bank = match (addr >> 13) & 0b11 {
            0 if swapped => second_last,
            0 => r6,
            1 => r7,
            2 if swapped => r6,
            2 => second_last,
            _ => self.prg_banks - 1,
        };
        bank % self.prg_banks * PRG_BANK_LEN + usize::from(addr & 0x1FFF)
    }

    fn chr_offset(&self, addr: u16) -> usize {
        let bank = self.chr_bank(addr);
        let within = usize::from(addr & 0x03FF);
        let rom_bank = match self.wiring {
            Wiring::Txrom => bank,
            Wiring::Txsrom => bank & 0x7F,
            Wiring::Tqrom if bank & 0x40 != 0 => {
                let ram_bank = usize::from(bank) % (TQROM_CHR_RAM_LEN / CHR_BANK_LEN);
                return (self.chr_banks + ram_bank) * CHR_BANK_LEN + within;
            }
            Wiring::Tqrom => bank & 0x3F,
        };
        usize::from(rom_bank) % self.chr_banks * CHR_BANK_LEN + within
    }

    fn prg_ram_offset(&self, addr: u16) -> Option<usize> {
        (self.ram != RamAccess::Off).then(|| usize::from(addr - 0x6000))
    }

    fn prg_ram_writable(&self) -> bool {
        self.ram == RamAccess::ReadWrite
    }

    fn write_register(&mut self, addr: u16, data: u8) {
        match addr & 0xE001 {
            0x8000 => self.select = data,
            0x8001 => self.registers[usize::from(self.select & 0b111)] = data,
            0xA000 => {
                self.mirroring = if data & 1 == 0 {
                    Mirroring::Vertical
                } else {
                    Mirroring::Horizontal
                };
            }
            0xA001 => {
                self.ram = match (data & 0x80 != 0, data & 0x40 != 0) {
                    (false, _) => RamAccess::Off,
                    (true, true) => RamAccess::ReadOnly,
                    (true, false) => RamAccess::ReadWrite,
                };
            }
            0xC000 => self.counter.latch = data,
            0xC001 => {
                self.counter.count = 0;
                self.counter.reload = true;
            }
            0xE000 => {
                self.counter.enabled = false;
                self.counter.irq = false;
            }
            _ => self.counter.enabled = true,
        }
    }

    fn registers(&self) -> Vec<MapperRegister> {
        const NAMES: [&str; 8] = ["R0", "R1", "R2", "R3", "R4", "R5", "R6", "R7"];
        let ram_protect: u8 = match self.ram {
            RamAccess::Off => 0x00,
            RamAccess::ReadOnly => 0xC0,
            RamAccess::ReadWrite => 0x80,
        };
        let counter = &self.counter;
        [MapperRegister::new("Bank select", self.select)]
            .into_iter()
            .chain(
                NAMES
                    .iter()
                    .zip(self.registers)
                    .map(|(&name, value)| MapperRegister::new(name, value)),
            )
            .chain([
                MapperRegister::new("PRG RAM protect", ram_protect),
                MapperRegister::new("IRQ latch", counter.latch),
                MapperRegister::new("IRQ counter", counter.count),
                MapperRegister::new("IRQ reload", counter.reload),
                MapperRegister::new("IRQ enable", counter.enabled),
            ])
            .collect()
    }

    fn mirroring(&self) -> Mirroring {
        self.mirroring
    }

    fn nametable_page(&self, quadrant: u8) -> NametablePage {
        if self.wiring != Wiring::Txsrom {
            return self.mirroring.page(quadrant);
        }
        if self.chr_bank(u16::from(quadrant) << 10) & 0x80 == 0 {
            NametablePage::CiramA
        } else {
            NametablePage::CiramB
        }
    }

    fn ppu_bus(&mut self, addr: u16) {
        if self.a12.rose(addr) {
            self.counter.clock();
        }
    }

    fn cpu_cycle(&mut self) {
        self.a12.cpu_cycle();
    }

    fn irq(&self) -> bool {
        self.counter.irq
    }
}

#[cfg(test)]
mod tests {
    use super::super::Mapper;
    use super::super::tests::{chr_kib, image, mapper, prg_kib};
    use super::A12_FILTER_CYCLES;

    fn set(mapper: &mut Mapper, register: u8, value: u8, select: u8) {
        mapper.cpu_write(0x8000, select | register);
        mapper.cpu_write(0x8001, value);
    }

    /// A rise of A12 after it has been low long enough to count.
    fn scanline(mapper: &mut Mapper) {
        mapper.ppu_bus(0x0000);
        for _ in 0..A12_FILTER_CYCLES {
            mapper.cpu_cycle();
        }
        mapper.ppu_bus(0x1000);
    }

    #[test]
    fn maps_program_rom_in_both_modes() {
        let mut mmc3 = mapper(&image(4, 128 * 1024, 128 * 1024, 0));
        set(&mut mmc3, 6, 3, 0);
        set(&mut mmc3, 7, 70, 0);
        let windows = |mmc3: &Mapper| [0x8000, 0xA000, 0xC000, 0xE000].map(|a| prg_kib(mmc3, a));
        assert_eq!(windows(&mmc3), [24, 48, 112, 120], "R7 wraps: 70 % 16 = 6");
        mmc3.cpu_write(0x8000, 0x40);
        assert_eq!(windows(&mmc3), [112, 48, 24, 120]);
    }

    #[test]
    fn maps_character_memory_in_both_modes() {
        let mut mmc3 = mapper(&image(4, 128 * 1024, 128 * 1024, 0));
        for (register, value) in [(0, 9), (1, 20), (2, 40), (3, 41), (4, 42), (5, 43)] {
            set(&mut mmc3, register, value, 0);
        }
        let windows = |mmc3: &Mapper| {
            [
                0x0000, 0x0400, 0x0800, 0x0C00, 0x1000, 0x1400, 0x1800, 0x1C00,
            ]
            .map(|a| chr_kib(mmc3, a))
        };
        assert_eq!(windows(&mmc3), [8, 9, 20, 21, 40, 41, 42, 43]);
        mmc3.cpu_write(0x8000, 0x80);
        assert_eq!(windows(&mmc3), [40, 41, 42, 43, 8, 9, 20, 21]);
    }

    #[test]
    fn protects_and_switches_off_ram() {
        let mut mmc3 = mapper(&image(4, 128 * 1024, 128 * 1024, 0));
        mmc3.cpu_write(0x6000, 1);
        mmc3.cpu_write(0xA001, 0xC0);
        mmc3.cpu_write(0x6000, 2);
        assert_eq!(mmc3.cpu_read(0x6000), Some(1), "read-only");
        mmc3.cpu_write(0xA001, 0x00);
        assert_eq!(mmc3.cpu_read(0x6000), None, "off");
    }

    #[test]
    fn counts_scanlines_down_to_an_irq() {
        let mut mmc3 = mapper(&image(4, 128 * 1024, 128 * 1024, 0));
        mmc3.cpu_write(0xC000, 3);
        mmc3.cpu_write(0xC001, 0);
        mmc3.cpu_write(0xE001, 0);
        scanline(&mut mmc3);
        assert!(!mmc3.irq(), "the first clock reloads 3");
        scanline(&mut mmc3);
        scanline(&mut mmc3);
        assert!(!mmc3.irq());
        scanline(&mut mmc3);
        assert!(mmc3.irq(), "counted 3, 2, 1, 0");
        mmc3.cpu_write(0xE000, 0);
        assert!(!mmc3.irq(), "acknowledged");
    }

    #[test]
    fn ignores_a12_rises_too_soon_after_a_fall() {
        let mut mmc3 = mapper(&image(4, 128 * 1024, 128 * 1024, 0));
        mmc3.cpu_write(0xC000, 0);
        mmc3.cpu_write(0xE001, 0);
        scanline(&mut mmc3);
        assert!(mmc3.irq(), "a latch of 0 asks for an IRQ on every clock");
        mmc3.cpu_write(0xE000, 0);
        mmc3.cpu_write(0xE001, 0);
        // Eight sprite fetches: A12 drops for a garbage nametable fetch
        // between each, too briefly to count; then the 9 dots (three M2
        // falls) between one line's last fetch and the next line's first.
        for _ in 0..8 {
            mmc3.ppu_bus(0x2000);
            mmc3.cpu_cycle();
            mmc3.ppu_bus(0x1000);
        }
        mmc3.ppu_bus(0x2000);
        for _ in 0..3 {
            mmc3.cpu_cycle();
        }
        mmc3.ppu_bus(0x1000);
        assert!(!mmc3.irq());
    }

    #[test]
    fn txsrom_picks_each_nametable_with_bit_7_of_a_bank() {
        use crate::cartridge::NametablePage::{CiramA, CiramB};
        let mut txsrom = mapper(&image(118, 128 * 1024, 128 * 1024, 0));
        set(&mut txsrom, 0, 0x80 | 8, 0);
        set(&mut txsrom, 1, 20, 0);
        let pages = |mapper: &Mapper| mapper.inspect().pages;
        assert_eq!(pages(&txsrom), [CiramB, CiramB, CiramA, CiramA]);
        assert_eq!(chr_kib(&txsrom, 0x0000), 8, "bit 7 is not a ROM address");
        txsrom.cpu_write(0xA000, 0);
        assert_eq!(
            pages(&txsrom),
            [CiramB, CiramB, CiramA, CiramA],
            "$A000 does nothing"
        );
        for (register, value) in [(2, 0x80), (3, 0), (4, 0), (5, 0x80)] {
            set(&mut txsrom, register, value, 0x80);
        }
        assert_eq!(
            pages(&txsrom),
            [CiramB, CiramA, CiramA, CiramB],
            "R2-R5 in CHR mode"
        );
    }

    #[test]
    fn tqrom_switches_character_ram_in_with_bit_6() {
        let mut tqrom = mapper(&image(119, 128 * 1024, 64 * 1024, 0));
        assert_eq!(tqrom.info().chr_ram_len, 8 * 1024);
        set(&mut tqrom, 2, 0x40 | 3, 0);
        set(&mut tqrom, 3, 0x40 | 3, 0);
        set(&mut tqrom, 4, 63, 0);
        assert_eq!(chr_kib(&tqrom, 0x1000), 64 + 3, "RAM comes after the ROM");
        assert_eq!(chr_kib(&tqrom, 0x1800), 63);
        tqrom.chr_write(0x1001, 0x99);
        assert_eq!(
            tqrom.chr_read(0x1401),
            0x99,
            "both windows show the RAM bank"
        );
        tqrom.chr_write(0x1801, 0x99);
        assert_eq!(tqrom.chr_read(0x1801), 63, "the ROM ignores writes");
    }
}
