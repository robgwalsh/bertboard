//! The 2C02 picture processing unit.
//!
//! The PPU draws a 256×240 picture one pixel per dot, in step with the TV's
//! beam. A frame is 262 scanlines of 341 dots, and the PPU runs three dots for
//! every CPU cycle:
//!
//! | Scanline | What happens                                                |
//! |----------|-------------------------------------------------------------|
//! | 0–239    | Visible: one pixel per dot on dots 1–256, then sprite fetches for the next line and the first two tiles of it |
//! | 240      | Idle                                                        |
//! | 241–260  | Vertical blank: the flag is set, and /NMI raised if enabled, at dot 1 of 241 |
//! | 261      | Pre-render: flags cleared, the same fetches as a visible line, and the vertical scroll reloaded |
//!
//! Odd frames are one dot shorter while rendering is enabled: the pre-render
//! line skips its last dot.
//!
//! The CPU talks to the PPU through eight registers at `$2000`–`$2007`. The
//! pattern tables and nametables the PPU reads are outside the chip, on the
//! cartridge and the board, and are reached through the `VideoMemory` trait. Palette
//! RAM and OAM are inside it.
//!
//! Register writes take effect a few dots late: `$2001` after
//! `MASK_DELAY` dots (the odd-frame skip sees it at once), a second
//! `$2006` write's address reaches `v` after `ADDRESS_DELAY`, and `$2007`
//! accesses run state machines beside rendering's fetches on the shared
//! address and data pins (`pins`). `$2002` takes the vblank flag as the
//! read starts and the sprite flags as it ends (`finish_status_read`),
//! which the PPU sets a dot after deciding them. While OAM is busy, `$2004`
//! reads the sprite evaluator's buffer and writes only move OAMADDR on.
//! Switching rendering off mid-line seeds OAM corruption with secondary
//! OAM's address, and the first rendered dot after switching it back on
//! copies OAMADDR's row of OAM over the seeded row (NESdev's errata;
//! AccuracyCoin's OAM Corruption). The CPU-facing data lines hold their
//! last value, each bit decaying after `DECAY_FRAMES` frames
//! unless refreshed.
//!
//! For the Pixel Provenance view, the PPU can be asked to record what
//! decided one pixel's colour each time it draws it ([`Ppu::probe_pixel`]).
//!
//! Not modelled yet: colour emphasis (the bits are stored but not drawn).
//!
//! References:
//! - <https://www.nesdev.org/wiki/PPU>
//! - <https://www.nesdev.org/wiki/PPU_rendering>
//! - <https://www.nesdev.org/wiki/PPU_frame_timing>
//! - <https://www.nesdev.org/wiki/PPU_registers>
//! - <https://www.nesdev.org/wiki/Errata>
//! - AccuracyCoin's PPU tests and their notes

mod address;
mod background;
mod drawn;
mod io_bus;
mod pins;
mod provenance;
mod registers;
mod sprites;

use serde::{Deserialize, Serialize};
use std::fmt;

use crate::inspect::PpuState;
use address::VramAddress;
use background::Background;
use drawn::DrawnSprites;
use io_bus::IoBus;
use pins::{AddressSteps, DataReader, DataStep, DataWriter, Pins};
use registers::{Control, Mask, Status};
use sprites::{ATTRIBUTE_BITS, Evaluator, LineSprites, OAM_LEN, SpritePixel, SpriteUnit};

pub use provenance::{PixelOrigin, PixelSource, SpriteOrigin, TileOrigin};

/// Width of the picture in pixels.
pub const WIDTH: usize = 256;
/// Height of the picture in pixels.
pub const HEIGHT: usize = 240;

/// Dots in every scanline (one fewer on the pre-render line of odd frames
/// while rendering).
pub const DOTS_PER_LINE: u16 = 341;
/// Scanlines in a frame, counting the idle, vblank and pre-render lines.
pub const LINES_PER_FRAME: u16 = 262;
/// The first scanline of vertical blank: the vblank flag is set, and /NMI
/// raised if enabled, at its dot 1.
pub const VBLANK_LINE: u16 = 241;
const LAST_VISIBLE_LINE: u16 = 239;
const PRE_RENDER_LINE: u16 = LINES_PER_FRAME - 1;
/// The pre-render dot whose rendering state decides whether an odd frame
/// skips the line's last dot. blargg's `10-even_odd_timing` pins it: one dot
/// earlier skips too soon after enabling the background, one later too late.
const SKIP_DECISION_DOT: u16 = 338;
const PALETTE_START: u16 = 0x3F00;
/// Dots after a second `$2006` write at whose end `v` takes the address:
/// a fetch whose address went out before then reads from the new `v`'s
/// high bits and the old low byte (AccuracyCoin's Hybrid Addresses).
const ADDRESS_DELAY: u8 = 3;
/// Dots from a `$2001` write to the first dot drawn with its mask.
const MASK_DELAY: u8 = 3;

/// The PPU's address bus: pattern tables at `$0000`–`$1FFF` and nametables at
/// `$2000`–`$3EFF`. Palette reads and writes never reach it.
pub(crate) trait VideoMemory {
    /// Reads a byte. Bits 14 and 15 of `addr` are always clear.
    fn read(&mut self, addr: u16) -> u8;
    /// Writes a byte. Bits 14 and 15 of `addr` are always clear.
    fn write(&mut self, addr: u16, data: u8);
    /// Points the address bus at `addr` without reading or writing, as a
    /// `$2006` write or a `$2007` access leaves it. Cartridges that watch
    /// the bus, such as the MMC3, see the change. Bits 14 and 15 are clear.
    fn set_address(&mut self, addr: u16);
    /// Reads a byte as [`read`](Self::read) would, without the read
    /// happening: no cartridge sees it and nothing is counted. For observers.
    fn peek(&self, addr: u16) -> u8;
}

/// One finished picture: a colour index (`$00`–`$3F`) for each pixel, row by
/// row. [`palette::ntsc`](crate::palette::ntsc) turns indices into RGB.
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Frame {
    /// Always `WIDTH * HEIGHT` long.
    pixels: Box<[u8]>,
}

impl Frame {
    fn new() -> Self {
        Self {
            pixels: vec![0; WIDTH * HEIGHT].into_boxed_slice(),
        }
    }

    /// Every pixel's colour index, row by row from the top left.
    #[must_use]
    pub fn pixels(&self) -> &[u8] {
        &self.pixels
    }
}

impl fmt::Debug for Frame {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Frame").finish_non_exhaustive()
    }
}

/// A 2C02 PPU.
#[derive(Clone, Serialize, Deserialize)]
pub struct Ppu {
    control: Control,
    mask: Mask,
    status: Status,
    oam_address: u8,
    #[serde(with = "crate::state::byte_array")]
    oam: [u8; OAM_LEN],
    palette: [u8; 32],

