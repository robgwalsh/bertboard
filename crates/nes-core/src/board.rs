//! The NES mainboard: the chips around the CPU and how they are wired.
//!
//! The CPU's address space:
//!
//! | Address         | What answers                                                   |
//! |-----------------|----------------------------------------------------------------|
//! | `$0000`–`$1FFF` | 2 KiB of work RAM, repeated four times                         |
//! | `$2000`–`$3FFF` | The PPU's eight registers, repeated every 8 bytes              |
//! | `$4000`–`$4013` | APU registers (write only)                                     |
//! | `$4014`         | Starts sprite DMA in the [`Cpu`]                               |
//! | `$4015`         | APU channel enables and status                                 |
//! | `$4016`         | Controller port 1, and the strobe for both ports               |
//! | `$4017`         | Controller port 2 (read); the APU frame counter (write)        |
//! | `$4020`–`$FFFF` | The cartridge                                                  |
//!
//! Reading an address nothing answers returns *open bus*: the data lines are
//! left floating and still hold the last value driven onto them.
//!
//! The APU runs one tick per CPU cycle, after the cycle's access. Its DMC
//! channel fetches sample bytes through the CPU's DMA unit
//! ([`Bus::dmc_dma_request`]). If [`set_audio`](Board::set_audio) has given
//! the board a [`Resampler`], the APU's output goes to it every cycle.
//!
//! A `$4016` write sets the 2A03's output latch, but its OUT0 pin, the
//! controllers' strobe, only takes the latch's value as a get cycle ends: a
//! value written on a put cycle and replaced on the get cycle after never
//! reaches them (AccuracyCoin's Controller Strobing).
//!
//! The 2A03 decodes its own registers (`$4000`–`$401F`) from two address
//! buses at once: lines 15–5 of its 6502 core's and lines 4–0 of the bus the
//! chip drives out, which carries the DMA units' addresses while they have
//! the core halted. So DMA reaches the registers only while the halted core
//! holds an address in `$4000`–`$401F`, and then at every address with the
//! same low five bits, as well as the memory there (a bus conflict: the
//! register's bits win over the memory's); otherwise DMA reads of
//! `$4000`–`$401F` find nothing there.
//!
//! The core has its own internal data bus, which every cycle of its own
//! drives, but DMA's cycles do not. A `$4015` read drives only the 2A03's
//! internal bus, not the external data lines; its undriven bit 5 is the
//! core's bus, or during DMA the byte DMA is reading.
//!
//! A controller is clocked once per run of consecutive reads of its port, as
//! on the NES-001 (the 2A03 holds the port's output enable across them). The
//! repeated reads that DMA makes while it holds the CPU halted therefore cost
//! one button only if a DMA read breaks the run, which is how sample DMA
//! corrupts controller reads.
//!
//! The PPU has its own address bus. The board wires its pattern-table half to
//! the cartridge and its nametable half to 2 KiB of nametable RAM, with the
//! cartridge deciding how the four logical nametables share it (mirroring).
//! The cartridge also sees every address on that bus, which some boards
//! count or watch, and can pull /IRQ low like the APU.
//!
//! The PPU runs three dots per CPU cycle, two before the CPU's access in that
//! cycle and one after, so every [`Bus`] call keeps the two chips in lockstep.
//!
//! References:
//! - <https://www.nesdev.org/wiki/CPU_memory_map>
//! - <https://www.nesdev.org/wiki/PPU_memory_map>
//! - <https://www.nesdev.org/wiki/Open_bus_behavior>
//! - <https://www.nesdev.org/wiki/DMA#Register_conflicts>
//!
//! [`Cpu`]: crate::Cpu

use serde::{Deserialize, Serialize};
use std::fmt;
use std::ops::Sub;

use crate::apu::{self, Apu};
use crate::audio::Resampler;
use crate::bus::{Bus, ReadKind, WriteKind};
use crate::cartridge::Cartridge;
use crate::controller::{Buttons, Controller, Port};
use crate::inspect::{ApuState, MapperState, PadState, Vectors};
use crate::mapper::{CIRAM_LEN, CartridgeInfo, Mapper, MapperError, SaveRamError};
use crate::picture_banks::{PictureBanks, WINDOW};
use crate::ppu::{Ppu, VideoMemory};

