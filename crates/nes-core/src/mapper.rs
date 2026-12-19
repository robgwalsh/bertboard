//! Cartridge boards: the circuits that wire a cartridge's ROM and RAM to the
//! console.
//!
//! The iNES mapper number in a ROM's header names the board, and for a few
//! numbers the NES 2.0 submapper or the ROM's sizes tell apart boards that
//! share it. Every board here answers the same questions, through
//! [`Banking`]: where a CPU address in `$8000`–`$FFFF` lands in program ROM,
//! where a PPU address in `$0000`–`$1FFF` lands in pattern memory, whether
//! RAM answers at `$6000`, which kilobyte of nametable memory each of the
//! four nametables shows, and what a write to the board's registers does
//! (most decode `$8000`–`$FFFF`; [`Banking::low_write`] hears `$4020`–`$7FFF`
//! for the few that decode below). [`Mapper`] owns the memory and asks.
//! [`BOARDS`] lists them.
//!
//! | Mapper | Board              | Switches                                                  |
//! |--------|--------------------|-----------------------------------------------------------|
//! | 0      | NROM               | Nothing                                                   |
//! | 1      | MMC1 (SxROM)       | 16 or 32 KiB of PRG, 4 or 8 KiB of CHR, mirroring         |
//! | 2      | UxROM              | 16 KiB of PRG at `$8000`                                  |
//! | 3      | CNROM              | 8 KiB of CHR                                              |
//! | 4      | MMC3 (TxROM)       | 8 KiB of PRG, 1 and 2 KiB of CHR, mirroring; scanline IRQ |
//! | 7      | AxROM              | 32 KiB of PRG, and which nametable fills the screen       |
//! | 9      | MMC2 (PxROM)       | 8 KiB of PRG; CHR switched by the tiles the PPU fetches   |
//! | 10     | MMC4 (FxROM)       | 16 KiB of PRG; CHR as the MMC2                            |
//! | 11     | Color Dreams       | 32 KiB of PRG, 8 KiB of CHR                               |
//! | 13     | CPROM              | 4 KiB of its 16 KiB of CHR RAM, at `$1000`                |
//! | 28     | Action 53          | 16 KiB or 32 KiB of PRG, 8 KiB of CHR RAM, mirroring     |
//! | 34     | BNROM, NINA-001    | 32 KiB of PRG; NINA-001 also 4 KiB of CHR, from `$7FFD`   |
//! | 66     | GxROM              | 32 KiB of PRG, 8 KiB of CHR                               |
//! | 69     | Sunsoft FME-7      | 8 KiB of PRG and 1 KiB of CHR, a `$6000` window; cycle IRQ |
//! | 71     | Camerica (BF909x)  | 16 KiB of PRG at `$8000`; Fire Hawk's screen              |
//! | 78     | Holy Diver, Cosmo Carrier | 16 KiB of PRG, 8 KiB of CHR, mirroring             |
//! | 79     | NINA-03/06         | 32 KiB of PRG, 8 KiB of CHR, from `$4100`–`$5FFF`         |
//! | 118    | MMC3 (TxSROM)      | As the MMC3, with CHR bank bit 7 picking nametables       |
//! | 119    | MMC3 (TQROM)       | As the MMC3, with CHR bank bit 6 picking 8 KiB of CHR RAM |
//! | 180    | UNROM (74HC08)     | 16 KiB of PRG at `$C000`                                  |
//! | 206    | Namco 108 (DxROM)  | 8 KiB of PRG, 1 and 2 KiB of CHR                          |
//!
//! Nametable memory is taken as one 4 KiB space: the console's own 2 KiB
//! (CIRAM), then a four-screen cartridge's 2 KiB, which this module
//! allocates for any board whose header asks for it. Character memory is
//! likewise one space, the ROM then the RAM, as only TQROM carries both.
//!
//! Bank numbers past the end of a ROM wrap around, as on a board whose upper
//! address lines go nowhere. Writes to ROM are taken as they are written: the
//! bus conflicts of the discrete-logic boards (the ROM driving the data lines
//! at the same time) are not modelled, nor are the circuits with which
//! unlicensed boards defeated the lockout chip.
//!
//! References:
//! - <https://www.nesdev.org/wiki/Mapper>
//! - <https://www.nesdev.org/wiki/NES_2.0>

mod action53;
mod axrom;
mod bnrom;
mod camerica;
mod chr_latch;
mod cnrom;
mod cprom;
mod fme7;
mod irem78;
mod mmc1;
mod mmc2;
mod mmc3;
mod mmc4;
mod namco108;
mod nrom;
mod prg_chr_latch;
mod uxrom;

use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::cartridge::{Cartridge, Mirroring, NametablePage};
use crate::inspect::{MapperRegister, MapperState};
use crate::state;

use action53::Action53;
use axrom::Axrom;
use bnrom::Bnrom;
use camerica::Camerica;
use cnrom::Cnrom;
use cprom::Cprom;
use fme7::Fme7;
use irem78::Irem78;
use mmc1::Mmc1;
use mmc2::Mmc2;
use mmc3::Mmc3;
use mmc4::Mmc4;
use namco108::Namco108;
use nrom::Nrom;
use prg_chr_latch::{Layout, PrgChrLatch};
use uxrom::{Fixed, Uxrom};

