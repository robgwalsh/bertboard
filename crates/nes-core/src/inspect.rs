//! Read-only views of what is inside the chips, for tools that draw them:
//! the registers and counters the hardware documentation describes, copied
//! out as plain values.
//!
//! These are observers' copies, not the console's state: nothing here is
//! saved in states, and building one changes nothing. [`Nes::inspect`]
//! gathers the whole console's.
//!
//! References:
//! - <https://www.nesdev.org/wiki/CPU_registers>
//! - <https://www.nesdev.org/wiki/PPU_registers>
//! - <https://www.nesdev.org/wiki/PPU_scrolling>
//! - <https://www.nesdev.org/wiki/APU_registers>
//! - <https://www.nesdev.org/wiki/Standard_controller>
//!
//! [`Nes::inspect`]: crate::Nes::inspect

use crate::cartridge::NametablePage;
use crate::cpu::Registers;

/// The whole console's insides at one moment.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ChipState {
    /// The CPU core of the 2A03.
    pub cpu: CpuState,
    /// The 2C02.
    pub ppu: PpuState,
    /// The sound half of the 2A03.
    pub apu: ApuState,
    /// The cartridge's banking logic.
    pub mapper: MapperState,
    /// The shift registers in the controllers on ports 1 and 2.
    pub pads: [PadState; 2],
    /// The 2 KiB of work RAM.
    pub ram: Box<[u8]>,
    /// The PPU's four nametables, `$2000`–`$2FFF`, as the cartridge mirrors
    /// them now: 4 KiB, in which two screens of RAM appear twice each.
    pub nametables: Box<[u8]>,
    /// The pattern tables, `$0000`–`$1FFF`, as the cartridge maps them now.
    pub patterns: Box<[u8]>,
    /// The pattern tables, `$0000`–`$1FFF`, as the banks most of this
    /// frame's lines were drawn with map them (in the middle of each line),
    /// or as mapped now before any line has been drawn. A game can switch
    /// banks partway down the frame, for a status bar, so these show the
    /// tiles the picture came from where [`patterns`](Self::patterns) can
    /// show others.
    pub picture_patterns: Box<[u8]>,
    /// Each OAM entry's pattern as the PPU drew it this frame, 32 bytes
    /// each in OAM's order: its rows' two bitplanes (low, high), top to
    /// bottom as in memory, before flipping; 8×8 sprites leave the last 16
    /// bytes clear. A game can switch banks partway down the frame, so these
    /// can differ from [`patterns`](Self::patterns): rows the PPU fetched
    /// since this frame's rendering began are as fetched, for the tile OAM
    /// holds now, and the rest as mapped now.
    pub sprite_patterns: Box<[u8]>,
    /// The addresses in the vectors at `$FFFA`–`$FFFF`, as mapped now.
    pub vectors: Vectors,
}

/// Where the CPU goes on each interrupt.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Vectors {
    /// `$FFFA`: the handler for the PPU's vertical blank interrupt.
    pub nmi: u16,
    /// `$FFFC`: where the program starts.
    pub reset: u16,
    /// `$FFFE`: the handler for IRQs (APU, cartridge) and `BRK`.
    pub irq: u16,
}

/// The CPU's registers and interrupt logic.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CpuState {
    /// A, X, Y, S, PC and P.
    pub registers: Registers,
    /// CPU cycles since power-on, halted ones included.
    pub cycles: u64,
    /// An NMI edge was seen and has not been serviced yet.
    pub nmi_pending: bool,
    /// An interrupt will be taken after the instruction in progress.
    pub interrupt_due: bool,
    /// The page a write to `$4014` asked sprite DMA to copy, before it starts.
    pub sprite_dma_page: Option<u8>,
}