const RAM_LEN: usize = 2 * 1024;
const RAM_END: u16 = 0x1FFF;
const PPU_START: u16 = 0x2000;
/// PPUSTATUS, as the low three bits of a PPU register's address.
const PPU_STATUS: u16 = 2;
const PPU_END: u16 = 0x3FFF;
/// The PPU runs three dots per CPU cycle: two before the CPU's access in that
/// cycle and one after it. This split reproduces the hardware's window for a
/// `$2002` read to suppress the vblank NMI (the read on the dot vblank starts,
/// or one dot later, but not two), which blargg's `ppu_vbl_nmi` tests check.
const PPU_DOTS_BEFORE_ACCESS: usize = 2;
const PPU_DOTS_AFTER_ACCESS: usize = 1;
const APU_CHANNELS_START: u16 = 0x4000;
const APU_CHANNELS_END: u16 = 0x4013;
const CONTROLLER_1: u16 = 0x4016;
const CONTROLLER_2: u16 = 0x4017;
const CARTRIDGE_START: u16 = 0x4020;
/// The 2A03's registers are selected by address lines 15–5 of its core
/// (`$4000`–`$401F`) and told apart by lines 4–0 of its bus.
const REGISTER_PAGE_MASK: u16 = 0xFFE0;
const REGISTER_MASK: u16 = 0x001F;

/// The bits of a controller port read that no chip drives, so they keep the
/// open-bus value. The ports drive D0–D4 and the standard controller only D0.
const CONTROLLER_OPEN_BUS: u8 = 0b1110_0000;
/// The bit of a `$4015` read that the APU does not drive.
const APU_STATUS_OPEN_BUS: u8 = 0b0010_0000;

/// Bytes that have crossed the PPU's address bus, by what they were, counted
/// from power-on. Subtract two readings to get the traffic between them.
///
/// Reads come almost all from rendering, which fetches a nametable entry, an
/// attribute and two pattern bytes for every 8 pixels, and two pattern bytes
/// per sprite row; `$2007` reads land here too. Palette RAM is inside the PPU,
/// so it never appears.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
pub struct VideoTraffic {
    /// Reads of the pattern tables (`$0000`–`$1FFF`, on the cartridge).
    pub pattern_reads: u64,
    /// Reads of nametable entries: which tile goes where.
    pub nametable_reads: u64,
    /// Reads of attribute tables: which palette each 16×16 area uses.
    pub attribute_reads: u64,
    /// Writes through `$2007`, to the pattern tables or nametables.
    pub writes: u64,
}

impl Sub for VideoTraffic {
    type Output = Self;

    /// The traffic between an earlier reading (`rhs`) and this one.
    fn sub(self, rhs: Self) -> Self {
        Self {
            pattern_reads: self.pattern_reads - rhs.pattern_reads,
            nametable_reads: self.nametable_reads - rhs.nametable_reads,
            attribute_reads: self.attribute_reads - rhs.attribute_reads,
            writes: self.writes - rhs.writes,
        }
    }
}

/// The mainboard: work RAM, the PPU and its nametable RAM, the APU, the
/// cartridge slot and the controller ports.
#[derive(Clone, Serialize, Deserialize)]
pub struct Board {
    #[serde(with = "crate::state::byte_array")]
    ram: [u8; RAM_LEN],
    ppu: Ppu,
    #[serde(with = "crate::state::byte_array")]
    nametables: [u8; CIRAM_LEN],
    video_traffic: VideoTraffic,
    apu: Apu,
    /// Where the sound goes: the host's, not the console's, so states leave it out.
    #[serde(skip)]
    audio: Option<Resampler>,
    cartridge: Mapper,
    controllers: [Controller; 2],
    /// The last value driven onto the data lines, by a read or a write.
    open_bus: u8,
    /// The last value on the CPU core's internal data bus: the last byte
    /// it read or wrote itself, not counting DMA's cycles.
    core_bus: u8,
    /// The 2A03 register the previous cycle read, if it read one.
    last_register: Option<u16>,
    /// Where the CPU core's own address lines are while DMA holds it
    /// halted; `None` while it runs.
    halted_at: Option<u16>,
    /// Bit 0 of the last `$4016` write: the strobe the controllers get at
    /// the end of the next get cycle.
    strobe_latch: bool,
    /// The character banks this frame's lines were drawn with, for
    /// observers.
    #[serde(skip)]
    picture_banks: PictureBanks,
}