/// Character RAM on a board whose header does not say how much (iNES 1.0).
const DEFAULT_CHR_RAM_LEN: usize = 8 * 1024;
/// RAM at `$6000` on a board whose header does not say how much. Few boards
/// without a battery have it, but an iNES 1.0 header cannot say, and test
/// ROMs report their results there, so it is always present.
const DEFAULT_PRG_RAM_LEN: usize = 8 * 1024;
const PRG_RAM_START: u16 = 0x6000;
const PRG_ROM_START: u16 = 0x8000;
/// The console's own nametable RAM (CIRAM): two kilobytes.
pub(crate) const CIRAM_LEN: usize = 2 * 1024;

/// Whether boards for `mapper` carry character RAM beside character ROM.
/// Only TQROM (119) does; every other board has one or the other.
fn chr_ram_beside_rom(mapper: u16) -> bool {
    mapper == 119
}

/// Character RAM on a board for `mapper` whose header does not say how
/// much (iNES 1.0).
fn default_chr_ram_len(mapper: u16) -> usize {
    match mapper {
        13 => cprom::CHR_RAM_LEN,
        28 => action53::CHR_RAM_LEN,
        119 => mmc3::TQROM_CHR_RAM_LEN,
        _ => DEFAULT_CHR_RAM_LEN,
    }
}

/// Whether a cartridge for `mapper` whose header asks for four-screen
/// nametables carries the RAM for them. Mapper 78's dumps set the flag only
/// to mark Holy Diver's wiring.
fn has_four_screen_ram(mapper: u16, mirroring: Mirroring) -> bool {
    mirroring == Mirroring::FourScreen && mapper != 78
}

/// Why a cartridge cannot be plugged in.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum MapperError {
    /// The cartridge needs a board this emulator does not implement.
    #[error("mapper {mapper} is not supported; mappers {supported} are", supported = supported_mappers())]
    Unsupported {
        /// The iNES mapper number from the header.
        mapper: u16,
    },
    /// The program ROM does not fit the board.
    #[error("{board} boards cannot hold {len} bytes of program ROM")]
    PrgRomSize {
        /// The board's name.
        board: &'static str,
        /// Length of the program ROM.
        len: usize,
    },
    /// The character ROM or RAM does not fit the board.
    #[error("{board} boards cannot hold {len} bytes of character memory")]
    ChrSize {
        /// The board's name.
        board: &'static str,
        /// Length of the character ROM, or of the character RAM if it has none.
        len: usize,
    },
}

/// A board this emulator runs: one wiring of one iNES mapper number.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BoardKind {
    /// The iNES mapper number.
    pub mapper: u16,
    /// The board, by the name its makers or NESdev give it, such as `NROM`
    /// or `TxROM`. Unique among [`BOARDS`].
    pub board: &'static str,
    /// The part that switches banks: a mapper chip such as `MMC3`, or the
    /// latch of a discrete-logic board. `None` on boards that switch nothing.
    pub banking_chip: Option<&'static str>,
}

/// Every board this emulator runs, by mapper number.
pub const BOARDS: &[BoardKind] = &[
    kinds::NROM,
    kinds::SXROM,
    kinds::UXROM,
    kinds::CNROM,
    kinds::TXROM,
    kinds::AXROM,
    kinds::PXROM,
    kinds::FXROM,
    kinds::COLOR_DREAMS,
    kinds::CPROM,
    kinds::ACTION_53,
    kinds::BNROM,
    kinds::NINA_001,
    kinds::GXROM,
    kinds::FME7,
    kinds::CAMERICA,
    kinds::COSMO_CARRIER,
    kinds::HOLY_DIVER,
    kinds::NINA_03,
    kinds::TXSROM,
    kinds::TQROM,
    kinds::UNROM_180,
    kinds::DXROM,
];

/// The rows of [`BOARDS`], by name, for the boards to return.
mod kinds {
    use super::BoardKind;

    const fn kind(mapper: u16, board: &'static str, chip: Option<&'static str>) -> BoardKind {
        BoardKind {
            mapper,
            board,
            banking_chip: chip,
        }
    }

    pub(super) const NROM: BoardKind = kind(0, "NROM", None);
    pub(super) const SXROM: BoardKind = kind(1, "SxROM", Some("MMC1"));
    pub(super) const UXROM: BoardKind = kind(2, "UxROM", Some("74HC161"));
    pub(super) const CNROM: BoardKind = kind(3, "CNROM", Some("74HC161"));
    pub(super) const TXROM: BoardKind = kind(4, "TxROM", Some("MMC3"));
    pub(super) const AXROM: BoardKind = kind(7, "AxROM", Some("74HC161"));
    pub(super) const PXROM: BoardKind = kind(9, "PxROM", Some("MMC2"));
    pub(super) const FXROM: BoardKind = kind(10, "FxROM", Some("MMC4"));
    pub(super) const COLOR_DREAMS: BoardKind = kind(11, "Color Dreams", Some("74LS377"));
    pub(super) const CPROM: BoardKind = kind(13, "CPROM", Some("74HC161"));
    pub(super) const ACTION_53: BoardKind = kind(28, "Action 53", Some("CPLD"));
    pub(super) const BNROM: BoardKind = kind(34, "BNROM", Some("74HC161"));
    pub(super) const NINA_001: BoardKind = kind(34, "NINA-001", Some("74HCT173"));
    pub(super) const GXROM: BoardKind = kind(66, "GxROM", Some("74HC161"));
    pub(super) const FME7: BoardKind = kind(69, "FME-7", Some("FME-7"));
    pub(super) const CAMERICA: BoardKind = kind(71, "Camerica", Some("BF9093"));
    pub(super) const COSMO_CARRIER: BoardKind = kind(78, "Cosmo Carrier", Some("74HC161"));
    pub(super) const HOLY_DIVER: BoardKind = kind(78, "Holy Diver", Some("74HC161"));
    pub(super) const NINA_03: BoardKind = kind(79, "NINA-03/06", Some("discrete latch"));
    pub(super) const TXSROM: BoardKind = kind(118, "TxSROM", Some("MMC3"));
    pub(super) const TQROM: BoardKind = kind(119, "TQROM", Some("MMC3"));
    pub(super) const UNROM_180: BoardKind = kind(180, "UNROM-180", Some("74HC161"));
    pub(super) const DXROM: BoardKind = kind(206, "DxROM", Some("Namco 108"));
}