    /// Current VRAM address, which is also the scroll position while rendering.
    v: VramAddress,
    /// Temporary VRAM address: the scroll the CPU last wrote.
    t: VramAddress,
    fine_x: u8,
    /// Shared first/second-write toggle of `$2005` and `$2006`.
    second_write: bool,
    /// A second `$2006` write's address on its way to `v`, and the dots
    /// until it arrives.
    address_pending: Option<(VramAddress, u8)>,
    /// `$2007` reads return the previous read's byte (except from palettes).
    read_buffer: u8,
    /// The shared address and data pins and the octal latch.
    pins: Pins,
    /// The `$2007` read on its way to the buffer.
    data_reader: DataReader,
    /// The `$2007` write on its way to memory.
    data_writer: DataWriter,
    /// The steps of `v` that `$2007` accesses owe.
    address_steps: AddressSteps,
    /// What the `$2007` read state machine does on the dot being run: taken
    /// by rendering's fetch on that dot, or done alone at its end.
    #[serde(skip)]
    data_step: Option<DataStep>,
    /// The CPU-facing data lines, which hold the last value driven on them
    /// until it decays.
    io_bus: IoBus,

    position: Position,
    frames: u64,
    /// The PPU ignores some register writes until its reset signal clears,
    /// at the first pre-render line after power-on or a reset.
    warmed_up: bool,
    /// A `$2002` read just before vblank starts stops the flag being set.
    suppress_vblank: bool,
    /// A `$2001` write on its way: the mask, and the dots until it takes
    /// effect.
    mask_pending: Option<(Mask, u8)>,
    /// Rendering stopped while OAM was busy: the row of OAM to corrupt when
    /// it starts again.
    oam_corruption: Option<u8>,
    /// Sprite flags found on the last dot, which reach `$2002` on this one
    /// (AccuracyCoin's `$2002` flag timing).
    flags_due: Status,

    background: Background,
    /// Secondary OAM, and the evaluation that fills it for the next line.
    evaluator: Evaluator,
    /// The slot being fetched: its bytes from secondary OAM so far.
    sprite_entry: [u8; 4],
    /// A sprite pattern's low bitplane, between its fetch and the high one's.
    sprite_pattern_low: u8,
    /// The eight sprite units.
    sprites: LineSprites,

    frame: Frame,

    /// The pixel to explain, as `(x, y)`, and what decided it when it was
    /// last drawn. An observer's business, so states leave them out.
    #[serde(skip)]
    probe: Option<(u8, u8)>,
    #[serde(skip)]
    probed: Option<PixelOrigin>,
    /// The pattern rows each OAM entry was drawn with this frame, for
    /// observers.
    #[serde(skip)]
    drawn: DrawnSprites,
}

impl Ppu {
    /// A PPU in its power-on state, about to draw the top of a frame.
    #[must_use]
    pub(crate) fn new() -> Self {
        Self {
            control: Control::empty(),
            mask: Mask::empty(),
            status: Status::empty(),
            oam_address: 0,
            oam: [0; OAM_LEN],
            palette: [0; 32],
            v: VramAddress::default(),
            t: VramAddress::default(),
            fine_x: 0,
            second_write: false,
            read_buffer: 0,
            address_pending: None,
            pins: Pins::default(),
            data_reader: DataReader::default(),
            data_writer: DataWriter::default(),
            address_steps: AddressSteps::default(),
            data_step: None,
            io_bus: IoBus::default(),
            position: Position::default(),
            frames: 0,
            warmed_up: false,
            suppress_vblank: false,
            mask_pending: None,
            oam_corruption: None,
            flags_due: Status::empty(),
            background: Background::default(),
            evaluator: Evaluator::default(),
            sprite_entry: [0; 4],
            sprite_pattern_low: 0,
            sprites: LineSprites::default(),
            frame: Frame::new(),
            probe: None,
            probed: None,
            drawn: DrawnSprites::default(),
        }
    }

    /// The reset button. On the NES-001 it reaches the PPU too: the control
    /// and mask registers and the write toggle clear, the read buffer
    /// empties, and register writes are ignored again until the next
    /// pre-render line. The beam, OAM and palettes carry on as they were.
    pub(crate) fn reset(&mut self) {
        self.control = Control::empty();
        self.mask = Mask::empty();
        self.second_write = false;
        self.t = VramAddress::default();
        self.fine_x = 0;
        self.read_buffer = 0;
        self.address_pending = None;
        self.data_reader = DataReader::default();
        self.data_writer = DataWriter::default();
        self.address_steps = AddressSteps::default();
        self.position.odd_frame = false;
        self.warmed_up = false;
    }

    /// The last finished picture.
    #[must_use]
    pub fn frame(&self) -> &Frame {
        &self.frame
    }

    /// How many pictures have been finished since power-on. A picture is
    /// finished when vertical blank starts.
    #[must_use]
    pub fn frame_count(&self) -> u64 {
        self.frames
    }

    /// Asks the PPU to record what decides the colour of the pixel at
    /// `(x, y)` each time it draws it, or to stop with `None`. Forgets what
    /// it recorded for the pixel before.
    pub fn probe_pixel(&mut self, pixel: Option<(u8, u8)>) {
        self.probe = pixel;
        self.probed = None;
    }

    /// What decided the probed pixel's colour when it was last drawn; `None`
    /// until it has been drawn since [`probe_pixel`](Self::probe_pixel).
    #[must_use]
    pub fn pixel_origin(&self) -> Option<&PixelOrigin> {
        self.probed.as_ref()
    }

    /// The VRAM address, `$0000`–`$3FFF`, that a `$2007` access would reach
    /// now.
    #[must_use]
    pub fn vram_address(&self) -> u16 {
        self.v.bus_address()
    }

    /// The registers, scroll and memories, for tools that show them.
    #[must_use]
    pub fn inspect(&self) -> PpuState {
        PpuState {
            control: self.control.bits(),
            mask: self.mask.bits(),
            status: self.status.bits(),
            oam_address: self.oam_address,
            v: self.v.bits(),
            t: self.t.bits(),
            fine_x: self.fine_x,
            second_write: self.second_write,
            read_buffer: self.read_buffer,
            scanline: self.position.scanline,
            dot: self.position.dot,
            odd_frame: self.position.odd_frame,
            oam: Box::new(self.oam),
            palette: self.palette,
            line_sprites: self
                .sprites
                .units
                .iter()
                .filter_map(SpriteUnit::index)
                .collect(),
        }
    }