impl Board {
    /// Builds a board with `cartridge` plugged in, nothing pressed on either
    /// controller and work RAM cleared.
    ///
    /// # Errors
    ///
    /// Returns a [`MapperError`] if the cartridge needs a board this
    /// emulator does not have, or its memory does not fit the board.
    pub fn new(cartridge: Cartridge) -> Result<Self, MapperError> {
        Ok(Self {
            ram: [0; RAM_LEN],
            ppu: Ppu::new(),
            nametables: [0; CIRAM_LEN],
            video_traffic: VideoTraffic::default(),
            apu: Apu::new(),
            audio: None,
            cartridge: Mapper::new(cartridge)?,
            controllers: Default::default(),
            open_bus: 0,
            core_bus: 0,
            last_register: None,
            halted_at: None,
            strobe_latch: false,
            picture_banks: PictureBanks::default(),
        })
    }

    /// Sends the APU's output to `audio`, or stops making sound with `None`.
    pub fn set_audio(&mut self, audio: Option<Resampler>) {
        self.audio = audio;
    }

    /// Where the APU's output is going, if anywhere.
    #[must_use]
    pub fn audio(&self) -> Option<&Resampler> {
        self.audio.as_ref()
    }

    /// Where the APU's output is going, mutably: for example to take samples.
    pub fn audio_mut(&mut self) -> Option<&mut Resampler> {
        self.audio.as_mut()
    }

    /// Sets which buttons are held down on the controller in `port`.
    pub fn set_buttons(&mut self, port: Port, buttons: Buttons) {
        self.controller(port).set_buttons(buttons);
    }

    /// The buttons held down on the controller in `port`. A loaded state
    /// brings back the buttons held when it was saved.
    #[must_use]
    pub fn buttons(&self, port: Port) -> Buttons {
        let [one, two] = &self.controllers;
        match port {
            Port::One => one.buttons(),
            Port::Two => two.buttons(),
        }
    }

    /// The 2 KiB of work RAM.
    #[must_use]
    pub fn ram(&self) -> &[u8] {
        &self.ram
    }

    /// The PPU, for its finished frames.
    #[must_use]
    pub fn ppu(&self) -> &Ppu {
        &self.ppu
    }

    /// Asks the PPU to record what decides the colour of the pixel at
    /// `(x, y)` each time it draws it, or to stop with `None`; see
    /// [`Ppu::pixel_origin`].
    pub fn probe_pixel(&mut self, pixel: Option<(u8, u8)>) {
        self.ppu.probe_pixel(pixel);
    }

    /// The bytes that have crossed the PPU's address bus since power-on.
    #[must_use]
    pub fn video_traffic(&self) -> VideoTraffic {
        self.video_traffic
    }

    /// Reads memory the way a debugger does, with no side effects: work RAM
    /// and the cartridge only. Returns `None` for registers and open bus.
    #[must_use]
    pub fn peek(&self, addr: u16) -> Option<u8> {
        match addr {
            0..=RAM_END => Some(self.ram[usize::from(addr) % RAM_LEN]),
            CARTRIDGE_START.. => self.cartridge.cpu_read(addr),
            _ => None,
        }
    }

    /// Reads the PPU's address space the way a debugger does, with no side
    /// effects: pattern tables and nametables, `$0000`–`$3EFF`. Returns `None`
    /// for palette RAM, which lives inside the PPU.
    #[must_use]
    pub fn peek_video(&self, addr: u16) -> Option<u8> {
        match addr & 0x3FFF {
            addr @ 0..=0x1FFF => Some(self.cartridge.chr_read(addr)),
            addr @ 0x2000..=0x3EFF => Some(self.cartridge.nametable_read(&self.nametables, addr)),
            _ => None,
        }
    }

    /// The sound channels and frame counter, for tools that show them.
    pub(crate) fn apu_state(&self) -> ApuState {
        self.apu.inspect()
    }

    /// The cartridge's banking registers, for tools that show them.
    pub(crate) fn mapper_state(&self) -> MapperState {
        self.cartridge.inspect()
    }

    /// The shift registers of both controllers, for tools that show them.
    pub(crate) fn pad_states(&self) -> [PadState; 2] {
        self.controllers.each_ref().map(Controller::inspect)
    }

    /// The pattern tables, `$0000`–`$1FFF`, as the cartridge maps them now.
    pub(crate) fn pattern_tables(&self) -> Box<[u8]> {
        (0..0x2000)
            .map(|addr| self.cartridge.chr_read(addr))
            .collect()
    }