/// The supported mapper numbers in words, for [`MapperError::Unsupported`].
fn supported_mappers() -> String {
    let mut numbers: Vec<u16> = BOARDS.iter().map(|kind| kind.mapper).collect();
    numbers.dedup();
    let words: Vec<String> = numbers.iter().map(u16::to_string).collect();
    match words.split_last() {
        Some((last, rest)) if !rest.is_empty() => format!("{} and {last}", rest.join(", ")),
        _ => words.concat(),
    }
}

/// How many banks of `bank_len` bytes `len` bytes make: a whole number, at
/// least one.
fn banks(len: usize, bank_len: usize) -> Option<usize> {
    (len >= bank_len && len.is_multiple_of(bank_len)).then_some(len / bank_len)
}

/// The size checks every board makes: program ROM in whole banks of
/// `prg_bank_len`, and character memory in whole banks of `chr_bank_len`.
/// Returns the number of banks of each.
fn check_sizes(
    board: &'static str,
    prg_len: usize,
    prg_bank_len: usize,
    chr_len: usize,
    chr_bank_len: usize,
) -> Result<(usize, usize), MapperError> {
    let prg = banks(prg_len, prg_bank_len).ok_or(MapperError::PrgRomSize {
        board,
        len: prg_len,
    })?;
    let chr = banks(chr_len, chr_bank_len).ok_or(MapperError::ChrSize {
        board,
        len: chr_len,
    })?;
    Ok((prg, chr))
}

/// Why saved RAM could not be put back in a cartridge.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum SaveRamError {
    /// The cartridge has no battery, so nothing on it is saved.
    #[error("the cartridge has no battery-backed RAM")]
    NoBattery,
    /// The saved RAM is not the size of the cartridge's RAM.
    #[error("the saved RAM is {len} bytes, but the cartridge holds {expected}")]
    Length {
        /// Bytes of RAM on the cartridge.
        expected: usize,
        /// Bytes in the save.
        len: usize,
    },
}

/// What a cartridge is: its board, and how much memory it carries.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CartridgeInfo {
    /// The iNES mapper number.
    pub mapper: u16,
    /// The board family, by Nintendo's name for it, such as `NROM` or
    /// `TxROM`.
    pub board: &'static str,
    /// The part that switches banks: a mapper chip such as `MMC3`, or the
    /// latch of a discrete-logic board. `None` on boards that switch nothing.
    pub banking_chip: Option<&'static str>,
    /// Bytes of program ROM.
    pub prg_rom_len: usize,
    /// Bytes of character memory: the ROM, then the RAM, taken as one, as
    /// [`Board::chr_offset`](crate::board::Board::chr_offset) counts them.
    pub chr_len: usize,
    /// Bytes of that which are RAM: all of it, none of it, or (on TQROM)
    /// the 8 KiB after the ROM.
    pub chr_ram_len: usize,
    /// Bytes of RAM at `$6000`, 0 if there is none.
    pub prg_ram_len: usize,
    /// Whether a battery keeps that RAM, so games save in it.
    pub battery: bool,
}

/// What a board's logic decides. Offsets it returns are always inside the
/// memory it was built for.
trait Banking {
    /// Where `addr` (`$8000`–`$FFFF`) lands in program ROM.
    fn prg_offset(&self, addr: u16) -> usize;

    /// Where `addr` (`$0000`–`$1FFF`) lands in pattern memory.
    fn chr_offset(&self, addr: u16) -> usize;

    /// Where `addr` (`$6000`–`$7FFF`) lands in PRG RAM, or `None` if the
    /// board has switched the RAM off.
    fn prg_ram_offset(&self, addr: u16) -> Option<usize> {
        Some(usize::from(addr - PRG_RAM_START))
    }

    /// Where `addr` (`$6000`–`$7FFF`) lands in program ROM, for the boards
    /// that can switch ROM in there instead of RAM.
    fn low_prg_offset(&self, _addr: u16) -> Option<usize> {
        None
    }

    /// Whether PRG RAM takes writes.
    fn prg_ram_writable(&self) -> bool {
        true
    }

    /// A CPU write to `$8000`–`$FFFF`, where most boards' registers are.
    fn write_register(&mut self, addr: u16, data: u8);

    /// A CPU write to `$4020`–`$7FFF`, which a few boards decode for
    /// registers of their own. RAM at `$6000` takes the write as well.
    fn low_write(&mut self, _addr: u16, _data: u8) {}

    /// How the four nametables share the console's nametable RAM.
    fn mirroring(&self) -> Mirroring;

    /// Which kilobyte of nametable memory `quadrant` (0–3, for `$2000`,
    /// `$2400`, `$2800` and `$2C00`) shows: by default, as
    /// [`mirroring`](Banking::mirroring) says. Boards that drive CIRAM A10
    /// from something else answer for themselves.
    fn nametable_page(&self, quadrant: u8) -> NametablePage {
        self.mirroring().page(quadrant)
    }

