//! The triangle channel: a fixed-volume 32-step triangle wave, timed by the
//! CPU clock rather than the APU clock, with a linear counter for fine
//! control of note length.
//!
//! Reference: <https://www.nesdev.org/wiki/APU_Triangle>

use super::length::LengthCounter;
use super::timer::Timer;
use crate::inspect::TriangleState;
use serde::{Deserialize, Serialize};

/// The waveform: down from 15 to 0, then back up.
const WAVEFORM: [u8; 32] = [
    15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0, //
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15,
];

/// The triangle channel.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub(super) struct Triangle {
    step: usize,
    timer: Timer,
    pub(super) length: LengthCounter,
    /// The control flag, which is also the length counter's halt flag.
    control: bool,
    linear_reload_value: u8,
    linear_counter: u8,
    linear_reload: bool,
}

impl Triangle {
    /// Writes `$4008`–`$400B`; `register` is the address's low two bits.
    pub(super) fn write(&mut self, register: u16, data: u8) {
        match register {
            0 => {
                self.control = data & 0x80 != 0;
                self.length.set_halted(self.control);
                self.linear_reload_value = data & 0x7F;
            }
            1 => {}
            2 => self.timer.set_period_low(data),
            _ => {
                self.timer.set_period_high(data);
                self.length.load(data >> 3);
                self.linear_reload = true;
            }
        }
    }

    pub(super) fn inspect(&self) -> TriangleState {
        TriangleState {
            timer_period: self.timer.period,
            length: self.length.inspect(),
            control: self.control,
            linear_reload: self.linear_reload_value,
            linear_counter: self.linear_counter,
            output: self.output(),
        }
    }

    /// One CPU cycle: steps the waveform when the timer fires, while both
    /// counters are running.
    pub(super) fn clock_timer(&mut self) {
        if self.timer.clock() && self.linear_counter > 0 && self.length.is_active() {
            self.step = (self.step + 1) % WAVEFORM.len();
        }
    }

    /// The quarter-frame clock: the linear counter.
    pub(super) fn clock_linear(&mut self) {
        if self.linear_reload {
            self.linear_counter = self.linear_reload_value;
        } else {
            self.linear_counter = self.linear_counter.saturating_sub(1);
        }
        if !self.control {
            self.linear_reload = false;
        }
    }

    /// The channel's level, 0 to 15. A stopped triangle holds its last step.
    pub(super) fn output(&self) -> u8 {
        WAVEFORM[self.step]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn playing() -> Triangle {
        let mut triangle = Triangle::default();
        triangle.length.set_enabled(true);
        triangle.write(0, 0x7F);
        triangle.write(2, 0);
        triangle.write(3, 0x08);
        triangle.length.end_cycle();
        triangle.clock_linear();
        triangle
    }

    #[test]
    fn steps_down_then_up() {
        let mut triangle = playing();
        let levels: Vec<u8> = (0..18)
            .map(|_| {
                triangle.clock_timer();
                triangle.output()
            })
            .collect();
        assert_eq!(levels[..3], [14, 13, 12]);
        assert_eq!(levels[14..], [0, 0, 1, 2]);
    }

    #[test]
    fn halts_when_the_linear_counter_runs_out() {
        let mut triangle = playing();
        triangle.write(0, 0x01);
        triangle.write(3, 0x08);
        triangle.length.end_cycle();
        triangle.clock_linear();
        triangle.clock_linear();
        let held = triangle.output();
        triangle.clock_timer();
        assert_eq!(triangle.output(), held);
    }
}