    /// Each OAM entry's pattern as it was drawn this frame, rows not drawn
    /// as `peek` reads them now, laid out as [`ChipState::sprite_patterns`]
    /// says.
    ///
    /// [`ChipState::sprite_patterns`]: crate::inspect::ChipState::sprite_patterns
    pub(crate) fn sprite_patterns(&self, peek: impl Fn(u16) -> u8) -> Box<[u8]> {
        let table = if self.control.contains(Control::SPRITE_TABLE) {
            0x1000
        } else {
            0
        };
        let tall = self.control.contains(Control::TALL_SPRITES);
        self.drawn.patterns(&self.oam, tall, table, peek)
    }

    /// Where the beam is now, and whether the PPU is rendering.
    #[must_use]
    pub fn beam(&self) -> Beam {
        Beam {
            scanline: self.position.scanline,
            dot: self.position.dot,
            rendering: self.mask.rendering(),
        }
    }

    /// Whether /NMI is asserted: vblank has started and NMIs are enabled.
    pub(crate) fn nmi(&self) -> bool {
        self.status.contains(Status::VBLANK) && self.control.contains(Control::NMI_ENABLE)
    }

    // --- CPU-facing registers ------------------------------------------------

    /// A CPU read of `$2000`–`$3FFF`; the registers repeat every 8 bytes.
    /// Only the bits a register drives refresh the I/O bus; the rest read
    /// back what it holds.
    pub(crate) fn read_register(&mut self, addr: u16) -> u8 {
        let (data, driven) = match addr & 7 {
            2 => (self.read_status(), 0b1110_0000),
            4 => (self.read_oam_data(), 0xFF),
            7 => self.read_data(),
            _ => (0, 0),
        };
        self.io_bus.drive(data, driven, self.frames);
        self.io_bus.value()
    }

    /// A CPU write to `$2000`–`$3FFF`.
    pub(crate) fn write_register(&mut self, addr: u16, data: u8) {
        self.io_bus.drive(data, 0xFF, self.frames);
        match addr & 7 {
            0 if self.warmed_up => {
                self.control = Control::from_bits_retain(data);
                self.t.set_nametable(data);
            }
            1 if self.warmed_up => {
                self.mask_pending = Some((Mask::from_bits_retain(data), MASK_DELAY));
            }
            3 => self.oam_address = data,
            4 => self.write_oam_data(data),
            5 if self.warmed_up => self.write_scroll(data),
            6 if self.warmed_up => self.write_address(data),
            7 => self.write_data(data),
            _ => {}
        }
    }

    /// Ends a `$2002` read that returned `started` a dot ago: the sprite
    /// flags are taken now, as the read ends, while the vblank flag was
    /// taken as it began.
    pub(crate) fn finish_status_read(&mut self, started: u8) -> u8 {
        let late = Status::SPRITE_ZERO_HIT | Status::SPRITE_OVERFLOW;
        let data = (started & !late.bits()) | (self.status & late).bits();
        self.io_bus.drive(data, late.bits(), self.frames);
        data
    }

    /// The three status bits; the I/O bus supplies the low five.
    fn read_status(&mut self) -> u8 {
        let value = self.status.bits();
        self.status.remove(Status::VBLANK);
        self.second_write = false;
        if self.position.scanline == VBLANK_LINE && self.position.dot == 0 {
            self.suppress_vblank = true;
        }
        value
    }

    /// Whether the PPU is rendering a line that evaluates or fetches
    /// sprites: OAM is busy, and `v` is the scroll position.
    fn oam_busy(&self) -> bool {
        self.mask.rendering()
            && (self.position.scanline <= LAST_VISIBLE_LINE
                || self.position.scanline == PRE_RENDER_LINE)
    }

    /// A `$2004` read: OAM at OAMADDR, or while OAM is busy, the last byte
    /// the PPU read from either OAM.
    fn read_oam_data(&self) -> u8 {
        if self.oam_busy() {
            self.evaluator.buffer
        } else {
            self.oam[usize::from(self.oam_address)]
        }
    }

    /// A `$2004` write. While OAM is busy it writes nothing, but moves
    /// OAMADDR on to the next entry.
    fn write_oam_data(&mut self, data: u8) {
        if self.oam_busy() {
            self.oam_address = self.oam_address.wrapping_add(4) & !3;
            return;
        }
        let data = if self.oam_address % 4 == 2 {
            data & ATTRIBUTE_BITS
        } else {
            data
        };
        self.oam[usize::from(self.oam_address)] = data;
        self.oam_address = self.oam_address.wrapping_add(1);
    }

    fn write_scroll(&mut self, data: u8) {
        if self.second_write {
            self.t.set_scroll_y(data);
        } else {
            self.t.set_coarse_x(data);
            self.fine_x = data & 0b111;
        }
        self.second_write = !self.second_write;
    }

    fn write_address(&mut self, data: u8) {
        if self.second_write {
            self.t.set_low_byte(data);
            self.address_pending = Some((self.t, ADDRESS_DELAY));
        } else {
            self.t.set_high_byte(data);
        }
        self.second_write = !self.second_write;
    }

    /// A `$2007` read: the byte and the bits of it the PPU drives. A palette
    /// entry is six bits; the I/O bus supplies the top two. The buffer fills
    /// a few dots later ([`pins`]), from the nametable "underneath" a
    /// palette entry.
    fn read_data(&mut self) -> (u8, u8) {
        let addr = self.v.bus_address();
        let read = if addr >= PALETTE_START {
            (self.read_palette(addr), 0b0011_1111)
        } else {
            (self.read_buffer, 0xFF)
        };
        self.data_reader.start();
        self.address_steps.owe();
        read
    }

    /// A `$2007` write: the byte reaches memory, or palette RAM, a few
    /// dots later ([`pins`]).
    fn write_data(&mut self, data: u8) {
        self.data_writer.start(data);
        self.address_steps.owe();
    }

    /// Writes a `$2007` write's byte where its machine latched `v`.
    fn finish_write(&mut self, addr: u16, data: u8, memory: &mut impl VideoMemory) {
        if addr >= PALETTE_START {
            self.palette[palette_index(addr)] = data & 0x3F;
        } else {
            memory.set_address(addr);
            memory.write(addr, data);
        }
    }

    /// Moves `v` on after a `$2007` access. While the PPU renders, `v` is
    /// its scroll position, and the access steps it as rendering does at the
    /// end of a tile and of a line: coarse X and Y both move on, whatever the
    /// increment set in `$2000`.
    fn advance_address(&mut self) {
        if self.oam_busy() {
            self.v.increment_x();
            self.v.increment_y();
        } else {
            let amount = if self.control.contains(Control::INCREMENT_32) {
                32
            } else {
                1
            };
            self.v.advance(amount);
        }
    }