    /// The PPU has just read or written `addr`, or pointed its address bus
    /// at it.
    fn ppu_bus(&mut self, _addr: u16) {}

    /// A CPU cycle has ended: the fall of M2, the CPU's clock output.
    fn cpu_cycle(&mut self) {}

    /// Whether the board holds /IRQ low.
    fn irq(&self) -> bool {
        false
    }

    /// The board's registers, for tools that show them.
    fn registers(&self) -> Vec<MapperRegister> {
        Vec::new()
    }
}

/// The supported boards. A closed set, so calls are matched, not dispatched
/// through a vtable.
#[derive(Debug, Clone, Serialize, Deserialize)]
enum Logic {
    Nrom(Nrom),
    Mmc1(Mmc1),
    Uxrom(Uxrom),
    Cnrom(Cnrom),
    Mmc3(Mmc3),
    Axrom(Axrom),
    Mmc2(Mmc2),
    Mmc4(Mmc4),
    PrgChrLatch(PrgChrLatch),
    Cprom(Cprom),
    Bnrom(Bnrom),
    Camerica(Camerica),
    Irem78(Irem78),
    Namco108(Namco108),
    Action53(Action53),
    Fme7(Fme7),
}

/// Calls the same method on whichever board `$logic` is.
macro_rules! each_board {
    ($logic:expr, $board:ident => $call:expr) => {
        match $logic {
            Logic::Nrom($board) => $call,
            Logic::Mmc1($board) => $call,
            Logic::Uxrom($board) => $call,
            Logic::Cnrom($board) => $call,
            Logic::Mmc3($board) => $call,
            Logic::Axrom($board) => $call,
            Logic::Mmc2($board) => $call,
            Logic::Mmc4($board) => $call,
            Logic::PrgChrLatch($board) => $call,
            Logic::Cprom($board) => $call,
            Logic::Bnrom($board) => $call,
            Logic::Camerica($board) => $call,
            Logic::Irem78($board) => $call,
            Logic::Namco108($board) => $call,
            Logic::Action53($board) => $call,
            Logic::Fme7($board) => $call,
        }
    };
}

impl Logic {
    /// Which of [`BOARDS`] this is. The discrete boards latch the bank
    /// number in a 74HC161 counter.
    fn kind(&self) -> BoardKind {
        match self {
            Self::Nrom(_) => kinds::NROM,
            Self::Mmc1(_) => kinds::SXROM,
            Self::Uxrom(board) => match board.fixed() {
                Fixed::Last => kinds::UXROM,
                Fixed::First => kinds::UNROM_180,
            },
            Self::Cnrom(_) => kinds::CNROM,
            Self::Mmc3(board) => match board.wiring() {
                mmc3::Wiring::Txrom => kinds::TXROM,
                mmc3::Wiring::Txsrom => kinds::TXSROM,
                mmc3::Wiring::Tqrom => kinds::TQROM,
            },
            Self::Axrom(_) => kinds::AXROM,
            Self::Mmc2(_) => kinds::PXROM,
            Self::Mmc4(_) => kinds::FXROM,
            Self::PrgChrLatch(board) => match board.layout() {
                Layout::ColorDreams => kinds::COLOR_DREAMS,
                Layout::Gxrom => kinds::GXROM,
                Layout::Nina03 => kinds::NINA_03,
            },
            Self::Cprom(_) => kinds::CPROM,
            Self::Bnrom(board) => match board.wiring() {
                bnrom::Wiring::Bnrom => kinds::BNROM,
                bnrom::Wiring::Nina001 => kinds::NINA_001,
            },
            Self::Camerica(_) => kinds::CAMERICA,
            Self::Irem78(board) => match board.wiring() {
                irem78::Wiring::CosmoCarrier => kinds::COSMO_CARRIER,
                irem78::Wiring::HolyDiver => kinds::HOLY_DIVER,
            },
            Self::Namco108(_) => kinds::DXROM,
            Self::Action53(_) => kinds::ACTION_53,
            Self::Fme7(_) => kinds::FME7,
        }
    }
}

impl Banking for Logic {
    fn prg_offset(&self, addr: u16) -> usize {
        each_board!(self, board => board.prg_offset(addr))
    }

    fn chr_offset(&self, addr: u16) -> usize {
        each_board!(self, board => board.chr_offset(addr))
    }

    fn prg_ram_offset(&self, addr: u16) -> Option<usize> {
        each_board!(self, board => board.prg_ram_offset(addr))
    }

    fn low_prg_offset(&self, addr: u16) -> Option<usize> {
        each_board!(self, board => board.low_prg_offset(addr))
    }

    fn prg_ram_writable(&self) -> bool {
        each_board!(self, board => board.prg_ram_writable())
    }

    fn write_register(&mut self, addr: u16, data: u8) {
        each_board!(self, board => board.write_register(addr, data));
    }

    fn low_write(&mut self, addr: u16, data: u8) {
        each_board!(self, board => board.low_write(addr, data));
    }

    fn mirroring(&self) -> Mirroring {
        each_board!(self, board => board.mirroring())
    }

    fn nametable_page(&self, quadrant: u8) -> NametablePage {
        each_board!(self, board => board.nametable_page(quadrant))
    }

    fn ppu_bus(&mut self, addr: u16) {
        each_board!(self, board => board.ppu_bus(addr));
    }

    fn cpu_cycle(&mut self) {
        each_board!(self, board => board.cpu_cycle());
    }

    fn irq(&self) -> bool {
        each_board!(self, board => board.irq())
    }

