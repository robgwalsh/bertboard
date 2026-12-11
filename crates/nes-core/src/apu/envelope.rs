//! The volume envelope of the pulse and noise channels: a constant volume, or
//! a sawtooth that decays from 15 to 0 once per 1 + V quarter frames.
//!
//! Reference: <https://www.nesdev.org/wiki/APU_Envelope>

use crate::inspect::EnvelopeState;
use serde::{Deserialize, Serialize};

/// One channel's envelope generator.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub(super) struct Envelope {
    /// The V bits: the constant volume, and the divider's period.
    parameter: u8,
    constant: bool,
    /// Restart the decay at 15 at the next quarter frame.
    start: bool,
    /// Go back to 15 after reaching 0 (the same bit halts the length counter).
    looping: bool,
    divider: u8,
    decay: u8,
}

impl Envelope {
    /// Takes the low six bits of `$4000`/`$4004`/`$400C`: `--LC VVVV`.
    pub(super) fn write_control(&mut self, data: u8) {
        self.looping = data & 0x20 != 0;
        self.constant = data & 0x10 != 0;
        self.parameter = data & 0x0F;
    }

    /// Restarts the decay, as a write to the channel's length register does.
    pub(super) fn restart(&mut self) {
        self.start = true;
    }

    /// The quarter-frame clock from the frame counter.
    pub(super) fn clock(&mut self) {
        if self.start {
            self.start = false;
            self.decay = 15;
            self.divider = self.parameter;
        } else if self.divider == 0 {
            self.divider = self.parameter;
            if self.decay > 0 {
                self.decay -= 1;
            } else if self.looping {
                self.decay = 15;
            }
        } else {
            self.divider -= 1;
        }
    }

    pub(super) fn inspect(&self) -> EnvelopeState {
        EnvelopeState {
            constant: self.constant,
            looping: self.looping,
            parameter: self.parameter,
            decay: self.decay,
        }
    }

    /// The volume, 0 to 15.
    pub(super) fn volume(&self) -> u8 {
        if self.constant {
            self.parameter
        } else {
            self.decay
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn constant_volume_ignores_the_decay() {
        let mut envelope = Envelope::default();
        envelope.write_control(0x17);
        envelope.restart();
        envelope.clock();
        assert_eq!(envelope.volume(), 7);
    }

    #[test]
    fn decays_once_per_period_plus_one_clocks() {
        let mut envelope = Envelope::default();
        envelope.write_control(0x01);
        envelope.restart();
        envelope.clock();
        assert_eq!(envelope.volume(), 15);
        let levels: Vec<u8> = (0..4)
            .map(|_| {
                envelope.clock();
                envelope.volume()
            })
            .collect();
        assert_eq!(levels, [15, 14, 14, 13]);
    }

    #[test]
    fn stops_at_zero_unless_looping() {
        let mut envelope = Envelope::default();
        envelope.write_control(0x00);
        envelope.restart();
        for _ in 0..20 {
            envelope.clock();
        }
        assert_eq!(envelope.volume(), 0);
        envelope.write_control(0x20);
        envelope.clock();
        assert_eq!(envelope.volume(), 15);
    }
}
