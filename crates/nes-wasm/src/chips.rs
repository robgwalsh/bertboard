//! What is inside the chips, as JavaScript reads it: copies of the core's
//! [`nes_core::inspect`] views. Byte arrays come across as `Uint8Array`s.

use nes_core::cartridge::NametablePage;
use nes_core::inspect;
use wasm_bindgen::prelude::wasm_bindgen;

/// The whole console's insides at one moment; see [`inspect::ChipState`].
#[wasm_bindgen(getter_with_clone)]
#[derive(Debug, Clone)]
pub struct ChipState {
    /// The CPU core.
    pub cpu: CpuState,
    /// The PPU.
    pub ppu: PpuState,
    /// The APU.
    pub apu: ApuState,
    /// The cartridge's banking logic.
    pub mapper: MapperState,
    /// The controllers on ports 1 and 2.
    pub pads: Vec<PadState>,
    /// The 2 KiB of work RAM.
    pub ram: Vec<u8>,
    /// The four nametables, `$2000`–`$2FFF`, as mirrored now.
    pub nametables: Vec<u8>,
    /// The pattern tables, `$0000`–`$1FFF`, as mapped now.
    pub patterns: Vec<u8>,
    /// The pattern tables as most of this frame's lines were drawn; see
    /// [`inspect::ChipState::picture_patterns`].
    pub picture_patterns: Vec<u8>,
    /// Each OAM entry's pattern as drawn this frame, 32 bytes each; see
    /// [`inspect::ChipState::sprite_patterns`].
    pub sprite_patterns: Vec<u8>,
    /// The NMI, reset and IRQ vectors.
    pub vectors: Vec<u16>,
}

impl From<inspect::ChipState> for ChipState {
    fn from(state: inspect::ChipState) -> Self {
        let vectors = state.vectors;
        Self {
            cpu: state.cpu.into(),
            ppu: state.ppu.into(),
            apu: state.apu.into(),
            mapper: state.mapper.into(),
            pads: state.pads.map(Into::into).to_vec(),
            ram: state.ram.into_vec(),
            nametables: state.nametables.into_vec(),
            patterns: state.patterns.into_vec(),
            picture_patterns: state.picture_patterns.into_vec(),
            sprite_patterns: state.sprite_patterns.into_vec(),
            vectors: vec![vectors.nmi, vectors.reset, vectors.irq],
        }
    }
}

/// The CPU's registers and interrupt logic; see [`inspect::CpuState`].
#[wasm_bindgen]
#[derive(Debug, Clone, Copy)]
pub struct CpuState {
    /// The accumulator.
    pub a: u8,
    /// The X index register.
    pub x: u8,
    /// The Y index register.
    pub y: u8,
    /// The stack pointer.
    pub s: u8,
    /// The status flags, as `PHP` pushes them without B.
    pub p: u8,
    /// The program counter.
    pub pc: u16,
    /// An NMI edge was seen and has not been serviced yet.
    #[wasm_bindgen(js_name = nmiPending)]
    pub nmi_pending: bool,
    /// An interrupt will be taken after the instruction in progress.
    #[wasm_bindgen(js_name = interruptDue)]
    pub interrupt_due: bool,
    /// The page a `$4014` write asked sprite DMA to copy, before it starts.
    #[wasm_bindgen(js_name = spriteDmaPage)]
    pub sprite_dma_page: Option<u8>,
}

impl From<inspect::CpuState> for CpuState {
    fn from(cpu: inspect::CpuState) -> Self {
        let registers = cpu.registers;
        Self {
            a: registers.a,
            x: registers.x,
            y: registers.y,
            s: registers.s,
            p: registers.p.bits(),
            pc: registers.pc,
            nmi_pending: cpu.nmi_pending,
            interrupt_due: cpu.interrupt_due,
            sprite_dma_page: cpu.sprite_dma_page,
        }
    }
}