/// The PPU's registers, scroll and memories.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PpuState {
    /// PPUCTRL, `$2000`, as last written.
    pub control: u8,
    /// PPUMASK, `$2001`, as last written.
    pub mask: u8,
    /// The three flags of PPUSTATUS, `$2002`, in bits 5–7.
    pub status: u8,
    /// OAMADDR, `$2003`: where the next `$2004` access goes in OAM.
    pub oam_address: u8,
    /// `v`: the current VRAM address, which is the scroll while rendering
    /// (`yyy NN YYYYY XXXXX`: fine Y, nametable, coarse Y, coarse X).
    pub v: u16,
    /// `t`: the scroll the CPU last wrote, in the same layout as `v`.
    pub t: u16,
    /// `x`: the fine horizontal scroll, 0–7.
    pub fine_x: u8,
    /// `w`: whether the next `$2005`/`$2006` write is the second of a pair.
    pub second_write: bool,
    /// The byte a `$2007` read returns next (except from palettes).
    pub read_buffer: u8,
    /// The line the beam is on, 0–261.
    pub scanline: u16,
    /// The dot just drawn, 0–340.
    pub dot: u16,
    /// Whether this is an odd frame, which may skip a dot.
    pub odd_frame: bool,
    /// Object attribute memory: 64 sprites of Y, tile, attributes and X.
    pub oam: Box<[u8]>,
    /// Palette RAM: 8 palettes of 4 colour indices, background then sprites.
    pub palette: [u8; 32],
    /// The OAM numbers of the sprites the sprite units are drawing on this line.
    pub line_sprites: Vec<u8>,
}

/// The APU's five channels and frame counter.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ApuState {
    /// Pulse 1 (`$4000`–`$4003`) and pulse 2 (`$4004`–`$4007`).
    pub pulse: [PulseState; 2],
    /// `$4008`–`$400B`.
    pub triangle: TriangleState,
    /// `$400C`–`$400F`.
    pub noise: NoiseState,
    /// `$4010`–`$4013`.
    pub dmc: DmcState,
    /// `$4017`.
    pub frame_counter: FrameCounterState,
}

/// A volume envelope: a constant volume, or a decay from 15.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct EnvelopeState {
    /// Whether the volume is the parameter itself rather than the decay.
    pub constant: bool,
    /// Whether the decay restarts at 15 after reaching 0.
    pub looping: bool,
    /// The V bits: the constant volume, or the decay's period less one.
    pub parameter: u8,
    /// The decay level, 15 down to 0.
    pub decay: u8,
}

/// A length counter, which silences its channel when it runs out.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LengthState {
    /// The channel's bit in `$4015`.
    pub enabled: bool,
    /// Whether counting is stopped (the halt flag).
    pub halted: bool,
    /// Half frames left before the channel goes silent.
    pub count: u8,
}

/// A pulse channel's sweep unit.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SweepState {
    /// Whether it bends the period.
    pub enabled: bool,
    /// Half frames between bends, less one.
    pub period: u8,
    /// Whether it bends the pitch up (the period down).
    pub negate: bool,
    /// How far: the period changes by itself shifted right this many bits.
    pub shift: u8,
}

/// A pulse (square wave) channel.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PulseState {
    /// The duty cycle: 0 is 12.5%, 1 is 25%, 2 is 50%, 3 is 75%.
    pub duty: u8,
    /// The timer's period: the wave steps every `timer_period + 1` APU
    /// cycles, eight steps a cycle of the wave.
    pub timer_period: u16,
    /// The volume.
    pub envelope: EnvelopeState,
    /// The note's length.
    pub length: LengthState,
    /// The pitch bend.
    pub sweep: SweepState,
    /// The level the channel puts out now, 0–15.
    pub output: u8,
}

/// The triangle channel.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TriangleState {
    /// The timer's period: the wave steps every `timer_period + 1` CPU
    /// cycles, 32 steps a cycle of the wave.
    pub timer_period: u16,
    /// The note's length.
    pub length: LengthState,
    /// The control flag, which also halts the length counter.
    pub control: bool,
    /// What the linear counter reloads to, in quarter frames.
    pub linear_reload: u8,
    /// Quarter frames left before the channel stops.
    pub linear_counter: u8,
    /// The level the channel puts out now, 0–15.
    pub output: u8,
}

