//! The noise channel: a 15-bit linear feedback shift register clocked at one
//! of 16 rates, through an envelope.
//!
//! Reference: <https://www.nesdev.org/wiki/APU_Noise>

use super::envelope::Envelope;
use super::length::LengthCounter;
use super::timer::Timer;
use crate::inspect::NoiseState;
use serde::{Deserialize, Serialize};

/// The NTSC timer periods, in APU cycles (half the CPU cycles in the wiki's table).
const PERIODS: [u16; 16] = [
    2, 4, 8, 16, 32, 48, 64, 80, 101, 127, 190, 254, 381, 508, 1017, 2034,
];

/// The noise channel.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct Noise {
    timer: Timer,
    /// Short mode: feedback from bit 6 rather than bit 1, for a 93- or
    /// 31-step metallic loop.
    short: bool,
    shift: u16,
    pub(super) envelope: Envelope,
    pub(super) length: LengthCounter,
}

impl Default for Noise {
    fn default() -> Self {
        Self {
            timer: Timer::default(),
            short: false,
            // The shift register powers up holding 1.
            shift: 1,
            envelope: Envelope::default(),
            length: LengthCounter::default(),
        }
    }
}

impl Noise {
    /// Writes `$400C`–`$400F`; `register` is the address's low two bits.
    pub(super) fn write(&mut self, register: u16, data: u8) {
        match register {
            0 => {
                self.length.set_halted(data & 0x20 != 0);
                self.envelope.write_control(data);
            }
            1 => {}
            2 => {
                self.short = data & 0x80 != 0;
                // The timer counts period - 1 down to 0, so it fires every period.
                self.timer.period = PERIODS[usize::from(data & 0x0F)] - 1;
            }
            _ => {
                self.length.load(data >> 3);
                self.envelope.restart();
            }
        }
    }

    pub(super) fn inspect(&self) -> NoiseState {
        NoiseState {
            timer_period: self.timer.period,
            short: self.short,
            shift: self.shift,
            envelope: self.envelope.inspect(),
            length: self.length.inspect(),
            output: self.output(),
        }
    }

    /// One APU cycle: shifts the register when the timer fires.
    pub(super) fn clock_timer(&mut self) {
        if self.timer.clock() {
            let tap = if self.short { 6 } else { 1 };
            let feedback = (self.shift ^ (self.shift >> tap)) & 1;
            self.shift = (self.shift >> 1) | (feedback << 14);
        }
    }

    /// The channel's level, 0 to 15.
    pub(super) fn output(&self) -> u8 {
        if self.shift & 1 != 0 || !self.length.is_active() {
            0
        } else {
            self.envelope.volume()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// How many shifts until the register comes back to where it started.
    fn sequence_length(short: bool) -> usize {
        let mut noise = Noise::default();
        noise.write(2, if short { 0x80 } else { 0x00 });
        let start = noise.shift;
        (1..=40_000)
            .find(|_| {
                for _ in 0..2 {
                    noise.clock_timer();
                }
                noise.shift == start
            })
            .unwrap_or(0)
    }

    #[test]
    fn long_mode_repeats_every_32767_steps() {
        assert_eq!(sequence_length(false), 32_767);
    }

    #[test]
    fn short_mode_from_power_up_repeats_every_93_steps() {
        assert_eq!(sequence_length(true), 93);
    }
}