    /// The pattern tables as the banks most of this frame's lines were drawn
    /// with map them, or as mapped now before any line has been; see
    /// [`ChipState::picture_patterns`](crate::inspect::ChipState::picture_patterns).
    pub(crate) fn picture_patterns(&self) -> Box<[u8]> {
        let Some(map) = self.picture_banks.most_drawn() else {
            return self.pattern_tables();
        };
        map.iter()
            .flat_map(|&start| (start..start + WINDOW).map(|offset| self.cartridge.chr_at(offset)))
            .collect()
    }

    /// Each OAM entry's pattern as the PPU drew it this frame; see
    /// [`ChipState::sprite_patterns`](crate::inspect::ChipState::sprite_patterns).
    pub(crate) fn sprite_patterns(&self) -> Box<[u8]> {
        self.ppu
            .sprite_patterns(|addr| self.cartridge.chr_read(addr))
    }

    /// The four nametables, `$2000`–`$2FFF`, as the cartridge mirrors them now.
    pub(crate) fn nametable_view(&self) -> Box<[u8]> {
        (0x2000..0x3000)
            .map(|addr| self.cartridge.nametable_read(&self.nametables, addr))
            .collect()
    }

    /// The interrupt vectors, as the cartridge maps them now.
    pub(crate) fn vectors(&self) -> Vectors {
        let word = |addr: u16| {
            u16::from_le_bytes([
                self.cartridge.prg_read(addr),
                self.cartridge.prg_read(addr + 1),
            ])
        };
        Vectors {
            nmi: word(0xFFFA),
            reset: word(0xFFFC),
            irq: word(0xFFFE),
        }
    }

    /// What the cartridge plugged in is: its board and its memory.
    #[must_use]
    pub fn cartridge(&self) -> CartridgeInfo {
        self.cartridge.info()
    }

    /// The reset button, as the board passes it on: the PPU and the APU reset,
    /// while RAM, the cartridge and the controllers keep their state. The
    /// CPU's part is its reset sequence, which [`Nes::reset`] runs after this.
    ///
    /// [`Nes::reset`]: crate::Nes::reset
    pub fn reset(&mut self) {
        self.ppu.reset();
        self.apu.reset();
    }

    /// Takes the state of `saved`, a board read from a save state, keeping
    /// this board's cartridge ROM and sound output, which states leave out.
    pub(crate) fn restore(&mut self, mut saved: Board) {
        saved.audio = self.audio.take();
        saved.cartridge.take_roms(&mut self.cartridge);
        *self = saved;
    }

    /// A fingerprint of the cartridge's ROM, which names the game in save
    /// states.
    pub(crate) fn cartridge_fingerprint(&self) -> u64 {
        self.cartridge.fingerprint()
    }

    /// The cartridge's battery-backed RAM, where games save: `None` if it
    /// has no battery.
    #[must_use]
    pub fn save_ram(&self) -> Option<&[u8]> {
        self.cartridge.save_ram()
    }

    /// Puts RAM saved from an earlier run back in the cartridge, as its
    /// battery would have kept it. Do it before the game reads its save,
    /// that is, before running it.
    ///
    /// # Errors
    ///
    /// Returns a [`SaveRamError`] if the cartridge has no battery, or `data`
    /// is not the size of its RAM.
    pub fn load_save_ram(&mut self, data: &[u8]) -> Result<(), SaveRamError> {
        self.cartridge.load_save_ram(data)
    }

    /// Writes to the cartridge's RAM since power-on. A saver compares two
    /// readings to tell whether there is anything new to keep.
    #[must_use]
    pub fn save_ram_writes(&self) -> u64 {
        self.cartridge.save_ram_writes()
    }

    /// Where a CPU read of `addr` lands in the cartridge's program ROM, as
    /// its board is switched now; `None` below `$8000`. Banked programs put
    /// different code at the same address, so this, not the address, says
    /// which code ran.
    #[must_use]
    pub fn prg_rom_offset(&self, addr: u16) -> Option<usize> {
        self.cartridge.prg_rom_offset(addr)
    }

    /// Where a PPU access to `addr` (`$0000`–`$1FFF`) lands in the
    /// cartridge's character ROM or RAM, as its board is switched now.
    #[must_use]
    pub fn chr_offset(&self, addr: u16) -> usize {
        self.cartridge.chr_offset(addr & 0x1FFF)
    }