/// The noise channel.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct NoiseState {
    /// The timer's period: the shift register clocks every
    /// `timer_period + 1` APU cycles.
    pub timer_period: u16,
    /// Short mode: a 93-step metallic loop instead of hiss.
    pub short: bool,
    /// The 15-bit linear feedback shift register.
    pub shift: u16,
    /// The volume.
    pub envelope: EnvelopeState,
    /// The note's length.
    pub length: LengthState,
    /// The level the channel puts out now, 0–15.
    pub output: u8,
}

/// The delta modulation channel, which plays samples fetched by DMA.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[expect(
    clippy::struct_excessive_bools,
    reason = "each is one of the channel's independent flags"
)]
pub struct DmcState {
    /// Whether the end of a sample raises an IRQ.
    pub irq_enabled: bool,
    /// Whether a sample starts again when it ends.
    pub looping: bool,
    /// The timer's period: the output steps every `timer_period + 1` APU cycles.
    pub timer_period: u16,
    /// The output level, 0–127.
    pub level: u8,
    /// Where samples start (`$4012`).
    pub sample_address: u16,
    /// How long samples are, in bytes (`$4013`).
    pub sample_length: u16,
    /// The next byte to fetch.
    pub address: u16,
    /// The bytes still to fetch.
    pub remaining: u16,
    /// Whether the one-byte sample buffer holds a byte.
    pub buffer_full: bool,
    /// The DMC interrupt flag.
    pub irq: bool,
}

/// The frame counter, the APU's slow clock.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FrameCounterState {
    /// Five steps a sequence and no IRQ, rather than four with one.
    pub five_step: bool,
    /// Whether its IRQ is switched off.
    pub irq_inhibit: bool,
    /// The frame interrupt flag.
    pub irq: bool,
    /// CPU cycles since the sequence restarted.
    pub cycle: u32,
}

/// The cartridge's banking logic.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MapperState {
    /// Which kilobyte of nametable memory each of the four nametables
    /// (`$2000`, `$2400`, `$2800`, `$2C00`) shows now.
    pub pages: [NametablePage; 4],
    /// Whether the board holds /IRQ low.
    pub irq: bool,
    /// The board's registers, by the names NESdev gives them.
    pub registers: Vec<MapperRegister>,
}

/// One register of a cartridge board.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MapperRegister {
    /// The register's name on the board's NESdev page, such as `"R6"` or
    /// `"IRQ latch"`.
    pub name: &'static str,
    /// What it holds.
    pub value: u16,
}

impl MapperRegister {
    pub(crate) fn new(name: &'static str, value: impl Into<u16>) -> Self {
        Self {
            name,
            value: value.into(),
        }
    }
}