    fn registers(&self) -> Vec<MapperRegister> {
        each_board!(self, board => board.registers())
    }
}

/// A cartridge plugged into the console: its memory, and the board logic
/// that maps it.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub(crate) struct Mapper {
    /// Left out of save states, as is `chr_rom`: they come with the cartridge.
    #[serde(skip)]
    prg_rom: Box<[u8]>,
    /// Character ROM; empty if the cartridge has RAM instead.
    #[serde(skip)]
    chr_rom: Box<[u8]>,
    /// Character RAM; empty if the cartridge has only ROM. Boards count its
    /// bytes after the ROM's.
    chr_ram: Box<[u8]>,
    /// A four-screen cartridge's own 2 KiB of nametable RAM, for the
    /// nametables at `$2800` and `$2C00`; empty on every other cartridge.
    nametable_ram: Box<[u8]>,
    /// Names the ROM in save states.
    #[serde(skip)]
    fingerprint: u64,
    /// RAM at `$6000`, possibly in several banks; empty if there is none.
    prg_ram: Box<[u8]>,
    /// Whether a battery keeps `prg_ram` while the power is off.
    battery: bool,
    /// Writes to `prg_ram` since power-on, so a saver can tell it changed.
    /// A count for observers, not hardware, so states leave it out.
    #[serde(skip)]
    prg_ram_writes: u64,
    /// The iNES mapper number.
    number: u16,
    logic: Logic,
}

impl Mapper {
    /// Plugs `cartridge` into the board its header names.
    pub(crate) fn new(cartridge: Cartridge) -> Result<Self, MapperError> {
        let mirroring = cartridge.mirroring();
        let mapper = cartridge.mapper();
        let submapper = cartridge.submapper();
        let chr_is_ram = cartridge.chr_rom().is_empty();
        let chr_ram_bytes = if chr_is_ram || chr_ram_beside_rom(mapper) {
            cartridge
                .chr_ram_len()
                .filter(|&len| len > 0)
                .unwrap_or(default_chr_ram_len(mapper))
        } else {
            0
        };
        let chr_rom_len = cartridge.chr_rom().len();
        let chr_len = chr_rom_len + chr_ram_bytes;
        let prg_ram_len = cartridge.prg_ram_len().unwrap_or(DEFAULT_PRG_RAM_LEN);
        let prg_len = cartridge.prg_rom().len();
        let battery = cartridge.has_battery();
        let (prg_rom, chr_rom) = cartridge.into_roms();
        let latch = |layout| PrgChrLatch::new(layout, prg_len, chr_len, mirroring);
        let mmc3 = |wiring| Mmc3::new(wiring, prg_len, chr_len, mirroring);
        let logic = match mapper {
            0 => Logic::Nrom(Nrom::new(prg_len, chr_len, mirroring)?),
            1 => Logic::Mmc1(Mmc1::new(prg_len, chr_len, chr_is_ram, prg_ram_len)?),
            2 => Logic::Uxrom(Uxrom::new(Fixed::Last, prg_len, chr_len, mirroring)?),
            3 => Logic::Cnrom(Cnrom::new(prg_len, chr_len, mirroring)?),
            4 => Logic::Mmc3(mmc3(mmc3::Wiring::Txrom)?),
            7 => Logic::Axrom(Axrom::new(prg_len, chr_len)?),
            9 => Logic::Mmc2(Mmc2::new(prg_len, chr_len, mirroring)?),
            10 => Logic::Mmc4(Mmc4::new(prg_len, chr_len, mirroring)?),
            11 => Logic::PrgChrLatch(latch(Layout::ColorDreams)?),
            13 => Logic::Cprom(Cprom::new(prg_len, chr_len, mirroring)?),
            28 => Logic::Action53(Action53::new(prg_len, chr_len, mirroring)?),
            34 => Logic::Bnrom(Bnrom::new(
                bnrom::Wiring::of(submapper, chr_rom_len),
                prg_len,
                chr_len,
                mirroring,
            )?),
            66 => Logic::PrgChrLatch(latch(Layout::Gxrom)?),
            69 => Logic::Fme7(Fme7::new(prg_len, chr_len)?),
            71 => Logic::Camerica(Camerica::new(prg_len, chr_len, submapper, mirroring)?),
            78 => Logic::Irem78(Irem78::new(
                irem78::Wiring::of(submapper, mirroring),
                prg_len,
                chr_len,
            )?),
            79 => Logic::PrgChrLatch(latch(Layout::Nina03)?),
            118 => Logic::Mmc3(mmc3(mmc3::Wiring::Txsrom)?),
            119 => Logic::Mmc3(mmc3(mmc3::Wiring::Tqrom)?),
            180 => Logic::Uxrom(Uxrom::new(Fixed::First, prg_len, chr_len, mirroring)?),
            206 => Logic::Namco108(Namco108::new(prg_len, chr_len, submapper, mirroring)?),
            mapper => return Err(MapperError::Unsupported { mapper }),
        };
        let fingerprint = state::fingerprint([
            &mapper.to_le_bytes()[..],
            &[submapper.unwrap_or(u8::MAX)],
            &prg_rom,
            &chr_rom,
        ]);
        Ok(Self {
            prg_rom: prg_rom.into_boxed_slice(),
            chr_rom: chr_rom.into_boxed_slice(),
            chr_ram: vec![0; chr_ram_bytes].into_boxed_slice(),
            nametable_ram: if has_four_screen_ram(mapper, mirroring) {
                vec![0; CIRAM_LEN].into_boxed_slice()
            } else {
                Box::default()
            },
            fingerprint,
            prg_ram: vec![0; prg_ram_len].into_boxed_slice(),
            battery,
            prg_ram_writes: 0,
            number: mapper,
            logic,
        })
    }

