//! Namco 108 (mapper 206, Nintendo's DxROM boards and Namco's own): the
//! banking half of what became the MMC3, without its mirroring control,
//! RAM protection or scanline counter.
//!
//! `$8000`–`$9FFF`, even addresses, selects which of R0–R7 the next odd
//! write sets. R0 and R1 are 2 KiB of character ROM at `$0000` and `$0800`
//! (bits 1–5), R2–R5 1 KiB each at `$1000`–`$1C00` (bits 0–5), and R6 and R7
//! 8 KiB of program ROM at `$8000` and `$A000` (bits 0–3); the last 16 KiB is
//! fixed at `$C000`. Writes to `$A000`–`$FFFF` do nothing. Mirroring is
//! soldered, or four-screen on Gauntlet's DRROM. Submapper 1's boards (Namco
//! 3407, 3417 and 3451) leave all 32 KiB of program ROM unswitched.
//!
//! Reference: <https://www.nesdev.org/wiki/INES_Mapper_206>

use super::{Banking, MapperError, check_sizes};
use crate::cartridge::Mirroring;
use crate::inspect::MapperRegister;
use serde::{Deserialize, Serialize};

const PRG_BANK_LEN: usize = 8 * 1024;
const CHR_BANK_LEN: usize = 1024;
/// The NES 2.0 submapper of the boards that do not switch program ROM.
const UNSWITCHED: u8 = 1;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct Namco108 {
    prg_banks: usize,
    chr_banks: usize,
    /// Whether R6 and R7 switch program ROM (every board but submapper 1's).
    prg_switched: bool,
    select: u8,
    registers: [u8; 8],
    mirroring: Mirroring,
}

impl Namco108 {
    pub(super) fn new(
        prg_len: usize,
        chr_len: usize,
        submapper: Option<u8>,
        mirroring: Mirroring,
    ) -> Result<Self, MapperError> {
        let (prg_banks, chr_banks) =
            check_sizes("Namco 108", prg_len, PRG_BANK_LEN, chr_len, CHR_BANK_LEN)?;
        if prg_banks < 2 {
            return Err(MapperError::PrgRomSize {
                board: "Namco 108",
                len: prg_len,
            });
        }
        Ok(Self {
            prg_banks,
            chr_banks,
            prg_switched: submapper != Some(UNSWITCHED),
            select: 0,
            registers: [0, 0, 0, 0, 0, 0, 0, 1],
            mirroring,
        })
    }
}

impl Banking for Namco108 {
    fn prg_offset(&self, addr: u16) -> usize {
        let window = usize::from((addr >> 13) & 0b11);
        let bank = match window {
            0 if self.prg_switched => usize::from(self.registers[6] & 0x0F),
            1 if self.prg_switched => usize::from(self.registers[7] & 0x0F),
            _ => self.prg_banks - 4 + window,
        };
        bank % self.prg_banks * PRG_BANK_LEN + usize::from(addr & 0x1FFF)
    }

    fn chr_offset(&self, addr: u16) -> usize {
        let [r0, r1, r2, r3, r4, r5, ..] = self.registers.map(|bank| bank & 0x3F);
        let bank = match addr >> 10 {
            0 => r0 & !1,
            1 => r0 | 1,
            2 => r1 & !1,
            3 => r1 | 1,
            4 => r2,
            5 => r3,
            6 => r4,
            _ => r5,
        };
        usize::from(bank) % self.chr_banks * CHR_BANK_LEN + usize::from(addr & 0x03FF)
    }

    fn write_register(&mut self, addr: u16, data: u8) {
        match addr & 0xE001 {
            0x8000 => self.select = data,
            0x8001 => self.registers[usize::from(self.select & 0b111)] = data,
            _ => {}
        }
    }

    fn registers(&self) -> Vec<MapperRegister> {
        const NAMES: [&str; 8] = ["R0", "R1", "R2", "R3", "R4", "R5", "R6", "R7"];
        [MapperRegister::new("Bank select", self.select)]
            .into_iter()
            .chain(
                NAMES
                    .iter()
                    .zip(self.registers)
                    .map(|(&name, value)| MapperRegister::new(name, value)),
            )
            .collect()
    }

    fn mirroring(&self) -> Mirroring {
        self.mirroring
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::{chr_kib, image, mapper, prg_kib};

    #[test]
    fn banks_like_an_mmc3_with_no_modes() {
        let mut namco = mapper(&image(206, 128 * 1024, 64 * 1024, 0));
        for (register, value) in [
            (0, 9),
            (1, 20),
            (2, 40),
            (3, 41),
            (4, 42),
            (5, 63),
            (6, 0x13),
            (7, 4),
        ] {
            namco.cpu_write(0x8000 | 0x40 | 0x80, register);
            namco.cpu_write(0x9FFF, value);
        }
        let prg = [0x8000, 0xA000, 0xC000, 0xE000].map(|a| prg_kib(&namco, a));
        assert_eq!(prg, [24, 32, 112, 120], "R6 keeps 4 bits; no PRG mode");
        let chr = [
            0x0000, 0x0400, 0x0800, 0x0C00, 0x1000, 0x1400, 0x1800, 0x1C00,
        ]
        .map(|a| chr_kib(&namco, a));
        assert_eq!(chr, [8, 9, 20, 21, 40, 41, 42, 63], "no CHR mode either");
        namco.cpu_write(0xA000, 0);
        namco.cpu_write(0xA001, 6);
        assert_eq!(prg_kib(&namco, 0x8000), 24, "nothing answers past $9FFF");
    }

    #[test]
    fn submapper_1_leaves_program_rom_alone() {
        let mut bytes = image(206, 32 * 1024, 32 * 1024, 0);
        bytes[7] |= 0x08;
        bytes[8] = 0x10;
        let mut namco = mapper(&bytes);
        namco.cpu_write(0x8000, 6);
        namco.cpu_write(0x8001, 3);
        let prg = [0x8000, 0xA000, 0xC000, 0xE000].map(|a| prg_kib(&namco, a));
        assert_eq!(prg, [0, 8, 16, 24]);
    }
}