    /// Rendering's ALE on this dot. Rendering's address wins over the
    /// `$2007` machine's; a `$2007` read on this dot reads through the latch
    /// as it takes the pins.
    fn bus_latch(&mut self, address: u16, memory: &mut impl VideoMemory) {
        if let Some(DataStep::Read(_)) = self.data_step.take() {
            memory.set_address(address);
            self.read_buffer = self.pins.read_latching(address, memory);
        } else {
            self.pins.latch(address, memory);
        }
    }

    /// Rendering's read on this dot, shared with a `$2007` read on the same
    /// dot; the `$2007` machine's ALE on it makes the latch take the pins.
    fn bus_read(&mut self, address: u16, memory: &mut impl VideoMemory) -> u8 {
        match self.data_step.take() {
            Some(DataStep::Latch(_)) => self.pins.read_latching(address, memory),
            Some(DataStep::Read(_)) => {
                let data = self.pins.read(address, memory);
                self.read_buffer = data;
                data
            }
            None => self.pins.read(address, memory),
        }
    }

    /// The `$2007` machine's step on a dot where rendering did not use the
    /// pins. After its read, the address bus goes back to `v`.
    fn finish_data_step(&mut self, memory: &mut impl VideoMemory) {
        match self.data_step.take() {
            Some(DataStep::Latch(address)) => self.pins.latch(address, memory),
            Some(DataStep::Read(address)) => {
                self.read_buffer = self.pins.read(address, memory);
                memory.set_address(self.v.bus_address());
            }
            None => {}
        }
        if let Some((address, data)) = self.data_writer.step(self.v.bus_address()) {
            self.finish_write(address, data, memory);
        }
        for _ in 0..self.address_steps.due() {
            self.advance_address();
            memory.set_address(self.v.bus_address());
        }
        if let Some((address, dots)) = self.address_pending {
            if dots <= 1 {
                self.v = address;
                self.address_pending = None;
                memory.set_address(self.v.bus_address());
            } else {
                self.address_pending = Some((address, dots - 1));
            }
        }
    }

    fn read_palette(&self, addr: u16) -> u8 {
        let colour = self.palette[palette_index(addr)];
        if self.mask.contains(Mask::GRAYSCALE) {
            colour & 0x30
        } else {
            colour
        }
    }

    // --- Timing --------------------------------------------------------------

    /// A `$2001` write arriving, before the dot about to be drawn. Stopping
    /// rendering while OAM is busy seeds OAM corruption with secondary OAM's
    /// address, rounded up to a whole entry during evaluation.
    fn set_mask(&mut self, mask: Mask) {
        let dot = self.position.dot;
        if self.oam_busy() && !mask.rendering() && (1..=320).contains(&dot) {
            let address = self.evaluator.address();
            let seed = if (65..=256).contains(&dot) {
                address.next_multiple_of(4) % 32
            } else {
                address
            };
            self.oam_corruption = Some(seed);
        }
        self.mask = mask;
    }

    /// The first dot rendered on a busy line after rendering came back on
    /// corrupts OAM: the PPU switches from OAMADDR's row to secondary OAM's
    /// mid-access, so the row of 8 bytes the seed names becomes a copy of
    /// OAMADDR's row, and secondary OAM's byte at the seed a copy of its
    /// first.
    fn corrupt_oam(&mut self) {
        if let Some(seed) = self.oam_corruption.take() {
            let from = usize::from(self.oam_address & !7);
            let to = usize::from(seed) * 8;
            if from != to {
                self.oam.copy_within(from..from + 8, to);
                self.evaluator.corrupt(seed);
            }
        }
    }

    /// Runs one dot.
    pub(crate) fn tick(&mut self, memory: &mut impl VideoMemory) {
        // The odd-frame skip follows the register as written, the
        // rendering pipeline the mask as it arrives.
        self.status.insert(self.flags_due);
        self.flags_due = Status::empty();
        // The buffer fills from the nametable "underneath" a palette entry.
        let address = self.v.bus_address();
        self.data_step = self.data_reader.step(if address >= PALETTE_START {
            address & 0x2FFF
        } else {
            address
        });
        let written = self.mask_pending.map_or(self.mask, |(mask, _)| mask);
        self.position.advance(written.rendering());
        if let Some((mask, dots)) = self.mask_pending {
            if dots <= 1 {
                self.set_mask(mask);
                self.mask_pending = None;
            } else {
                self.mask_pending = Some((mask, dots - 1));
            }
        }
        match self.position.scanline {
            0..=LAST_VISIBLE_LINE => self.render_dot(memory),
            VBLANK_LINE if self.position.dot == 1 => {
                if !self.suppress_vblank {
                    self.status.insert(Status::VBLANK);
                }
                self.suppress_vblank = false;
                self.frames += 1;
                self.io_bus.decay(self.frames);
            }
            PRE_RENDER_LINE => {
                if self.position.dot == 1 {
                    self.status
                        .remove(Status::VBLANK | Status::SPRITE_ZERO_HIT | Status::SPRITE_OVERFLOW);
                    self.warmed_up = true;
                    self.drawn.clear();
                }
                self.render_dot(memory);
            }
            _ => {}
        }
        self.finish_data_step(memory);
    }

    // --- Rendering -----------------------------------------------------------

    /// The work of one dot on a visible or pre-render line.
    fn render_dot(&mut self, memory: &mut impl VideoMemory) {
        let dot = self.position.dot;
        let visible = self.position.scanline <= LAST_VISIBLE_LINE;
        if visible && (1..=256).contains(&dot) {
            self.sprites.count();
            self.output_pixel(memory);
            if self.mask.rendering() {
                self.sprites.shift();
            }
        }
        if !self.mask.rendering() {
            return;
        }
        self.corrupt_oam();
        match dot {
            1..=256 | 321..=336 => {
                self.background.shift();
                self.fetch_background(memory, (dot - 1) % 8);
                if dot == 256 {
                    self.v.increment_y();
                }
            }
            // Two unused nametable fetches end the line.
            337 | 339 => self.bus_latch(self.v.tile_address(), memory),
            338 | 340 => {
                self.bus_read(self.v.tile_address(), memory);
            }
            _ => {}
        }
        self.sprite_dot(memory, dot, visible);
        // After the sprite fetch's first address, which is still the old
        // `v`'s nametable byte.
        if dot == 257 {
            self.v.copy_horizontal(self.t);
        }
        if self.position.scanline == PRE_RENDER_LINE && (280..=304).contains(&dot) {
            self.v.copy_vertical(self.t);
        }
    }