    /// What the cartridge is.
    pub(crate) fn info(&self) -> CartridgeInfo {
        let kind = self.logic.kind();
        CartridgeInfo {
            mapper: self.number,
            board: kind.board,
            banking_chip: kind.banking_chip,
            prg_rom_len: self.prg_rom.len(),
            chr_len: self.chr_rom.len() + self.chr_ram.len(),
            chr_ram_len: self.chr_ram.len(),
            prg_ram_len: self.prg_ram.len(),
            battery: self.battery,
        }
    }

    /// The banking logic's registers and outputs, for tools that show them.
    pub(crate) fn inspect(&self) -> MapperState {
        MapperState {
            pages: [0, 1, 2, 3].map(|quadrant| self.nametable_page(quadrant)),
            irq: self.logic.irq(),
            registers: self.logic.registers(),
        }
    }

    /// The RAM a battery keeps, if the cartridge has a battery and RAM.
    pub(crate) fn save_ram(&self) -> Option<&[u8]> {
        (self.battery && !self.prg_ram.is_empty()).then_some(&self.prg_ram)
    }

    /// Puts saved RAM back, as if the battery had kept it.
    pub(crate) fn load_save_ram(&mut self, data: &[u8]) -> Result<(), SaveRamError> {
        if !self.battery {
            return Err(SaveRamError::NoBattery);
        }
        if data.len() != self.prg_ram.len() {
            return Err(SaveRamError::Length {
                expected: self.prg_ram.len(),
                len: data.len(),
            });
        }
        self.prg_ram.copy_from_slice(data);
        Ok(())
    }

    /// Writes to the cartridge's RAM since power-on.
    pub(crate) fn save_ram_writes(&self) -> u64 {
        self.prg_ram_writes
    }

    /// The byte of program ROM at `addr` (`$8000`–`$FFFF`).
    pub(crate) fn prg_read(&self, addr: u16) -> u8 {
        self.prg_rom[self.logic.prg_offset(addr)]
    }

    /// The byte the cartridge drives onto the data bus for a CPU read of
    /// `addr`, or `None` if nothing on the board answers at that address.
    pub(crate) fn cpu_read(&self, addr: u16) -> Option<u8> {
        match addr {
            PRG_ROM_START.. => Some(self.prg_read(addr)),
            PRG_RAM_START.. => match self.logic.low_prg_offset(addr) {
                Some(offset) => Some(self.prg_rom[offset]),
                None => self.prg_ram_index(addr).map(|index| self.prg_ram[index]),
            },
            _ => None,
        }
    }

    /// A CPU write to the cartridge (`$4020`–`$FFFF`): to its registers, its
    /// RAM, or both.
    pub(crate) fn cpu_write(&mut self, addr: u16, data: u8) {
        if addr >= PRG_ROM_START {
            self.logic.write_register(addr, data);
            return;
        }
        self.logic.low_write(addr, data);
        if addr >= PRG_RAM_START
            && self.logic.prg_ram_writable()
            && let Some(index) = self.prg_ram_index(addr)
        {
            self.prg_ram[index] = data;
            self.prg_ram_writes = self.prg_ram_writes.wrapping_add(1);
        }
    }

    /// Where a CPU read of `addr` (`$8000`–`$FFFF`) lands in program ROM, as
    /// the board is switched now.
    pub(crate) fn prg_rom_offset(&self, addr: u16) -> Option<usize> {
        (addr >= PRG_ROM_START).then(|| self.logic.prg_offset(addr))
    }

    /// Where a PPU access to `addr` (`$0000`–`$1FFF`) lands in character
    /// memory, as the board is switched now.
    pub(crate) fn chr_offset(&self, addr: u16) -> usize {
        self.logic.chr_offset(addr)
    }

    fn prg_ram_index(&self, addr: u16) -> Option<usize> {
        if self.prg_ram.is_empty() {
            return None;
        }
        self.logic
            .prg_ram_offset(addr)
            .map(|offset| offset % self.prg_ram.len())
    }

    /// A PPU read of the pattern tables, `$0000`–`$1FFF`.
    pub(crate) fn chr_read(&self, addr: u16) -> u8 {
        self.chr_at(self.logic.chr_offset(addr))
    }

    /// The byte at `offset` in character memory (ROM, then RAM), as
    /// [`chr_offset`](Self::chr_offset) gives offsets.
    pub(crate) fn chr_at(&self, offset: usize) -> u8 {
        match offset.checked_sub(self.chr_rom.len()) {
            Some(ram) => self.chr_ram[ram],
            None => self.chr_rom[offset],
        }
    }

    /// A PPU write to the pattern tables. Character ROM ignores it.
    pub(crate) fn chr_write(&mut self, addr: u16, data: u8) {
        let offset = self.logic.chr_offset(addr);
        if let Some(ram) = offset.checked_sub(self.chr_rom.len())
            && let Some(byte) = self.chr_ram.get_mut(ram)
        {
            *byte = data;
        }
    }

    /// The fingerprint of the cartridge's ROM.
    pub(crate) fn fingerprint(&self) -> u64 {
        self.fingerprint
    }

