//! The audio half of the 2A03: two pulse channels, a triangle, noise and the
//! delta modulation channel (DMC), mixed into one signal.
//!
//! The APU sits on the board and runs one tick per CPU cycle, after the
//! cycle's bus access. The pulse, noise and DMC timers count APU cycles (every
//! other CPU cycle, on the put half); the triangle's timer and the frame
//! counter count CPU cycles.
//!
//! | Address         | Register                                          |
//! |-----------------|---------------------------------------------------|
//! | `$4000`–`$4003` | Pulse 1                                           |
//! | `$4004`–`$4007` | Pulse 2                                           |
//! | `$4008`–`$400B` | Triangle                                          |
//! | `$400C`–`$400F` | Noise                                             |
//! | `$4010`–`$4013` | DMC                                               |
//! | `$4015`         | Channel enables (write); status and IRQs (read)   |
//! | `$4017`         | Frame counter (write; reads go to controller 2)   |
//!
//! References:
//! - <https://www.nesdev.org/wiki/APU>
//! - <https://www.nesdev.org/wiki/APU_registers>

mod dmc;
mod envelope;
mod frame_counter;
mod length;
mod mixer;
mod noise;
mod pulse;
mod timer;
mod triangle;

use crate::inspect::ApuState;
use dmc::Dmc;
use frame_counter::FrameCounter;
use noise::Noise;
use pulse::{Pulse, PulseChannel};
use serde::{Deserialize, Serialize};
use triangle::Triangle;

/// `$4015`: the channel enables, and the status read.
pub(crate) const STATUS: u16 = 0x4015;
/// `$4017` when written: the frame counter.
pub(crate) const FRAME_COUNTER: u16 = 0x4017;

/// The APU.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub(crate) struct Apu {
    pulse1: Pulse,
    pulse2: Pulse,
    triangle: Triangle,
    noise: Noise,
    dmc: Dmc,
    frame_counter: FrameCounter,
    /// The /IRQ output, which follows the interrupt flags a cycle late.
    irq_line: bool,
    /// CPU cycles completed: the number of the cycle in progress.
    cycle: u64,
}

impl Apu {
    pub(crate) fn new() -> Self {
        Self {
            pulse1: Pulse::new(PulseChannel::One),
            pulse2: Pulse::new(PulseChannel::Two),
            triangle: Triangle::default(),
            noise: Noise::default(),
            dmc: Dmc::default(),
            frame_counter: FrameCounter::default(),
            irq_line: false,
            cycle: 0,
        }
    }

    /// The reset button: as at power-on, `$4015` is cleared, silencing every
    /// channel and its interrupt, and the frame counter starts its sequence
    /// again, in the mode last written to `$4017`. The channels' own
    /// registers keep their values.
    pub(crate) fn reset(&mut self) {
        self.write_register(STATUS, 0);
        self.frame_counter.reset();
        self.irq_line = false;
    }

    /// Writes a register in `$4000`–`$4013`, [`STATUS`] or [`FRAME_COUNTER`].
    /// Other addresses are ignored.
    pub(crate) fn write_register(&mut self, addr: u16, data: u8) {
        let register = addr & 0x03;
        match addr {
            0x4000..=0x4003 => self.pulse1.write(register, data),
            0x4004..=0x4007 => self.pulse2.write(register, data),
            0x4008..=0x400B => self.triangle.write(register, data),
            0x400C..=0x400F => self.noise.write(register, data),
            0x4010..=0x4013 => self.dmc.write(register, data),
            STATUS => {
                self.pulse1.length.set_enabled(data & 0x01 != 0);
                self.pulse2.length.set_enabled(data & 0x02 != 0);
                self.triangle.length.set_enabled(data & 0x04 != 0);
                self.noise.length.set_enabled(data & 0x08 != 0);
                self.dmc.set_enabled(data & 0x10 != 0, self.cycle);
            }
            FRAME_COUNTER => self.frame_counter.write(data, self.cycle),
            _ => {}
        }
    }

    /// Reads [`STATUS`]: `IF-D NT21`, the DMC and frame interrupts, whether
    /// the DMC has bytes left and whether each length counter is running.
    /// Bit 5 is not driven. Reading clears the frame interrupt, at the end of
    /// the next put cycle.
    pub(crate) fn read_status(&mut self) -> u8 {
        let bits = [
            self.pulse1.length.is_active(),
            self.pulse2.length.is_active(),
            self.triangle.length.is_active(),
            self.noise.length.is_active(),
            self.dmc.is_active(),
            false,
            self.frame_counter.irq,
            self.dmc.irq,
        ];
        self.frame_counter.acknowledge();
        bits.iter()
            .enumerate()
            .fold(0, |status, (bit, &set)| status | (u8::from(set) << bit))
    }

