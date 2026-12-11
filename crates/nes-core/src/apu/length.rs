//! The length counter of the pulse, triangle and noise channels: a countdown,
//! clocked twice a frame, that silences the channel when it runs out.
//!
//! Writes that land on the same cycle as a half-frame clock behave as if they
//! came just after it: a new halt flag does not affect that clock, and a
//! reload is ignored if the clock decremented a counter that was not zero.
//! blargg's `len_halt_timing` and `len_reload_timing` tests check both.
//!
//! Reference: <https://www.nesdev.org/wiki/APU_Length_Counter>

use crate::inspect::LengthState;
use serde::{Deserialize, Serialize};

/// The lengths that the top five bits of a channel's length register select.
const LENGTHS: [u8; 32] = [
    10, 254, 20, 2, 40, 4, 80, 6, 160, 8, 60, 10, 14, 12, 26, 14, //
    12, 16, 24, 18, 48, 20, 96, 22, 192, 24, 72, 26, 16, 28, 32, 30,
];

/// One channel's length counter.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub(super) struct LengthCounter {
    enabled: bool,
    halted: bool,
    count: u8,
    /// A halt flag written this cycle, applied after any clock.
    pending_halt: Option<bool>,
    /// A length loaded this cycle, applied after any clock.
    pending_load: Option<u8>,
    /// Whether this cycle's clock decremented the counter.
    clocked: bool,
}

impl LengthCounter {
    /// Sets the halt flag (which is also the envelope's loop flag, or the
    /// triangle's linear counter control flag).
    pub(super) fn set_halted(&mut self, halted: bool) {
        self.pending_halt = Some(halted);
    }

    /// Loads the length at `index` (the top five bits of the length
    /// register), if the channel is enabled.
    pub(super) fn load(&mut self, index: u8) {
        if self.enabled {
            self.pending_load = Some(LENGTHS[usize::from(index & 0x1F)]);
        }
    }

    /// Enables or disables the channel from `$4015`. Disabling clears the count.
    pub(super) fn set_enabled(&mut self, enabled: bool) {
        self.enabled = enabled;
        if !enabled {
            self.count = 0;
            self.pending_load = None;
        }
    }

    /// The half-frame clock from the frame counter.
    pub(super) fn clock(&mut self) {
        if !self.halted && self.count > 0 {
            self.count -= 1;
            self.clocked = true;
        }
    }

    /// Applies this cycle's writes, after the frame counter has run.
    pub(super) fn end_cycle(&mut self) {
        if let Some(halted) = self.pending_halt.take() {
            self.halted = halted;
        }
        if let Some(count) = self.pending_load.take()
            && !self.clocked
        {
            self.count = count;
        }
        self.clocked = false;
    }

    pub(super) fn inspect(&self) -> LengthState {
        LengthState {
            enabled: self.enabled,
            halted: self.halted,
            count: self.count,
        }
    }

    /// Whether the channel may sound: the count has not run out.
    pub(super) fn is_active(&self) -> bool {
        self.count > 0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn loaded(index: u8) -> LengthCounter {
        let mut length = LengthCounter::default();
        length.set_enabled(true);
        length.load(index);
        length.end_cycle();
        length
    }

    #[test]
    fn counts_down_to_silence() {
        let mut length = loaded(0x03);
        for _ in 0..2 {
            assert!(length.is_active());
            length.clock();
            length.end_cycle();
        }
        assert!(!length.is_active());
    }

    #[test]
    fn halt_stops_the_count() {
        let mut length = loaded(0x03);
        length.set_halted(true);
        length.end_cycle();
        length.clock();
        length.clock();
        assert!(length.is_active());
    }

    #[test]
    fn disabled_channels_cannot_load() {
        let mut length = loaded(0x01);
        length.set_enabled(false);
        assert!(!length.is_active());
        length.load(0x01);
        length.end_cycle();
        assert!(!length.is_active());
    }

    #[test]
    fn a_reload_during_a_clock_of_a_running_counter_is_ignored() {
        let mut length = loaded(0x03);
        length.load(0x01);
        length.clock();
        length.end_cycle();
        length.clock();
        length.end_cycle();
        assert!(!length.is_active(), "still counting from 2, not 254");
    }

    #[test]
    fn a_halt_written_during_a_clock_applies_after_it() {
        let mut length = loaded(0x03);
        length.set_halted(true);
        length.clock();
        length.end_cycle();
        length.clock();
        length.end_cycle();
        assert!(length.is_active(), "one count used, then halted");
    }
}