/// The PPU's registers, scroll and memories; see [`inspect::PpuState`].
#[wasm_bindgen(getter_with_clone)]
#[derive(Debug, Clone)]
pub struct PpuState {
    /// PPUCTRL as last written.
    pub control: u8,
    /// PPUMASK as last written.
    pub mask: u8,
    /// PPUSTATUS's three flags, in bits 5–7.
    pub status: u8,
    /// OAMADDR.
    #[wasm_bindgen(js_name = oamAddress)]
    pub oam_address: u8,
    /// The current VRAM address, which is the scroll while rendering.
    pub v: u16,
    /// The scroll the CPU last wrote.
    pub t: u16,
    /// The fine horizontal scroll.
    #[wasm_bindgen(js_name = fineX)]
    pub fine_x: u8,
    /// Whether the next `$2005`/`$2006` write is the second of a pair.
    #[wasm_bindgen(js_name = secondWrite)]
    pub second_write: bool,
    /// The byte a `$2007` read returns next.
    #[wasm_bindgen(js_name = readBuffer)]
    pub read_buffer: u8,
    /// The beam's line.
    pub scanline: u16,
    /// The dot just drawn.
    pub dot: u16,
    /// Whether this is an odd frame.
    #[wasm_bindgen(js_name = oddFrame)]
    pub odd_frame: bool,
    /// 64 sprites of Y, tile, attributes and X.
    pub oam: Vec<u8>,
    /// 8 palettes of 4 colour indices.
    pub palette: Vec<u8>,
    /// The OAM numbers of the sprites being drawn on this line.
    #[wasm_bindgen(js_name = lineSprites)]
    pub line_sprites: Vec<u8>,
}

impl From<inspect::PpuState> for PpuState {
    fn from(ppu: inspect::PpuState) -> Self {
        Self {
            control: ppu.control,
            mask: ppu.mask,
            status: ppu.status,
            oam_address: ppu.oam_address,
            v: ppu.v,
            t: ppu.t,
            fine_x: ppu.fine_x,
            second_write: ppu.second_write,
            read_buffer: ppu.read_buffer,
            scanline: ppu.scanline,
            dot: ppu.dot,
            odd_frame: ppu.odd_frame,
            oam: ppu.oam.into_vec(),
            palette: ppu.palette.to_vec(),
            line_sprites: ppu.line_sprites,
        }
    }
}

/// The APU's channels and frame counter; see [`inspect::ApuState`].
#[wasm_bindgen(getter_with_clone)]
#[derive(Debug, Clone)]
pub struct ApuState {
    /// Pulse 1 and pulse 2.
    pub pulse: Vec<PulseState>,
    /// The triangle channel.
    pub triangle: TriangleState,
    /// The noise channel.
    pub noise: NoiseState,
    /// The delta modulation channel.
    pub dmc: DmcState,
    /// The frame counter.
    #[wasm_bindgen(js_name = frameCounter)]
    pub frame_counter: FrameCounterState,
}

impl From<inspect::ApuState> for ApuState {
    fn from(apu: inspect::ApuState) -> Self {
        Self {
            pulse: apu.pulse.map(Into::into).to_vec(),
            triangle: apu.triangle.into(),
            noise: apu.noise.into(),
            dmc: apu.dmc.into(),
            frame_counter: apu.frame_counter.into(),
        }
    }
}

/// A volume envelope; see [`inspect::EnvelopeState`].
#[wasm_bindgen]
#[derive(Debug, Clone, Copy)]
pub struct EnvelopeState {
    /// Whether the volume is the parameter itself.
    pub constant: bool,
    /// Whether the decay restarts at 15.
    pub looping: bool,
    /// The constant volume, or the decay's period less one.
    pub parameter: u8,
    /// The decay level.
    pub decay: u8,
}

impl From<inspect::EnvelopeState> for EnvelopeState {
    fn from(envelope: inspect::EnvelopeState) -> Self {
        Self {
            constant: envelope.constant,
            looping: envelope.looping,
            parameter: envelope.parameter,
            decay: envelope.decay,
        }
    }
}

/// A length counter; see [`inspect::LengthState`].
#[wasm_bindgen]
#[derive(Debug, Clone, Copy)]
pub struct LengthState {
    /// The channel's bit in `$4015`.
    pub enabled: bool,
    /// Whether counting is stopped.
    pub halted: bool,
    /// Half frames left.
    pub count: u8,
}

impl From<inspect::LengthState> for LengthState {
    fn from(length: inspect::LengthState) -> Self {
        Self {
            enabled: length.enabled,
            halted: length.halted,
            count: length.count,
        }
    }
}