    /// Runs the APU for one CPU cycle.
    pub(crate) fn tick(&mut self) {
        // The CPU sees a flag on /IRQ the cycle after it is set (blargg's
        // 08.irq_timing), though a $4015 read sees it at once.
        self.irq_line = self.frame_counter.asserts_irq() || self.dmc.irq;
        let put = !self.cycle.is_multiple_of(2);
        let clocks = self.frame_counter.tick(put);
        if clocks.quarter {
            self.pulse1.envelope.clock();
            self.pulse2.envelope.clock();
            self.noise.envelope.clock();
            self.triangle.clock_linear();
        }
        if clocks.half {
            self.pulse1.length.clock();
            self.pulse2.length.clock();
            self.triangle.length.clock();
            self.noise.length.clock();
            self.pulse1.clock_sweep();
            self.pulse2.clock_sweep();
        }
        self.pulse1.length.end_cycle();
        self.pulse2.length.end_cycle();
        self.triangle.length.end_cycle();
        self.noise.length.end_cycle();

        self.triangle.clock_timer();
        if put {
            self.pulse1.clock_timer();
            self.pulse2.clock_timer();
            self.noise.clock_timer();
        } else {
            self.dmc.clock_timer(self.cycle);
        }
        self.cycle += 1;
    }

    /// Whether the CPU cycle in progress is a put cycle, the second half of
    /// an APU cycle (the first, cycle 0, is a get cycle).
    pub(crate) fn is_put_cycle(&self) -> bool {
        !self.cycle.is_multiple_of(2)
    }

    /// The channels and frame counter, for tools that show them.
    pub(crate) fn inspect(&self) -> ApuState {
        ApuState {
            pulse: [self.pulse1.inspect(), self.pulse2.inspect()],
            triangle: self.triangle.inspect(),
            noise: self.noise.inspect(),
            dmc: self.dmc.inspect(),
            frame_counter: self.frame_counter.inspect(),
        }
    }

    /// Whether the APU is asserting /IRQ: the frame or DMC interrupt.
    pub(crate) fn irq(&self) -> bool {
        self.irq_line
    }

    /// The address of the sample byte the DMC wants fetched, if it wants one
    /// on the cycle about to run.
    pub(crate) fn dmc_dma_request(&self) -> Option<u16> {
        self.dmc.dma_request(self.cycle)
    }

    /// Hands the DMC the sample byte that DMA fetched.
    pub(crate) fn dmc_dma_complete(&mut self, data: u8) {
        self.dmc.complete_dma(data, self.cycle);
    }

    /// The mixed output, from 0.0 to about 1.0.
    pub(crate) fn output(&self) -> f32 {
        mixer::mix(
            self.pulse1.output(),
            self.pulse2.output(),
            self.triangle.output(),
            self.noise.output(),
            self.dmc.output(),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(apu: &mut Apu, cycles: u32) {
        for _ in 0..cycles {
            apu.tick();
        }
    }

    #[test]
    fn status_reports_running_length_counters() {
        let mut apu = Apu::new();
        apu.write_register(STATUS, 0x05);
        apu.write_register(0x4003, 0x08);
        apu.write_register(0x4007, 0x08);
        apu.write_register(0x400B, 0x08);
        apu.tick();
        assert_eq!(apu.read_status() & 0x0F, 0x05, "pulse 2 is disabled");
    }

    #[test]
    fn frame_interrupt_is_raised_and_cleared_by_reading_status() {
        let mut apu = Apu::new();
        apu.write_register(FRAME_COUNTER, 0x00);
        run(&mut apu, 30_000);
        assert!(apu.irq());
        assert_eq!(apu.read_status() & 0x40, 0x40);
        run(&mut apu, 3);
        assert!(!apu.irq());
    }

    #[test]
    fn a_constant_pulse_moves_the_output() {
        let mut apu = Apu::new();
        apu.write_register(STATUS, 0x01);
        apu.write_register(0x4000, 0xBF); // 50% duty, constant volume 15
        apu.write_register(0x4002, 0xFD);
        apu.write_register(0x4003, 0x08);
        let mut levels = Vec::new();
        for _ in 0..10_000 {
            apu.tick();
            levels.push(apu.output());
        }
        // The idle triangle holds a level too, so the low half is not zero.
        let max = levels.iter().copied().fold(f32::MIN, f32::max);
        let min = levels.iter().copied().fold(f32::MAX, f32::min);
        assert!(max - min > 0.1, "{min} to {max}");
    }

    #[test]
    fn the_dmc_asks_for_its_first_byte_after_being_enabled() {
        let mut apu = Apu::new();
        apu.write_register(0x4012, 0x01);
        apu.write_register(STATUS, 0x10);
        assert_eq!(apu.dmc_dma_request(), None);
        run(&mut apu, 4);
        assert_eq!(apu.dmc_dma_request(), Some(0xC040));
        apu.dmc_dma_complete(0x00);
        assert_eq!(apu.dmc_dma_request(), None);
    }
}