    /// Takes the ROM from `current`, the mapper this one, read from a save
    /// state, replaces. The RAM's write count moves on from `current`'s, so
    /// a saver sees the RAM may have changed.
    pub(crate) fn take_roms(&mut self, current: &mut Mapper) {
        self.prg_rom = std::mem::take(&mut current.prg_rom);
        self.chr_rom = std::mem::take(&mut current.chr_rom);
        self.fingerprint = current.fingerprint;
        self.prg_ram_writes = current.prg_ram_writes.wrapping_add(1);
    }

    /// Which kilobyte of nametable memory `quadrant` (0–3) shows. A
    /// four-screen cartridge's own RAM answers for the lower two, whatever
    /// its banking chip says about mirroring.
    fn nametable_page(&self, quadrant: u8) -> NametablePage {
        if self.nametable_ram.is_empty() {
            self.logic.nametable_page(quadrant)
        } else {
            Mirroring::FourScreen.page(quadrant)
        }
    }

    /// Where a nametable address (`$2000`–`$3EFF`) lands in nametable
    /// memory, taken as one 4 KiB space: the console's 2 KiB (CIRAM), then a
    /// four-screen cartridge's own 2 KiB. The board drives CIRAM's A10 line.
    pub(crate) fn nametable_index(&self, addr: u16) -> usize {
        let [_, quadrant] = ((addr >> 10) & 0b11).to_be_bytes();
        self.nametable_page(quadrant).offset() | usize::from(addr & 0x03FF)
    }

    /// The nametable byte at `addr`, from the console's `ciram` or the
    /// cartridge's own RAM.
    pub(crate) fn nametable_read(&self, ciram: &[u8; CIRAM_LEN], addr: u16) -> u8 {
        let index = self.nametable_index(addr);
        match index.checked_sub(CIRAM_LEN) {
            Some(cart) => self.nametable_ram[cart],
            None => ciram[index],
        }
    }

    /// A write to the nametable byte at `addr`, in the console's `ciram` or
    /// the cartridge's own RAM.
    pub(crate) fn nametable_write(&mut self, ciram: &mut [u8; CIRAM_LEN], addr: u16, data: u8) {
        let index = self.nametable_index(addr);
        match index.checked_sub(CIRAM_LEN) {
            Some(cart) => self.nametable_ram[cart] = data,
            None => ciram[index] = data,
        }
    }

    /// The PPU has just accessed `addr`, or pointed its address bus at it.
    pub(crate) fn ppu_bus(&mut self, addr: u16) {
        self.logic.ppu_bus(addr);
    }

    /// A CPU cycle has ended.
    pub(crate) fn cpu_cycle(&mut self) {
        self.logic.cpu_cycle();
    }