    /// Step `step` (0-7) of fetching one background tile. Each fetch takes
    /// two dots: the address goes out on the first, which cartridges that
    /// watch the bus see then, and the data arrives on the second.
    fn fetch_background(&mut self, memory: &mut impl VideoMemory, step: u16) {
        let pattern_address = |ppu: &Self| {
            let table = if ppu.control.contains(Control::BACKGROUND_TABLE) {
                0x1000
            } else {
                0
            };
            table | (u16::from(ppu.background.fetch.tile) << 4) | ppu.v.fine_y()
        };
        match step {
            0 => self.bus_latch(self.v.tile_address(), memory),
            1 => {
                let address = self.v.tile_address();
                let tile = self.bus_read(address, memory);
                let fetch = &mut self.background.fetch;
                fetch.nametable_address = address;
                fetch.tile = tile;
            }
            2 => self.bus_latch(self.v.attribute_address(), memory),
            3 => {
                let address = self.v.attribute_address();
                let attribute = self.bus_read(address, memory);
                let fetch = &mut self.background.fetch;
                fetch.attribute_address = address;
                fetch.attribute = attribute;
                fetch.palette = (attribute >> self.v.attribute_shift()) & 0b11;
            }
            4 => self.bus_latch(pattern_address(self), memory),
            5 => {
                let address = pattern_address(self);
                self.background.fetch.pattern_address = address;
                self.background.pattern_low = self.bus_read(address, memory);
            }
            6 => self.bus_latch(pattern_address(self) + 8, memory),
            7 => {
                self.background.pattern_high = self.bus_read(pattern_address(self) + 8, memory);
                self.background.reload();
                self.v.increment_x();
            }
            _ => {}
        }
    }

    /// The sprite work of one dot while rendering: clearing and evaluating
    /// secondary OAM on visible lines, fetching it on every rendered line.
    fn sprite_dot(&mut self, memory: &mut impl VideoMemory, dot: u16, visible: bool) {
        match dot {
            1..=64 if visible => self.evaluator.clear(dot),
            65..=256 if visible => {
                if dot == 65 {
                    self.evaluator.begin();
                }
                let height = if self.control.contains(Control::TALL_SPRITES) {
                    16
                } else {
                    8
                };
                let found = self.evaluator.evaluate(
                    &self.oam,
                    &mut self.oam_address,
                    self.position.scanline,
                    height,
                    dot,
                );
                if found {
                    self.flags_due.insert(Status::SPRITE_OVERFLOW);
                }
            }
            257..=320 => {
                if dot == 257 {
                    self.evaluator.begin_fetch();
                    self.sprites.has_sprite_zero = self.evaluator.sprite_zero_next();
                }
                self.oam_address = 0;
                self.fetch_sprite(memory, dot - 257);
            }
            0 | 321..=340 => self.evaluator.idle(),
            _ => {}
        }
        if matches!(dot, 63 | 255 | 339) {
            self.evaluator.thaw();
        }
        if dot == 340 {
            self.sprites.arm();
        }
    }

    /// Step `step` (0-63) of fetching the next line's sprites from
    /// secondary OAM: 8 dots per slot, reading its Y, tile, attributes and X
    /// (five times), while the memory bus fetches two nametable bytes it
    /// does not use, then the pattern's two bitplanes, each fetch taking two
    /// dots with the data on the second. A slot whose sprite does not cover
    /// the next line (empty slots hold `$FF`, tile `$FF` among them) is
    /// fetched all the same, and loaded transparent. Cartridges that count
    /// scanlines, such as the MMC3, rely on the timing of these fetches.
    fn fetch_sprite(&mut self, memory: &mut impl VideoMemory, step: u16) {
        let slot = usize::from(step / 8);
        let byte = self.evaluator.fetch(step % 8);
        if let Some(entry) = self.sprite_entry.get_mut(usize::from(step % 8)) {
            *entry = byte;
        }
        let (pattern_address, present) = self.sprite_pattern_address();
        match step % 8 {
            0 | 2 => self.bus_latch(self.v.tile_address(), memory),
            1 | 3 => {
                self.bus_read(self.v.tile_address(), memory);
            }
            4 => self.bus_latch(pattern_address, memory),
            5 => self.sprite_pattern_low = self.bus_read(pattern_address, memory),
            6 => self.bus_latch(pattern_address + 8, memory),
            7 => {
                let high = self.bus_read(pattern_address + 8, memory);
                let source = self.evaluator.source(slot);
                if present {
                    let tall = self.control.contains(Control::TALL_SPRITES);
                    self.drawn.keep(
                        source,
                        pattern_address,
                        tall,
                        [self.sprite_pattern_low, high],
                    );
                }
                if let Some(unit) = self.sprites.units.get_mut(slot) {
                    unit.load(
                        self.sprite_entry,
                        source,
                        present,
                        pattern_address,
                        [self.sprite_pattern_low, high],
                    );
                }
            }
            _ => {}
        }
    }

    /// Where the low bitplane of the slot being fetched is, for the next
    /// line, and whether its sprite covers that line.
    fn sprite_pattern_address(&self) -> (u16, bool) {
        let table = if self.control.contains(Control::SPRITE_TABLE) {
            0x1000
        } else {
            0
        };
        let tall = self.control.contains(Control::TALL_SPRITES);
        sprites::pattern_address(self.sprite_entry, self.position.scanline, tall, table)
    }

    /// Draws the pixel for the current dot, and explains it if it is probed.
    fn output_pixel(&mut self, memory: &impl VideoMemory) {
        let x = self.position.dot - 1;
        let x_byte = u8::try_from(x).unwrap_or(u8::MAX);
        let index = if self.mask.rendering() {
            self.composite_pixel(x_byte)
        } else if self.v.bus_address() >= PALETTE_START {
            // With rendering off, the PPU outputs the backdrop colour, unless
            // the VRAM address points into the palette: then that entry.
            self.v.bus_address()
        } else {
            PALETTE_START
        };
        let pixel = usize::from(self.position.scanline) * WIDTH + usize::from(x);
        let colour = self.read_palette(index);
        self.frame.pixels[pixel] = colour;
        let y_byte = u8::try_from(self.position.scanline).unwrap_or(u8::MAX);
        if self.probe == Some((x_byte, y_byte)) {
            self.probed = Some(self.explain(x_byte, y_byte, index, colour, memory));
        }
    }

    /// The background's pixel at `x`, as `(palette, colour)`, unless the
    /// background is hidden there.
    fn background_layer(&self, x: u8) -> Option<(u8, u8)> {
        (self.mask.contains(Mask::BACKGROUND)
            && (x >= 8 || self.mask.contains(Mask::BACKGROUND_LEFT)))
        .then(|| self.background.pixel(self.fine_x))
    }

    /// The frontmost opaque sprite pixel at `x`, unless sprites are hidden there.
    fn sprite_layer(&self, x: u8) -> Option<SpritePixel> {
        if self.mask.contains(Mask::SPRITES) && (x >= 8 || self.mask.contains(Mask::SPRITES_LEFT)) {
            self.sprites.pixel()
        } else {
            None
        }
    }