    /// Which byte of nametable memory a nametable address (`$2000`–`$3EFF`)
    /// reaches, as the cartridge mirrors them now: below 2 KiB the console's
    /// own RAM, above it a four-screen cartridge's.
    #[must_use]
    pub fn nametable_offset(&self, addr: u16) -> usize {
        self.cartridge.nametable_index(addr)
    }

    /// Runs the PPU `dots` dots against the memory on its bus, noting the
    /// character banks each line is drawn with.
    fn tick_ppu(&mut self, dots: usize) {
        let mut memory = VideoBus {
            cartridge: &mut self.cartridge,
            nametables: &mut self.nametables,
            traffic: &mut self.video_traffic,
        };
        for _ in 0..dots {
            self.ppu.tick(&mut memory);
            let cartridge = &*memory.cartridge;
            self.picture_banks.after_dot(self.ppu.beam(), || {
                std::array::from_fn(|window| cartridge.chr_offset(window_address(window)))
            });
        }
    }

    /// Runs the rest of the cycle after the access: the cartridge's view of
    /// the cycle ending, the APU's tick and the PPU's last dot, unless the
    /// access ran it (`ppu_dots_left` is then 0).
    fn end_cycle_with(&mut self, ppu_dots_left: usize) {
        if !self.apu.is_put_cycle() {
            for controller in &mut self.controllers {
                controller.set_strobe(self.strobe_latch);
            }
        }
        self.cartridge.cpu_cycle();
        self.apu.tick();
        if let Some(audio) = &mut self.audio {
            audio.push(self.apu.output());
        }
        self.tick_ppu(ppu_dots_left);
    }

    fn end_cycle(&mut self) {
        self.end_cycle_with(PPU_DOTS_AFTER_ACCESS);
    }

    /// Reads a PPU register. A `$2002` read latches the vblank flag as the
    /// read begins but the sprite flags as it ends, about two dots later
    /// (AccuracyCoin's `$2002` flag timing): the cycle's last dot runs in
    /// between. Returns the byte and the dots of the cycle still to run.
    fn read_ppu(&mut self, addr: u16) -> (u8, usize) {
        let data = self.ppu.read_register(addr);
        if addr & 7 != PPU_STATUS {
            return (data, PPU_DOTS_AFTER_ACCESS);
        }
        self.tick_ppu(PPU_DOTS_AFTER_ACCESS);
        (self.ppu.finish_status_read(data), 0)
    }

    fn controller(&mut self, port: Port) -> &mut Controller {
        let [one, two] = &mut self.controllers;
        match port {
            Port::One => one,
            Port::Two => two,
        }
    }

    /// Reads controller port `port`, through register `register`, with
    /// `external` on the data lines the port does not drive. The controller
    /// shifts to its next button once per run of consecutive reads of the
    /// port, so a repeated read sees the same button again: the bits the
    /// port drove last cycle.
    fn read_controller(&mut self, port: Port, register: u16, external: u8) -> u8 {
        let driven = if self.last_register == Some(register) {
            self.open_bus & !CONTROLLER_OPEN_BUS
        } else {
            self.controller(port).read()
        };
        (external & CONTROLLER_OPEN_BUS) | driven
    }
}

impl Bus for Board {
    fn read(&mut self, addr: u16, _kind: ReadKind) -> u8 {
        self.tick_ppu(PPU_DOTS_BEFORE_ACCESS);
        let mut ppu_dots_left = PPU_DOTS_AFTER_ACCESS;
        let external = match addr {
            0..=RAM_END => self.ram[usize::from(addr) % RAM_LEN],
            PPU_START..=PPU_END => {
                let (data, dots_left) = self.read_ppu(addr);
                ppu_dots_left = dots_left;
                data
            }
            CARTRIDGE_START.. => self.cartridge.cpu_read(addr).unwrap_or(self.open_bus),
            _ => self.open_bus,
        };
        let core = self.halted_at.unwrap_or(addr);
        let register = (core & REGISTER_PAGE_MASK == APU_CHANNELS_START)
            .then_some(APU_CHANNELS_START | (addr & REGISTER_MASK));
        let data = match register {
            Some(apu::STATUS) => {
                // Bit 5 is the 2A03's internal bus: the core's, or during
                // DMA the byte DMA is reading.
                let internal = if self.halted_at.is_some() {
                    external
                } else {
                    self.core_bus
                };
                self.apu.read_status() | (internal & APU_STATUS_OPEN_BUS)
            }
            Some(CONTROLLER_1) => self.read_controller(Port::One, CONTROLLER_1, external),
            Some(CONTROLLER_2) => self.read_controller(Port::Two, CONTROLLER_2, external),
            _ => external,
        };
        self.open_bus = if register == Some(apu::STATUS) {
            external
        } else {
            data
        };
        if self.halted_at.is_none() {
            self.core_bus = data;
        }
        self.last_register = register;
        self.end_cycle_with(ppu_dots_left);
        data
    }