    /// Whether the cartridge holds /IRQ low.
    pub(crate) fn irq(&self) -> bool {
        self.logic.irq()
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    /// An iNES image for `mapper` whose program ROM holds each offset's bank
    /// number (in `prg_bank_len` units) at that bank's first byte, and whose
    /// character ROM holds each 1 KiB bank's number at its first byte.
    pub(crate) fn image(mapper: u8, prg_len: usize, chr_len: usize, flags6: u8) -> Vec<u8> {
        let mut bytes = vec![
            b'N',
            b'E',
            b'S',
            0x1A,
            u8::try_from(prg_len / (16 * 1024)).unwrap(),
            u8::try_from(chr_len / (8 * 1024)).unwrap(),
            (mapper << 4) | flags6,
            mapper & 0xF0,
        ];
        bytes.resize(16, 0);
        bytes.extend((0..prg_len).map(|i| u8::try_from(i / 1024 % 256).unwrap()));
        bytes.extend((0..chr_len).map(|i| u8::try_from(i / 1024 % 256).unwrap()));
        bytes
    }

    /// A mapper for `image`.
    pub(crate) fn mapper(image: &[u8]) -> Mapper {
        Mapper::new(Cartridge::from_ines(image).unwrap()).unwrap()
    }

    /// Which 1 KiB of program ROM `addr` reads from.
    pub(crate) fn prg_kib(mapper: &Mapper, addr: u16) -> usize {
        mapper.prg_rom_offset(addr).unwrap() / 1024
    }

    /// Which 1 KiB of character memory `addr` reads from.
    pub(crate) fn chr_kib(mapper: &Mapper, addr: u16) -> usize {
        mapper.chr_offset(addr) / 1024
    }

    #[test]
    fn keeps_battery_backed_ram_and_counts_writes_to_it() {
        // MMC1 with a battery: flags 6 bit 1.
        let mut saved = mapper(&image(1, 128 * 1024, 0, 0b0000_0010));
        assert_eq!(saved.save_ram().map(<[u8]>::len), Some(8 * 1024));
        saved.cpu_write(0x6000, 0x42);
        saved.cpu_write(0x7FFF, 0x99);
        assert_eq!(saved.save_ram_writes(), 2);
        let ram = saved.save_ram().unwrap().to_vec();
        assert_eq!((ram[0], ram[0x1FFF]), (0x42, 0x99));

        let mut fresh = mapper(&image(1, 128 * 1024, 0, 0b0000_0010));
        fresh.load_save_ram(&ram).unwrap();
        assert_eq!(fresh.cpu_read(0x6000), Some(0x42));
        assert_eq!(
            fresh.load_save_ram(&[0; 16]),
            Err(SaveRamError::Length {
                expected: 8 * 1024,
                len: 16
            })
        );

        let mut volatile = mapper(&image(1, 128 * 1024, 0, 0));
        assert_eq!(volatile.save_ram(), None);
        assert_eq!(volatile.load_save_ram(&ram), Err(SaveRamError::NoBattery));
    }

    #[test]
    fn describes_the_cartridge() {
        let info = mapper(&image(4, 128 * 1024, 0, 0)).info();
        assert_eq!(
            info,
            CartridgeInfo {
                mapper: 4,
                board: "TxROM",
                banking_chip: Some("MMC3"),
                prg_rom_len: 128 * 1024,
                chr_len: 8 * 1024,
                chr_ram_len: 8 * 1024,
                prg_ram_len: 8 * 1024,
                battery: false,
            }
        );
        let nrom = mapper(&image(0, 32 * 1024, 8 * 1024, 0)).info();
        assert_eq!(
            (nrom.board, nrom.banking_chip, nrom.chr_ram_len),
            ("NROM", None, 0)
        );
    }

    #[test]
    fn every_board_is_listed_once_by_name() {
        for kind in BOARDS {
            let named = BOARDS.iter().filter(|other| other.board == kind.board);
            assert_eq!(named.count(), 1, "{} is listed once", kind.board);
        }
        assert!(
            BOARDS.is_sorted_by_key(|kind| kind.mapper),
            "listed by mapper number"
        );
    }

    #[test]
    fn names_the_supported_mappers_when_refusing_one() {
        let message = MapperError::Unsupported { mapper: 5 }.to_string();
        assert!(
            message.starts_with("mapper 5 is not supported; mappers 0, 1, 2,"),
            "{message}"
        );
        assert!(message.ends_with(" are"), "{message}");
    }

    #[test]
    fn ram_answers_at_6000_and_nothing_below() {
        let mut nrom = mapper(&image(0, 16 * 1024, 8 * 1024, 0));
        nrom.cpu_write(0x6000, 0x12);
        nrom.cpu_write(0x7FFF, 0x34);
        assert_eq!(nrom.cpu_read(0x6000), Some(0x12));
        assert_eq!(nrom.cpu_read(0x7FFF), Some(0x34));
        assert_eq!(nrom.cpu_read(0x5FFF), None);
        nrom.cpu_write(0x8000, 0xFF);
        assert_eq!(nrom.cpu_read(0x8000), Some(0), "ROM ignores writes");
    }

    #[test]
    fn character_rom_ignores_writes_and_ram_takes_them() {
        let mut rom = mapper(&image(0, 16 * 1024, 8 * 1024, 0));
        let before = rom.chr_read(0x1234);
        rom.chr_write(0x1234, before.wrapping_add(1));
        assert_eq!(rom.chr_read(0x1234), before);

        let mut ram = mapper(&image(0, 16 * 1024, 0, 0));
        ram.chr_write(0x1FFF, 0xAB);
        assert_eq!(ram.chr_read(0x1FFF), 0xAB);
    }

    #[test]
    fn mirroring_picks_the_nametable_ram_half() {
        let horizontal = mapper(&image(0, 16 * 1024, 8 * 1024, 0));
        let vertical = mapper(&image(0, 16 * 1024, 8 * 1024, 1));
        let halves = |mapper: &Mapper| {
            [0x2000, 0x2400, 0x2800, 0x2C00].map(|addr| mapper.nametable_index(addr + 5))
        };
        assert_eq!(halves(&horizontal), [0x005, 0x005, 0x405, 0x405]);
        assert_eq!(halves(&vertical), [0x005, 0x405, 0x005, 0x405]);
        assert_eq!(
            vertical.nametable_index(0x3EFF),
            0x6FF,
            "$3000-$3EFF repeats $2000-$2EFF"
        );
    }

    #[test]
    fn takes_ram_sizes_from_nes_2_0_headers() {
        let mut bytes = image(0, 16 * 1024, 0, 0);
        bytes[7] |= 0x08;
        bytes[10] = 0;
        bytes[11] = 0x09;
        let mut nes2 = mapper(&bytes);
        assert_eq!(nes2.cpu_read(0x6000), None, "the header says no PRG RAM");
        nes2.chr_write(0x0000, 0x42);
        assert_eq!(nes2.chr_ram.len(), 32 * 1024);
    }

    #[test]
    fn four_screen_cartridges_bring_their_own_nametable_ram() {
        let mut four = mapper(&image(4, 128 * 1024, 128 * 1024, 0b1000));
        let mut ciram = [0; CIRAM_LEN];
        for (screen, addr) in [0x2000, 0x2400, 0x2800, 0x2C00].into_iter().enumerate() {
            four.nametable_write(&mut ciram, addr + 5, u8::try_from(screen).unwrap() + 1);
        }
        let screens =
            [0x2000, 0x2400, 0x2800, 0x2C00].map(|addr| four.nametable_read(&ciram, addr + 5));
        assert_eq!(screens, [1, 2, 3, 4], "four screens, none mirrored");
        assert_eq!(
            (ciram[0x005], ciram[0x405]),
            (1, 2),
            "the console holds two"
        );
        four.cpu_write(0xA000, 1);
        assert_eq!(
            four.nametable_read(&ciram, 0x2C05),
            4,
            "MMC3's mirroring bit has no say"
        );
        assert_eq!(
            four.inspect().pages,
            [0, 1, 2, 3].map(|quadrant| Mirroring::FourScreen.page(quadrant))
        );
    }

    #[test]
    fn refuses_unknown_mappers() {
        let cartridge = Cartridge::from_ines(&image(5, 16 * 1024, 8 * 1024, 0)).unwrap();
        assert_eq!(
            Mapper::new(cartridge).unwrap_err(),
            MapperError::Unsupported { mapper: 5 }
        );
    }
}