/// A controller's 4021 shift register.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PadState {
    /// The register: bit 0 is the next button the port reports.
    pub shift: u8,
    /// Whether the strobe is high, reloading the register from the buttons.
    pub strobe: bool,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bus::{Bus, ReadKind, WriteKind};
    use crate::cartridge::Cartridge;
    use crate::cartridge::Mirroring;
    use crate::controller::{Buttons, Port};
    use crate::mapper::Mapper;
    use crate::mapper::tests::{image, mapper};
    use crate::nes::Nes;

    /// A console running `JMP $8000` from NROM, past the frame in which the
    /// PPU ignores register writes.
    fn console() -> Nes {
        let mut prg = vec![0xEA; 0x4000];
        prg[..3].copy_from_slice(&[0x4C, 0x00, 0x80]);
        prg[0x3FFA..].copy_from_slice(&[0x00, 0x80, 0x00, 0x80, 0x00, 0x80]);
        let cartridge = Cartridge::new(prg, vec![0; 0x2000], 0, Mirroring::Horizontal);
        let mut nes = Nes::new(cartridge).expect("an NROM cartridge");
        for _ in 0..2 {
            nes.run_frame().expect("the program never jams");
        }
        nes
    }

    fn write(nes: &mut Nes, addr: u16, data: u8) {
        nes.bus_mut().write(addr, data, WriteKind::Data);
    }

    fn read(nes: &mut Nes, addr: u16) -> u8 {
        nes.bus_mut().read(addr, ReadKind::Data)
    }

    /// The value of the register named `name`.
    fn register(state: &MapperState, name: &str) -> Option<u16> {
        state
            .registers
            .iter()
            .find(|register| register.name == name)
            .map(|register| register.value)
    }

    /// Writes `data` to the board's registers, then lets a CPU cycle end, as
    /// a write instruction's last cycle does.
    fn write_register(mapper: &mut Mapper, addr: u16, data: u8) {
        mapper.cpu_write(addr, data);
        mapper.cpu_cycle();
        mapper.cpu_cycle();
    }

    #[test]
    #[expect(
        clippy::unusual_byte_groupings,
        reason = "t is grouped by field (yyy NN YYYYY XXXXX), as the wiki writes it"
    )]
    fn scroll_writes_fill_t_x_and_w_as_the_wiki_shows() {
        // The worked example on NESdev's PPU scrolling page.
        let mut nes = console();
        write(&mut nes, 0x2000, 0b0000_0011);
        read(&mut nes, 0x2002);
        write(&mut nes, 0x2005, 0b0111_1101);
        let ppu = nes.inspect().ppu;
        assert_eq!(ppu.t, 0b000_11_00000_01111);
        assert_eq!(ppu.fine_x, 0b101);
        assert!(ppu.second_write);

        write(&mut nes, 0x2005, 0b0101_1110);
        let ppu = nes.inspect().ppu;
        assert_eq!(ppu.t, 0b110_11_01011_01111);
        assert!(!ppu.second_write);
        assert_eq!(ppu.control, 0b0000_0011);
    }

    #[test]
    fn pulse_registers_are_decoded() {
        let mut nes = console();
        write(&mut nes, 0x4015, 0x01);
        write(&mut nes, 0x4000, 0b1011_1111); // 50%, halted, constant volume 15
        write(&mut nes, 0x4001, 0b1010_1011); // sweep on, period 2, negate, shift 3
        write(&mut nes, 0x4002, 0xFD);
        write(&mut nes, 0x4003, 0b0000_1001); // length index 1, period high 1
        let pulse = nes.inspect().apu.pulse[0];
        assert_eq!(pulse.duty, 2);
        assert_eq!(pulse.timer_period, 0x1FD);
        assert_eq!(
            pulse.envelope,
            EnvelopeState {
                constant: true,
                looping: true,
                parameter: 15,
                decay: 0,
            }
        );
        assert_eq!(
            pulse.length,
            LengthState {
                enabled: true,
                halted: true,
                count: 254,
            }
        );
        assert_eq!(
            pulse.sweep,
            SweepState {
                enabled: true,
                period: 2,
                negate: true,
                shift: 3,
            }
        );
    }

    #[test]
    fn a_pad_shows_what_is_left_to_report() {
        let mut nes = console();
        nes.board_mut()
            .set_buttons(Port::One, Buttons::A | Buttons::START);
        // The strobe reaches the pads as a get cycle ends: one cycle after
        // the write, at most.
        write(&mut nes, 0x4016, 1);
        read(&mut nes, 0x0000);
        assert!(nes.inspect().pads[0].strobe);
        write(&mut nes, 0x4016, 0);
        read(&mut nes, 0x0000);
        read(&mut nes, 0x4016);
        read(&mut nes, 0x0000);
        read(&mut nes, 0x4016);
        let pads = nes.inspect().pads;
        assert_eq!(
            pads[0],
            PadState {
                shift: 0b1100_0010,
                strobe: false,
            }
        );
        assert_eq!(pads[1].shift, 0, "nothing held on port 2");
    }

    #[test]
    fn memory_is_seen_as_the_cartridge_maps_it() {
        let mut nes = console();
        write(&mut nes, 0x2006, 0x20);
        write(&mut nes, 0x2006, 0x05);
        write(&mut nes, 0x2007, 0xAB);
        // The byte reaches memory a few dots later.
        read(&mut nes, 0x0000);
        read(&mut nes, 0x0000);
        let state = nes.inspect();
        assert_eq!(state.nametables[0x005], 0xAB);
        assert_eq!(state.nametables[0x405], 0xAB, "$2400 mirrors $2000");
        assert_eq!(state.nametables.len(), 0x1000);
        assert_eq!(state.patterns.len(), 0x2000);
        assert_eq!(&*state.ram, nes.board().ram());
        assert_eq!(
            state.vectors,
            Vectors {
                nmi: 0x8000,
                reset: 0x8000,
                irq: 0x8000,
            }
        );
        assert_eq!(state.cpu.registers, nes.cpu().regs);
    }

    /// Runs CPU cycles until the beam reaches `scanline`.
    fn run_to_line(nes: &mut Nes, scanline: u16) {
        while nes.board().ppu().beam().scanline != scanline {
            read(nes, 0x0000);
        }
    }

    #[test]
    fn the_picture_patterns_are_the_banks_most_lines_were_drawn_with() {
        // MMC3 with 128 KiB of character ROM, each kilobyte filled with its number.
        let mut prg = vec![0xEA; 0x8000];
        prg[0x7FFA..].copy_from_slice(&[0x00, 0xE0, 0x00, 0xE0, 0x00, 0xE0]);
        let chr = (0..128u8).flat_map(|bank| [bank; 0x400]).collect();
        let cartridge = Cartridge::new(prg, chr, 4, Mirroring::Vertical);
        let mut nes = Nes::new(cartridge).expect("an MMC3 cartridge");
        for _ in 0..2 {
            nes.run_frame().expect("the program never jams");
        }
        // The playfield from banks 0 and 1, then a status bar from 8 and 9
        // from line 180, left mapped as the frame ends.
        write(&mut nes, 0x8000, 0);
        write(&mut nes, 0x8001, 0);
        write(&mut nes, 0x2001, 0b0001_1000);
        run_to_line(&mut nes, 0);
        run_to_line(&mut nes, 180);
        write(&mut nes, 0x8001, 8);
        run_to_line(&mut nes, 241);
        let state = nes.inspect();
        assert_eq!(state.patterns[0], 8, "mapped now: the status bar's");
        assert_eq!(state.picture_patterns[0], 0, "the playfield's");
        assert_eq!(state.picture_patterns[0x400], 1);
        assert_eq!(state.picture_patterns.len(), 0x2000);

        // As the next frame starts, before a line is drawn, they are as mapped now.
        run_to_line(&mut nes, 261);
        read(&mut nes, 0x0000);
        assert_eq!(nes.inspect().picture_patterns[0], 8);
    }

    #[test]
    fn mmc3_registers_are_listed_by_name() {
        let mut mmc3 = mapper(&image(4, 128 * 1024, 128 * 1024, 0));
        write_register(&mut mmc3, 0x8000, 0x46);
        write_register(&mut mmc3, 0x8001, 3);
        write_register(&mut mmc3, 0xC000, 7);
        write_register(&mut mmc3, 0xE001, 0);
        write_register(&mut mmc3, 0xA000, 1);
        let state = mmc3.inspect();
        assert_eq!(register(&state, "Bank select"), Some(0x46));
        assert_eq!(register(&state, "R6"), Some(3));
        assert_eq!(register(&state, "IRQ latch"), Some(7));
        assert_eq!(register(&state, "IRQ enable"), Some(1));
        assert_eq!(
            state.pages,
            [
                NametablePage::CiramA,
                NametablePage::CiramA,
                NametablePage::CiramB,
                NametablePage::CiramB
            ],
            "horizontal"
        );
        assert_eq!(state.registers.len(), 14);
    }

    #[test]
    fn mmc1_shows_its_shift_register_filling() {
        let mut mmc1 = mapper(&image(1, 128 * 1024, 128 * 1024, 0));
        for bit in [1, 0, 1] {
            write_register(&mut mmc1, 0x8000, bit);
        }
        let state = mmc1.inspect();
        assert_eq!(register(&state, "Shift writes"), Some(3));
        assert_eq!(register(&state, "Shift register"), Some(0b1_0100));
    }
}