    fn write(&mut self, addr: u16, data: u8, _kind: WriteKind) {
        self.tick_ppu(PPU_DOTS_BEFORE_ACCESS);
        match addr {
            0..=RAM_END => self.ram[usize::from(addr) % RAM_LEN] = data,
            PPU_START..=PPU_END => self.ppu.write_register(addr, data),
            APU_CHANNELS_START..=APU_CHANNELS_END | apu::STATUS | apu::FRAME_COUNTER => {
                self.apu.write_register(addr, data);
            }
            CONTROLLER_1 => self.strobe_latch = data & 1 != 0,
            CARTRIDGE_START.. => self.cartridge.cpu_write(addr, data),
            _ => {}
        }
        self.open_bus = data;
        if self.halted_at.is_none() {
            self.core_bus = data;
        }
        self.last_register = None;
        self.end_cycle();
    }

    fn cpu_halted(&mut self, at: Option<u16>) {
        self.halted_at = at;
    }

    fn nmi_asserted(&self) -> bool {
        self.ppu.nmi()
    }

    fn irq_asserted(&self) -> bool {
        self.apu.irq() || self.cartridge.irq()
    }

    fn dmc_dma_request(&self) -> Option<u16> {
        self.apu.dmc_dma_request()
    }

    fn dmc_dma_complete(&mut self, data: u8) {
        self.apu.dmc_dma_complete(data);
    }
}

impl AsRef<Self> for Board {
    fn as_ref(&self) -> &Self {
        self
    }
}

impl AsMut<Self> for Board {
    fn as_mut(&mut self) -> &mut Self {
        self
    }
}

/// The PPU's address bus as the board wires it.
struct VideoBus<'a> {
    cartridge: &'a mut Mapper,
    nametables: &'a mut [u8; CIRAM_LEN],
    traffic: &'a mut VideoTraffic,
}

/// The first address of pattern-table window `window`.
fn window_address(window: usize) -> u16 {
    u16::try_from(window * WINDOW).unwrap_or_default()
}

/// Where each nametable's attribute table starts, as an offset within it.
const ATTRIBUTE_TABLE: u16 = 0x3C0;

impl VideoMemory for VideoBus<'_> {
    fn read(&mut self, addr: u16) -> u8 {
        let count = match addr {
            0..=0x1FFF => &mut self.traffic.pattern_reads,
            _ if addr & 0x03FF >= ATTRIBUTE_TABLE => &mut self.traffic.attribute_reads,
            _ => &mut self.traffic.nametable_reads,
        };
        *count += 1;
        let data = match addr {
            0..=0x1FFF => self.cartridge.chr_read(addr),
            _ => self.cartridge.nametable_read(self.nametables, addr),
        };
        self.cartridge.ppu_bus(addr);
        data
    }

    fn write(&mut self, addr: u16, data: u8) {
        self.traffic.writes += 1;
        match addr {
            0..=0x1FFF => self.cartridge.chr_write(addr, data),
            _ => self.cartridge.nametable_write(self.nametables, addr, data),
        }
        self.cartridge.ppu_bus(addr);
    }

    fn set_address(&mut self, addr: u16) {
        self.cartridge.ppu_bus(addr);
    }

    fn peek(&self, addr: u16) -> u8 {
        match addr {
            0..=0x1FFF => self.cartridge.chr_read(addr),
            _ => self.cartridge.nametable_read(self.nametables, addr),
        }
    }
}

impl fmt::Debug for Board {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Board")
            .field("ppu", &self.ppu)
            .field("apu", &self.apu)
            .field("cartridge", &self.cartridge)
            .field("controllers", &self.controllers)
            .field("open_bus", &self.open_bus)
            .finish_non_exhaustive()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bus::DmaUnit;
    use crate::cpu::Cpu;