    /// The palette address of the pixel at `x`, from the background and
    /// sprite layers, and sprite-0 hit detection.
    fn composite_pixel(&mut self, x: u8) -> u16 {
        let (background_palette, background) = self.background_layer(x).unwrap_or((0, 0));
        let sprite = self.sprite_layer(x);
        if let Some(sprite) = sprite
            && background != 0
            && sprite.is_sprite_zero
            && x != 255
        {
            self.flags_due.insert(Status::SPRITE_ZERO_HIT);
        }
        match Layer::of(background, sprite) {
            Layer::Sprite(sprite) => sprite_address(sprite.palette, sprite.colour),
            Layer::Background => background_address(background_palette, background),
            Layer::Backdrop => PALETTE_START,
        }
    }

    /// What decided the pixel at `(x, y)`, just drawn from `palette_address`
    /// as `colour`.
    fn explain(
        &self,
        x: u8,
        y: u8,
        palette_address: u16,
        colour: u8,
        memory: &impl VideoMemory,
    ) -> PixelOrigin {
        let peek = |addr| memory.peek(addr);
        let rendering = self.mask.rendering();
        let background_layer = self.background_layer(x).filter(|_| rendering);
        let sprite = self.sprite_layer(x).filter(|_| rendering);
        let background = background_layer.and_then(|(_, colour)| {
            let (tile, column) = self.background.source(self.fine_x)?;
            Some(tile.origin(column, colour, peek))
        });
        let source = if rendering {
            match Layer::of(background_layer.map_or(0, |(_, colour)| colour), sprite) {
                Layer::Sprite(_) => PixelSource::Sprite,
                Layer::Background => PixelSource::Background,
                Layer::Backdrop => PixelSource::Backdrop,
            }
        } else {
            PixelSource::RenderingOff
        };
        PixelOrigin {
            x,
            y,
            source,
            background,
            sprite: sprite.map(|pixel| self.sprites.units[pixel.unit].origin(pixel, peek)),
            palette_address,
            colour,
            palette: self.palette,
        }
    }
}

/// The layer that shows at a pixel while rendering.
enum Layer {
    Sprite(SpritePixel),
    Background,
    Backdrop,
}

impl Layer {
    /// An opaque sprite pixel shows unless it is behind an opaque
    /// background pixel (`background` is the background's colour, 0–3); else
    /// an opaque background pixel; else the backdrop.
    fn of(background: u8, sprite: Option<SpritePixel>) -> Self {
        match sprite {
            Some(sprite) if background == 0 || !sprite.behind_background => Self::Sprite(sprite),
            _ if background != 0 => Self::Background,
            _ => Self::Backdrop,
        }
    }
}

/// Where the beam is, as debuggers and visualizers see it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default)]
pub struct Beam {
    /// Scanline, 0 to 261: 0–239 are visible, 241–260 are vertical blank and
    /// 261 is the pre-render line.
    pub scanline: u16,
    /// Dot within the scanline, 0 to 340: the dot that was just drawn.
    pub dot: u16,
    /// Whether rendering is enabled (background or sprites). While it is,
    /// the PPU owns its address bus outside vertical blank, and CPU accesses
    /// through `$2007` corrupt the picture.
    pub rendering: bool,
}

/// Where the beam is: the dot that was just drawn.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
struct Position {
    scanline: u16,
    dot: u16,
    odd_frame: bool,
    /// Latched on [`SKIP_DECISION_DOT`]: whether this odd frame skips the
    /// pre-render line's last dot.
    skip_last_dot: bool,
}

impl Position {
    /// Moves to the next dot. `rendering` is whether rendering is enabled now.
    fn advance(&mut self, rendering: bool) {
        let skip =
            self.scanline == PRE_RENDER_LINE && self.dot == DOTS_PER_LINE - 2 && self.skip_last_dot;
        self.dot += 1;
        if self.scanline == PRE_RENDER_LINE && self.dot == SKIP_DECISION_DOT {
            self.skip_last_dot = self.odd_frame && rendering;
        }
        if self.dot == DOTS_PER_LINE || skip {
            self.dot = 0;
            self.scanline += 1;
            if self.scanline > PRE_RENDER_LINE {
                self.scanline = 0;
                self.odd_frame = !self.odd_frame;
            }
        }
    }
}

/// Palette address of a background pixel; colour 0 is the shared backdrop.
fn background_address(palette: u8, colour: u8) -> u16 {
    if colour == 0 {
        PALETTE_START
    } else {
        PALETTE_START | u16::from(palette << 2 | colour)
    }
}

/// Palette address of an opaque sprite pixel.
fn sprite_address(palette: u8, colour: u8) -> u16 {
    PALETTE_START | 0x10 | u16::from(palette << 2 | colour)
}

/// Where a palette address lands in the 32 bytes of palette RAM. Entry 0 of
/// each sprite palette is the same byte as entry 0 of the background palette
/// above it.
fn palette_index(addr: u16) -> usize {
    let index = usize::from(addr & 0x1F);
    if index & 0x13 == 0x10 {
        index & 0x0F
    } else {
        index
    }
}

impl fmt::Debug for Ppu {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Ppu")
            .field("control", &self.control)
            .field("mask", &self.mask)
            .field("status", &self.status)
            .field("v", &self.v)
            .field("t", &self.t)
            .field("position", &self.position)
            .field("frames", &self.frames)
            .finish_non_exhaustive()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 16 KiB of flat memory standing in for the cartridge and nametables.
    struct Memory(Vec<u8>);

    impl VideoMemory for Memory {
        fn read(&mut self, addr: u16) -> u8 {
            self.0[usize::from(addr)]
        }

        fn write(&mut self, addr: u16, data: u8) {
            self.0[usize::from(addr)] = data;
        }

        fn set_address(&mut self, _addr: u16) {}

        fn peek(&self, addr: u16) -> u8 {
            self.0[usize::from(addr)]
        }
    }

    fn setup() -> (Ppu, Memory) {
        (Ppu::new(), Memory(vec![0; 0x4000]))
    }

    /// Runs dots until the PPU has finished its power-on warm-up.
    fn warmed_up() -> (Ppu, Memory) {
        let (mut ppu, mut memory) = setup();
        while !ppu.warmed_up {
            ppu.tick(&mut memory);
        }
        (ppu, memory)
    }

    /// Dots that cover a `$2006` or `$2007` access's work, as an
    /// instruction's next cycles would.
    const ACCESS_DOTS: usize = 6;

    /// A CPU write, and the dots for it to take effect.
    fn write(ppu: &mut Ppu, memory: &mut Memory, addr: u16, data: u8) {
        ppu.write_register(addr, data);
        for _ in 0..ACCESS_DOTS {
            ppu.tick(memory);
        }
    }