/// A pulse channel's sweep unit; see [`inspect::SweepState`].
#[wasm_bindgen]
#[derive(Debug, Clone, Copy)]
pub struct SweepState {
    /// Whether it bends the period.
    pub enabled: bool,
    /// Half frames between bends, less one.
    pub period: u8,
    /// Whether it bends the pitch up.
    pub negate: bool,
    /// The shift count.
    pub shift: u8,
}

/// A pulse channel; see [`inspect::PulseState`].
#[wasm_bindgen]
#[derive(Debug, Clone, Copy)]
pub struct PulseState {
    /// The duty cycle, 0–3.
    pub duty: u8,
    /// The timer's period, in APU cycles less one per step.
    #[wasm_bindgen(js_name = timerPeriod)]
    pub timer_period: u16,
    /// The volume.
    pub envelope: EnvelopeState,
    /// The note's length.
    pub length: LengthState,
    /// The pitch bend.
    pub sweep: SweepState,
    /// The level put out now, 0–15.
    pub output: u8,
}

impl From<inspect::PulseState> for PulseState {
    fn from(pulse: inspect::PulseState) -> Self {
        let sweep = pulse.sweep;
        Self {
            duty: pulse.duty,
            timer_period: pulse.timer_period,
            envelope: pulse.envelope.into(),
            length: pulse.length.into(),
            sweep: SweepState {
                enabled: sweep.enabled,
                period: sweep.period,
                negate: sweep.negate,
                shift: sweep.shift,
            },
            output: pulse.output,
        }
    }
}

/// The triangle channel; see [`inspect::TriangleState`].
#[wasm_bindgen]
#[derive(Debug, Clone, Copy)]
pub struct TriangleState {
    /// The timer's period, in CPU cycles less one per step.
    #[wasm_bindgen(js_name = timerPeriod)]
    pub timer_period: u16,
    /// The note's length.
    pub length: LengthState,
    /// The control flag.
    pub control: bool,
    /// What the linear counter reloads to.
    #[wasm_bindgen(js_name = linearReload)]
    pub linear_reload: u8,
    /// Quarter frames left.
    #[wasm_bindgen(js_name = linearCounter)]
    pub linear_counter: u8,
    /// The level put out now, 0–15.
    pub output: u8,
}

impl From<inspect::TriangleState> for TriangleState {
    fn from(triangle: inspect::TriangleState) -> Self {
        Self {
            timer_period: triangle.timer_period,
            length: triangle.length.into(),
            control: triangle.control,
            linear_reload: triangle.linear_reload,
            linear_counter: triangle.linear_counter,
            output: triangle.output,
        }
    }
}

/// The noise channel; see [`inspect::NoiseState`].
#[wasm_bindgen]
#[derive(Debug, Clone, Copy)]
pub struct NoiseState {
    /// The timer's period, in APU cycles less one.
    #[wasm_bindgen(js_name = timerPeriod)]
    pub timer_period: u16,
    /// Short mode.
    pub short: bool,
    /// The 15-bit shift register.
    pub shift: u16,
    /// The volume.
    pub envelope: EnvelopeState,
    /// The note's length.
    pub length: LengthState,
    /// The level put out now, 0–15.
    pub output: u8,
}

impl From<inspect::NoiseState> for NoiseState {
    fn from(noise: inspect::NoiseState) -> Self {
        Self {
            timer_period: noise.timer_period,
            short: noise.short,
            shift: noise.shift,
            envelope: noise.envelope.into(),
            length: noise.length.into(),
            output: noise.output,
        }
    }
}

/// The delta modulation channel; see [`inspect::DmcState`].
#[wasm_bindgen]
#[derive(Debug, Clone, Copy)]
#[expect(
    clippy::struct_excessive_bools,
    reason = "each is one of the channel's independent flags"
)]
pub struct DmcState {
    /// Whether the end of a sample raises an IRQ.
    #[wasm_bindgen(js_name = irqEnabled)]
    pub irq_enabled: bool,
    /// Whether samples loop.
    pub looping: bool,
    /// The timer's period, in APU cycles less one.
    #[wasm_bindgen(js_name = timerPeriod)]
    pub timer_period: u16,
    /// The output level, 0–127.
    pub level: u8,
    /// Where samples start.
    #[wasm_bindgen(js_name = sampleAddress)]
    pub sample_address: u16,
    /// How long samples are, in bytes.
    #[wasm_bindgen(js_name = sampleLength)]
    pub sample_length: u16,
    /// The next byte to fetch.
    pub address: u16,
    /// The bytes still to fetch.
    pub remaining: u16,
    /// Whether the sample buffer holds a byte.
    #[wasm_bindgen(js_name = bufferFull)]
    pub buffer_full: bool,
    /// The DMC interrupt flag.
    pub irq: bool,
}

