//! The divider that sets a channel's pitch.
//!
//! Reference: <https://www.nesdev.org/wiki/APU#Glossary>

use serde::{Deserialize, Serialize};

/// A down-counter that reloads from `period` and fires on each reload, so it
/// fires once every `period + 1` clocks.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub(super) struct Timer {
    pub(super) period: u16,
    counter: u16,
}

impl Timer {
    /// A timer that fires every `period + 1` clocks, starting with the first.
    pub(super) const fn with_period(period: u16) -> Self {
        Self { period, counter: 0 }
    }

    /// Sets the low eight bits of the period.
    pub(super) fn set_period_low(&mut self, low: u8) {
        let [_, high] = self.period.to_le_bytes();
        self.period = u16::from_le_bytes([low, high]);
    }

    /// Sets the high three bits of the period.
    pub(super) fn set_period_high(&mut self, high: u8) {
        let [low, _] = self.period.to_le_bytes();
        self.period = u16::from_le_bytes([low, high & 0x07]);
    }

    /// Counts once. Returns whether the timer fired.
    pub(super) fn clock(&mut self) -> bool {
        if self.counter == 0 {
            self.counter = self.period;
            true
        } else {
            self.counter -= 1;
            false
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fires_every_period_plus_one_clocks() {
        let mut timer = Timer::with_period(2);
        let fired: Vec<bool> = (0..7).map(|_| timer.clock()).collect();
        assert_eq!(fired, [true, false, false, true, false, false, true]);
    }

    #[test]
    fn period_is_eleven_bits_from_two_registers() {
        let mut timer = Timer::default();
        timer.set_period_low(0x34);
        timer.set_period_high(0xFA);
        assert_eq!(timer.period, 0x234);
    }
}