    /// A CPU read, and the dots for the buffer to fill.
    fn read(ppu: &mut Ppu, memory: &mut Memory, addr: u16) -> u8 {
        let data = ppu.read_register(addr);
        for _ in 0..ACCESS_DOTS {
            ppu.tick(memory);
        }
        data
    }

    fn set_address(ppu: &mut Ppu, memory: &mut Memory, addr: u16) {
        let [low, high] = addr.to_le_bytes();
        write(ppu, memory, 0x2006, high);
        write(ppu, memory, 0x2006, low);
    }

    #[test]
    fn data_reads_are_buffered_except_palettes() {
        let (mut ppu, mut memory) = warmed_up();
        memory.0[0x2400] = 0x11;
        memory.0[0x2401] = 0x22;
        set_address(&mut ppu, &mut memory, 0x2400);
        read(&mut ppu, &mut memory, 0x2007);
        assert_eq!(read(&mut ppu, &mut memory, 0x2007), 0x11);
        assert_eq!(read(&mut ppu, &mut memory, 0x2007), 0x22);

        ppu.palette[3] = 0x2A;
        set_address(&mut ppu, &mut memory, 0x3F03);
        assert_eq!(read(&mut ppu, &mut memory, 0x2007) & 0x3F, 0x2A);
    }

    #[test]
    fn sprite_palette_backdrops_mirror_background_ones() {
        let (mut ppu, mut memory) = warmed_up();
        set_address(&mut ppu, &mut memory, 0x3F10);
        write(&mut ppu, &mut memory, 0x2007, 0x05);
        assert_eq!(ppu.palette[0], 0x05);
        set_address(&mut ppu, &mut memory, 0x3F11);
        write(&mut ppu, &mut memory, 0x2007, 0x06);
        assert_eq!(
            ppu.palette[0x11], 0x06,
            "only entry 0 of each palette is shared"
        );
    }

    #[test]
    fn increment_32_steps_by_rows() {
        let (mut ppu, mut memory) = warmed_up();
        ppu.write_register(0x2000, Control::INCREMENT_32.bits());
        set_address(&mut ppu, &mut memory, 0x2000);
        write(&mut ppu, &mut memory, 0x2007, 0xAA);
        write(&mut ppu, &mut memory, 0x2007, 0xBB);
        assert_eq!([memory.0[0x2000], memory.0[0x2020]], [0xAA, 0xBB]);
    }

    /// Runs dots until the beam is at `dot` of `scanline`.
    fn run_to(ppu: &mut Ppu, memory: &mut Memory, scanline: u16, dot: u16) {
        while (ppu.position.scanline, ppu.position.dot) != (scanline, dot) {
            ppu.tick(memory);
        }
    }

    #[test]
    fn a_second_address_write_reaches_v_three_dots_later() {
        let (mut ppu, mut memory) = warmed_up();
        ppu.write_register(0x2006, 0x21);
        ppu.write_register(0x2006, 0x34);
        for _ in 0..ADDRESS_DELAY - 1 {
            ppu.tick(&mut memory);
            assert_ne!(ppu.v.bus_address(), 0x2134);
        }
        ppu.tick(&mut memory);
        assert_eq!(ppu.v.bus_address(), 0x2134);
    }

    #[test]
    fn stopping_rendering_mid_line_corrupts_a_row_of_oam_once_it_restarts() {
        let (mut ppu, mut memory) = warmed_up();
        for (address, byte) in ppu.oam.iter_mut().enumerate() {
            *byte = u8::try_from(address).unwrap_or(0) | 0x80;
        }
        ppu.oam_address = 0;
        ppu.write_register(0x2001, Mask::BACKGROUND.bits());
        run_to(&mut ppu, &mut memory, 0, 0);
        // Clearing writes secondary OAM every other dot: on dot 17 its
        // address is 8, which names OAM's row 8.
        run_to(&mut ppu, &mut memory, 0, 17 - u16::from(MASK_DELAY));
        ppu.write_register(0x2001, 0);
        run_to(&mut ppu, &mut memory, 0, 18);
        let before = ppu.oam;
        assert_eq!(ppu.oam_corruption, Some(8));

        ppu.write_register(0x2001, Mask::BACKGROUND.bits());
        run_to(&mut ppu, &mut memory, 2, 0);
        let mut after = before;
        after.copy_within(0..8, 64);
        assert_eq!(ppu.oam, after, "row 8 is a copy of OAMADDR's row, 0");
    }

    #[test]
    fn writes_before_warm_up_are_ignored() {
        let (mut ppu, _) = setup();
        ppu.write_register(0x2000, Control::NMI_ENABLE.bits());
        ppu.write_register(0x2003, 0x10);
        assert_eq!(ppu.control, Control::empty());
        assert_eq!(ppu.oam_address, 0x10, "OAMADDR is not affected");
    }

    #[test]
    fn vblank_raises_nmi_and_status_read_clears_it() {
        let (mut ppu, mut memory) = warmed_up();
        ppu.write_register(0x2000, Control::NMI_ENABLE.bits());
        while !(ppu.position.scanline == VBLANK_LINE && ppu.position.dot == 1) {
            ppu.tick(&mut memory);
        }
        assert!(ppu.nmi());
        assert_eq!(ppu.read_register(0x2002) & 0x80, 0x80);
        assert!(!ppu.nmi());
        assert_eq!(ppu.read_register(0x2002) & 0x80, 0);
    }

    #[test]
    fn beam_reports_position_and_rendering() {
        let (mut ppu, mut memory) = warmed_up();
        while !(ppu.position.scanline == VBLANK_LINE && ppu.position.dot == 1) {
            ppu.tick(&mut memory);
        }
        assert_eq!(
            ppu.beam(),
            Beam {
                scanline: VBLANK_LINE,
                dot: 1,
                rendering: false
            }
        );
        ppu.write_register(0x2001, Mask::SPRITES.bits());
        assert!(!ppu.beam().rendering, "a mask write takes a few dots");
        for _ in 0..MASK_DELAY {
            ppu.tick(&mut memory);
        }
        assert!(ppu.beam().rendering);
    }

    #[test]
    fn status_read_just_before_vblank_suppresses_it() {
        let (mut ppu, mut memory) = warmed_up();
        while !(ppu.position.scanline == VBLANK_LINE && ppu.position.dot == 0) {
            ppu.tick(&mut memory);
        }
        assert_eq!(ppu.read_register(0x2002) & 0x80, 0);
        ppu.tick(&mut memory);
        assert_eq!(ppu.read_register(0x2002) & 0x80, 0);
    }