impl From<inspect::DmcState> for DmcState {
    fn from(dmc: inspect::DmcState) -> Self {
        Self {
            irq_enabled: dmc.irq_enabled,
            looping: dmc.looping,
            timer_period: dmc.timer_period,
            level: dmc.level,
            sample_address: dmc.sample_address,
            sample_length: dmc.sample_length,
            address: dmc.address,
            remaining: dmc.remaining,
            buffer_full: dmc.buffer_full,
            irq: dmc.irq,
        }
    }
}

/// The frame counter; see [`inspect::FrameCounterState`].
#[wasm_bindgen]
#[derive(Debug, Clone, Copy)]
pub struct FrameCounterState {
    /// Five steps a sequence and no IRQ, rather than four.
    #[wasm_bindgen(js_name = fiveStep)]
    pub five_step: bool,
    /// Whether its IRQ is switched off.
    #[wasm_bindgen(js_name = irqInhibit)]
    pub irq_inhibit: bool,
    /// The frame interrupt flag.
    pub irq: bool,
    /// CPU cycles since the sequence restarted.
    pub cycle: u32,
}

impl From<inspect::FrameCounterState> for FrameCounterState {
    fn from(counter: inspect::FrameCounterState) -> Self {
        Self {
            five_step: counter.five_step,
            irq_inhibit: counter.irq_inhibit,
            irq: counter.irq,
            cycle: counter.cycle,
        }
    }
}

/// The cartridge's banking logic; see [`inspect::MapperState`].
#[wasm_bindgen(getter_with_clone)]
#[derive(Debug, Clone)]
pub struct MapperState {
    /// Which kilobyte of nametable memory each of the four nametables shows
    /// now: `ciram-a` or `ciram-b` (the console's), `cart-a` or `cart-b` (a
    /// four-screen cartridge's).
    pub pages: Vec<String>,
    /// Whether the board holds /IRQ low.
    pub irq: bool,
    /// The registers' names, as NESdev gives them.
    pub names: Vec<String>,
    /// The registers' values, in the order of `names`.
    pub values: Vec<u16>,
}

impl From<inspect::MapperState> for MapperState {
    fn from(mapper: inspect::MapperState) -> Self {
        let page = |page: &NametablePage| {
            match page {
                NametablePage::CiramA => "ciram-a",
                NametablePage::CiramB => "ciram-b",
                NametablePage::CartA => "cart-a",
                NametablePage::CartB => "cart-b",
            }
            .to_owned()
        };
        Self {
            pages: mapper.pages.iter().map(page).collect(),
            irq: mapper.irq,
            names: mapper
                .registers
                .iter()
                .map(|register| register.name.to_owned())
                .collect(),
            values: mapper
                .registers
                .iter()
                .map(|register| register.value)
                .collect(),
        }
    }
}

/// A controller's shift register; see [`inspect::PadState`].
#[wasm_bindgen]
#[derive(Debug, Clone, Copy)]
pub struct PadState {
    /// The register: bit 0 is the next button the port reports.
    pub shift: u8,
    /// Whether the strobe is high.
    pub strobe: bool,
}

impl From<inspect::PadState> for PadState {
    fn from(pad: inspect::PadState) -> Self {
        Self {
            shift: pad.shift,
            strobe: pad.strobe,
        }
    }
}

/// One of the 256 opcodes, decoded.
#[wasm_bindgen(getter_with_clone)]
#[derive(Debug, Clone)]
pub struct OpcodeInfo {
    /// The mnemonic, such as `LDA`.
    pub mnemonic: String,
    /// The addressing mode as the assembler writes it, such as `zp,X`;
    /// empty for implied.
    pub mode: String,
    /// Whether it is one of the 151 documented opcodes.
    pub official: bool,
}