    /// A board with `program` at `$8000`, its reset vector pointing there.
    fn board(program: &[u8]) -> Board {
        let mut prg = vec![0xEA; 16 * 1024];
        prg[..program.len()].copy_from_slice(program);
        prg[0x3FFC..0x3FFE].copy_from_slice(&[0x00, 0x80]);
        let mut image = vec![b'N', b'E', b'S', 0x1A, 1, 0];
        image.resize(16, 0);
        image.extend(prg);
        Board::new(Cartridge::from_ines(&image).unwrap()).unwrap()
    }

    fn run(board: &mut Board, instructions: usize) -> Cpu {
        let mut cpu = Cpu::new();
        cpu.reset(board);
        for _ in 0..instructions {
            cpu.step(board).unwrap();
        }
        cpu
    }

    #[test]
    fn ram_repeats_every_2_kib() {
        let mut board = board(&[]);
        board.write(0x1801, 0x5A, WriteKind::Data);
        for addr in [0x0001, 0x0801, 0x1001, 0x1801] {
            assert_eq!(board.read(addr, ReadKind::Data), 0x5A, "${addr:04X}");
        }
        assert_eq!(board.ram()[1], 0x5A);
    }

    #[test]
    fn cartridge_answers_from_8000() {
        let mut board = board(&[0xA9, 0x42]);
        assert_eq!(board.read(0x8001, ReadKind::Data), 0x42);
        assert_eq!(board.read(0xC001, ReadKind::Data), 0x42, "NROM-128 repeats");
    }

    #[test]
    fn unmapped_reads_return_the_last_value_on_the_bus() {
        let mut board = board(&[0xA9, 0x42]);
        board.read(0x8001, ReadKind::Data);
        assert_eq!(board.read(0x5000, ReadKind::Data), 0x42);
        board.write(0x0000, 0x17, WriteKind::Data);
        assert_eq!(board.read(0x4018, ReadKind::Data), 0x17);
    }

    #[test]
    fn program_reads_controller_one() {
        // LDA #1; STA $4016; LDA #0; STA $4016; LDA $4016; LDX $4016
        let mut board = board(&[
            0xA9, 0x01, 0x8D, 0x16, 0x40, 0xA9, 0x00, 0x8D, 0x16, 0x40, 0xAD, 0x16, 0x40, 0xAE,
            0x16, 0x40,
        ]);
        board.set_buttons(Port::One, Buttons::A);
        let cpu = run(&mut board, 6);
        // The operand's high byte, $40, was the last value on the bus before
        // each read, and it shows through in the undriven top bits.
        assert_eq!(cpu.regs.a, 0x41, "A pressed");
        assert_eq!(cpu.regs.x, 0x40, "B not pressed");
    }

    #[test]
    fn the_strobe_reaches_the_pads_only_as_a_get_cycle_ends() {
        // A strobe held only for a put cycle (cycle 1) is never seen.
        let mut late = board(&[]);
        late.set_buttons(Port::One, Buttons::A);
        late.read(0x0000, ReadKind::Data);
        late.write(0x4016, 1, WriteKind::Data);
        late.write(0x4016, 0, WriteKind::Data);
        late.read(0x0000, ReadKind::Data);
        assert_eq!(
            late.read(0x4016, ReadKind::Data) & 1,
            0,
            "the buttons were never loaded"
        );

        // Held for a get cycle (cycle 0), it is.
        let mut early = board(&[]);
        early.set_buttons(Port::One, Buttons::A);
        early.write(0x4016, 1, WriteKind::Data);
        early.write(0x4016, 0, WriteKind::Data);
        early.read(0x0000, ReadKind::Data);
        assert_eq!(early.read(0x4016, ReadKind::Data) & 1, 1, "A");
        assert_eq!(early.read(0x4017, ReadKind::Data) & 1, 0);
        assert_eq!(early.read(0x4016, ReadKind::Data) & 1, 0, "B");
    }

    #[test]
    fn each_port_holds_its_own_buttons() {
        let mut board = board(&[]);
        board.set_buttons(Port::Two, Buttons::START | Buttons::LEFT);
        assert_eq!(board.buttons(Port::One), Buttons::empty());
        assert_eq!(board.buttons(Port::Two), Buttons::START | Buttons::LEFT);
    }