    #[test]
    fn odd_frames_are_one_dot_shorter_while_rendering() {
        let (mut ppu, mut memory) = warmed_up();
        ppu.write_register(0x2001, Mask::BACKGROUND.bits());
        let mut frame_length = || {
            let start = ppu.frames;
            let mut dots = 0;
            while ppu.frames == start {
                ppu.tick(&mut memory);
                dots += 1;
            }
            dots
        };
        frame_length(); // The rest of the current, partial frame.
        let mut lengths = [frame_length(), frame_length()];
        lengths.sort_unstable();
        assert_eq!(lengths, [341 * 262 - 1, 341 * 262]);
    }

    /// A PPU drawing tile 1 at tile (5, 2) of the first nametable, with
    /// palette 2, and sprite 0 (tile 2, palette 1) over its row 3. Pixel
    /// (43, 19) is opaque in both: column 3 of row 3.
    fn tile_and_sprite(sprite_attributes: u8) -> (Ppu, Memory) {
        let (mut ppu, mut memory) = warmed_up();
        memory.0[0x0013] = 0x10; // tile 1, row 3, bitplane 0: column 3
        memory.0[0x0023] = 0x10; // tile 2 likewise
        memory.0[0x2045] = 1;
        memory.0[0x23C1] = 0b0010_0000; // bottom-left quadrant: palette 2
        for (addr, colour) in [(0x3F09, 0x27), (0x3F15, 0x16)] {
            set_address(&mut ppu, &mut memory, addr);
            write(&mut ppu, &mut memory, 0x2007, colour);
        }
        set_address(&mut ppu, &mut memory, 0);
        ppu.write_register(0x2003, 0);
        for byte in [15, 2, sprite_attributes, 40] {
            ppu.write_register(0x2004, byte);
        }
        ppu.write_register(0x2001, 0b0001_1110);
        (ppu, memory)
    }

    #[test]
    fn sprite_zero_hits_at_x_254_but_not_255() {
        for (x, hits) in [(0xFE, true), (0xFF, false)] {
            let (mut ppu, mut memory) = warmed_up();
            memory.0[0x0010..0x0018].fill(0xFF); // tile 1: solid
            memory.0[0x0020..0x0028].fill(0x80); // tile 2: column 0
            memory.0[0x201F] = 1;
            ppu.write_register(0x2003, 0);
            for byte in [5, 2, 0, x] {
                ppu.write_register(0x2004, byte);
            }
            set_address(&mut ppu, &mut memory, 0);
            ppu.write_register(0x2001, 0b0001_1110);
            let start = ppu.frames;
            while ppu.frames < start + 2 {
                ppu.tick(&mut memory);
            }
            assert_eq!(
                ppu.status.contains(Status::SPRITE_ZERO_HIT),
                hits,
                "X = {x:#04X}"
            );
        }
    }

    fn explain(ppu: &mut Ppu, memory: &mut Memory, x: u8, y: u8) -> PixelOrigin {
        ppu.probe_pixel(Some((x, y)));
        let start = ppu.frames;
        while ppu.frames < start + 2 {
            ppu.tick(memory);
        }
        *ppu.pixel_origin().expect("the probed pixel was drawn")
    }

    #[test]
    fn a_probed_pixel_names_its_tile_attribute_pattern_and_sprite() {
        let (mut ppu, mut memory) = tile_and_sprite(0b01);
        let origin = explain(&mut ppu, &mut memory, 43, 19);
        assert_eq!(origin.source, PixelSource::Sprite);
        assert_eq!((origin.palette_address, origin.colour), (0x3F15, 0x16));

        let tile = origin.background.expect("the background is drawn there");
        assert_eq!((tile.nametable_address, tile.tile), (0x2045, 1));
        assert_eq!(
            (tile.attribute_address, tile.attribute, tile.palette),
            (0x23C1, 0b0010_0000, 2)
        );
        assert_eq!(
            (tile.pattern_address, tile.row, tile.column),
            (0x0010, 3, 3)
        );
        assert_eq!((tile.pattern[3], tile.colour), (0x10, 1));

        let sprite = origin.sprite.expect("sprite 0 covers it");
        assert_eq!((sprite.index, sprite.entry), (0, [15, 2, 0b01, 40]));
        assert_eq!(
            (sprite.pattern_address, sprite.row, sprite.column),
            (0x0020, 3, 3)
        );
        assert_eq!((sprite.palette, sprite.colour), (1, 1));
        assert_eq!(origin.palette[0x09], 0x27);
        assert_eq!(ppu.frame().pixels()[19 * WIDTH + 43], 0x16);
    }

    #[test]
    fn sprites_are_shown_with_the_rows_they_were_drawn_with() {
        let (mut ppu, mut memory) = tile_and_sprite(0);
        let start = ppu.frames;
        while ppu.frames < start + 2 {
            ppu.tick(&mut memory);
        }
        // Below the sprite, the game switches its tile's bank for another.
        run_to(&mut ppu, &mut memory, 100, 0);
        memory.0[0x0020..0x0030].fill(0xEE);
        run_to(&mut ppu, &mut memory, VBLANK_LINE, 2);
        let patterns = ppu.sprite_patterns(|addr| memory.peek(addr));
        assert_eq!(patterns[6..8], [0x10, 0x00], "row 3 as it was drawn");
        assert_eq!(patterns[16..32], [0; 16], "an 8×8 sprite has no more rows");

        // In the next frame's rendering, the rows are the new bank's.
        run_to(&mut ppu, &mut memory, 100, 0);
        let patterns = ppu.sprite_patterns(|addr| memory.peek(addr));
        assert_eq!(patterns[6..8], [0xEE, 0xEE]);
    }

    #[test]
    fn a_sprite_behind_the_background_loses_and_transparent_pixels_show_the_backdrop() {
        let (mut ppu, mut memory) = tile_and_sprite(0b0010_0001);
        let origin = explain(&mut ppu, &mut memory, 43, 19);
        assert_eq!(origin.source, PixelSource::Background);
        assert_eq!((origin.palette_address, origin.colour), (0x3F09, 0x27));
        assert!(origin.sprite.is_some_and(|sprite| sprite.behind_background));

        let origin = explain(&mut ppu, &mut memory, 44, 19);
        assert_eq!(origin.source, PixelSource::Backdrop);
        assert_eq!(origin.palette_address, PALETTE_START);
        assert_eq!(
            origin.background.map(|tile| (tile.tile, tile.column)),
            Some((1, 4))
        );
        assert_eq!(origin.sprite, None);

        ppu.write_register(0x2001, 0);
        let origin = explain(&mut ppu, &mut memory, 43, 19);
        assert_eq!(origin.source, PixelSource::RenderingOff);
        assert_eq!((origin.background, origin.sprite), (None, None));
    }
}