    #[test]
    fn consecutive_reads_of_a_port_clock_the_controller_once() {
        let mut board = board(&[]);
        board.set_buttons(Port::One, Buttons::B);
        board.write(0x4016, 1, WriteKind::Data);
        board.write(0x4016, 0, WriteKind::Data);
        // The strobe reaches the pads as the next get cycle ends.
        board.read(0x0000, ReadKind::Data);
        let a = board.read(0x4016, ReadKind::Data) & 1;
        let a_again = board.read(0x4016, ReadKind::Halted(DmaUnit::Dmc)) & 1;
        board.read(0xC000, ReadKind::Dma(DmaUnit::Dmc));
        let b = board.read(0x4016, ReadKind::Data) & 1;
        assert_eq!([a, a_again, b], [0, 0, 1], "A, A again, then B");
    }

    #[test]
    fn reading_apu_status_leaves_the_data_lines_alone() {
        let mut board = board(&[]);
        board.write(0x0000, 0xE5, WriteKind::Data);
        assert_eq!(
            board.read(0x4015, ReadKind::Data),
            0x20,
            "only bit 5 floats"
        );
        assert_eq!(board.read(0x5000, ReadKind::Data), 0xE5);
    }

    #[test]
    fn apu_frame_interrupt_reaches_the_irq_line() {
        let mut board = board(&[]);
        board.write(0x4017, 0x00, WriteKind::Data);
        for _ in 0..30_000 {
            board.read(0x0000, ReadKind::Data);
        }
        assert!(board.irq_asserted());
        board.write(0x4017, 0x40, WriteKind::Data);
        board.read(0x0000, ReadKind::Data);
        assert!(!board.irq_asserted());
    }

    #[test]
    fn peek_video_reads_patterns_and_mirrored_nametables() {
        let mut board = board(&[]);
        // The PPU ignores $2006 until it has warmed up, about a frame.
        for _ in 0..30_000 {
            board.read(0x0000, ReadKind::Data);
        }
        board.write(0x2006, 0x20, WriteKind::Data);
        board.write(0x2006, 0x05, WriteKind::Data);
        board.write(0x2007, 0x42, WriteKind::Data);
        // The byte reaches memory a few dots later.
        board.read(0x0000, ReadKind::Data);
        board.read(0x0000, ReadKind::Data);
        assert_eq!(board.peek_video(0x2005), Some(0x42));
        assert_eq!(board.peek_video(0x3005), Some(0x42), "$3000 mirrors $2000");
        assert_eq!(board.peek_video(0x0000), Some(0));
        assert_eq!(board.peek_video(0x3F00), None);
    }

    #[test]
    fn counts_the_ppu_fetches_of_a_rendered_frame() {
        let mut board = board(&[]);
        // The PPU ignores PPUMASK until it has warmed up, about a frame.
        for _ in 0..30_000 {
            board.read(0x8000, ReadKind::Data);
        }
        board.write(0x2001, 0x08, WriteKind::Data);
        // Let the frame under way finish, so the next one renders throughout.
        for _ in 0..29_781 {
            board.read(0x8000, ReadKind::Data);
        }
        let before = board.video_traffic();
        for _ in 0..29_781 {
            board.read(0x8000, ReadKind::Data);
        }
        let frame = board.video_traffic() - before;
        // The 240 visible lines and the pre-render line each fetch 34 tiles
        // (32, then the first 2 of the next line), each a nametable entry, an
        // attribute and 2 pattern bytes, plus 2 unused nametable entries at
        // the end of the line. Each of the 8 sprite slots, empty or not,
        // fetches 2 unused nametable entries and 2 pattern bytes.
        assert_eq!(frame.nametable_reads, 241 * (34 + 2 + 8 * 2), "{frame:?}");
        assert_eq!(frame.attribute_reads, 241 * 34, "{frame:?}");
        assert_eq!(frame.pattern_reads, 241 * (34 * 2 + 16), "{frame:?}");
        assert_eq!(frame.writes, 0);
    }

    #[test]
    fn ports_are_independent() {
        // Strobe both ports, then read port 2.
        let mut board = board(&[
            0xA9, 0x01, 0x8D, 0x16, 0x40, 0xA9, 0x00, 0x8D, 0x16, 0x40, 0xAD, 0x17, 0x40,
        ]);
        board.set_buttons(Port::One, Buttons::A);
        board.set_buttons(Port::Two, Buttons::empty());
        let cpu = run(&mut board, 5);
        assert_eq!(cpu.regs.a, 0x40);
    }
}
