//! The two pulse (square wave) channels.
//!
//! Reference: <https://www.nesdev.org/wiki/APU_Pulse>

use super::envelope::Envelope;
use super::length::LengthCounter;
use super::timer::Timer;
use crate::inspect::{PulseState, SweepState};
use serde::{Deserialize, Serialize};

/// The four duty cycles, as the eight steps of the waveform in play order.
const WAVEFORMS: [[u8; 8]; 4] = [
    [0, 1, 0, 0, 0, 0, 0, 0],
    [0, 1, 1, 0, 0, 0, 0, 0],
    [0, 1, 1, 1, 1, 0, 0, 0],
    [1, 0, 0, 1, 1, 1, 1, 1],
];

/// Periods below this are too high-pitched to play, and silence the channel.
const MIN_PERIOD: u16 = 8;
/// A sweep target above this silences the channel.
const MAX_PERIOD: u16 = 0x7FF;

/// Which pulse channel: their sweep units negate differently.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub(super) enum PulseChannel {
    /// Pulse 1 negates by ones' complement: `-c - 1`.
    One,
    /// Pulse 2 negates by two's complement: `-c`.
    Two,
}

/// The sweep unit, which can bend the period up or down twice a frame.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct Sweep {
    enabled: bool,
    period: u8,
    negate: bool,
    shift: u8,
    divider: u8,
    reload: bool,
}

/// One pulse channel.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct Pulse {
    channel: PulseChannel,
    duty: usize,
    step: usize,
    timer: Timer,
    pub(super) envelope: Envelope,
    pub(super) length: LengthCounter,
    sweep: Sweep,
}

impl Pulse {
    pub(super) fn new(channel: PulseChannel) -> Self {
        Self {
            channel,
            duty: 0,
            step: 0,
            timer: Timer::default(),
            envelope: Envelope::default(),
            length: LengthCounter::default(),
            sweep: Sweep::default(),
        }
    }

    /// Writes one of the channel's four registers, `$4000`–`$4003` for pulse 1
    /// or `$4004`–`$4007` for pulse 2; `register` is the address's low two bits.
    pub(super) fn write(&mut self, register: u16, data: u8) {
        match register {
            0 => {
                self.duty = usize::from(data >> 6);
                self.length.set_halted(data & 0x20 != 0);
                self.envelope.write_control(data);
            }
            1 => {
                self.sweep = Sweep {
                    enabled: data & 0x80 != 0,
                    period: (data >> 4) & 0x07,
                    negate: data & 0x08 != 0,
                    shift: data & 0x07,
                    divider: self.sweep.divider,
                    reload: true,
                };
            }
            2 => self.timer.set_period_low(data),
            _ => {
                self.timer.set_period_high(data);
                self.length.load(data >> 3);
                self.envelope.restart();
                self.step = 0;
            }
        }
    }

    pub(super) fn inspect(&self) -> PulseState {
        PulseState {
            duty: u8::try_from(self.duty).unwrap_or(u8::MAX),
            timer_period: self.timer.period,
            envelope: self.envelope.inspect(),
            length: self.length.inspect(),
            sweep: SweepState {
                enabled: self.sweep.enabled,
                period: self.sweep.period,
                negate: self.sweep.negate,
                shift: self.sweep.shift,
            },
            output: self.output(),
        }
    }

    /// One APU cycle: advances the waveform when the timer fires.
    pub(super) fn clock_timer(&mut self) {
        if self.timer.clock() {
            self.step = (self.step + 1) % 8;
        }
    }

    /// The half-frame clock: the sweep unit.
    pub(super) fn clock_sweep(&mut self) {
        let sweep = &self.sweep;
        if sweep.divider == 0 && sweep.enabled && sweep.shift > 0 && !self.is_swept_out() {
            self.timer.period = self.sweep_target();
        }
        let sweep = &mut self.sweep;
        if sweep.divider == 0 || sweep.reload {
            sweep.divider = sweep.period;
            sweep.reload = false;
        } else {
            sweep.divider -= 1;
        }
    }

    /// The period the sweep unit is heading for. Negative targets clamp to 0.
    fn sweep_target(&self) -> u16 {
        let period = self.timer.period;
        let change = period >> self.sweep.shift;
        if self.sweep.negate {
            let ones_complement = u16::from(self.channel == PulseChannel::One);
            period.saturating_sub(change + ones_complement)
        } else {
            period + change
        }
    }

    /// Whether the period is out of range, which silences the channel even
    /// when the sweep is disabled.
    fn is_swept_out(&self) -> bool {
        self.timer.period < MIN_PERIOD || self.sweep_target() > MAX_PERIOD
    }

    /// The channel's level, 0 to 15.
    pub(super) fn output(&self) -> u8 {
        if WAVEFORMS[self.duty][self.step] == 0 || !self.length.is_active() || self.is_swept_out() {
            0
        } else {
            self.envelope.volume()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A playing pulse channel at constant volume 9 with this period.
    fn playing(channel: PulseChannel, period: u16) -> Pulse {
        let mut pulse = Pulse::new(channel);
        pulse.length.set_enabled(true);
        let [low, high] = period.to_le_bytes();
        pulse.write(0, 0b1001_1001);
        pulse.write(2, low);
        pulse.write(3, 0x08 | high);
        pulse.length.end_cycle();
        pulse
    }

    #[test]
    fn plays_the_duty_cycle_one_step_per_period() {
        let mut pulse = playing(PulseChannel::One, 8);
        let mut levels = Vec::new();
        for _ in 0..8 {
            levels.push(pulse.output());
            for _ in 0..9 {
                pulse.clock_timer();
            }
        }
        assert_eq!(levels, [0, 9, 9, 9, 9, 0, 0, 0], "50% duty, volume 9");
    }

    #[test]
    fn periods_below_eight_are_silent() {
        let mut pulse = playing(PulseChannel::One, 7);
        pulse.clock_timer();
        assert_eq!(pulse.output(), 0);
    }

    #[test]
    fn the_two_channels_negate_differently() {
        for (channel, expected) in [
            (PulseChannel::One, 0x100 - 0x20 - 1),
            (PulseChannel::Two, 0x100 - 0x20),
        ] {
            let mut pulse = playing(channel, 0x100);
            pulse.write(1, 0b1000_1011); // enabled, period 0, negate, shift 3
            pulse.clock_sweep();
            assert_eq!(pulse.timer.period, expected, "{channel:?}");
        }
    }

    #[test]
    fn a_target_above_7ff_silences_even_without_sweeping() {
        let mut pulse = playing(PulseChannel::Two, 0x700);
        pulse.write(1, 0x01); // disabled, shift 1: target 0xA80
        pulse.clock_timer();
        pulse.clock_timer();
        assert_eq!(pulse.output(), 0);
        pulse.write(1, 0x09); // negate: target 0x380
        assert_eq!(pulse.output(), 9);
    }
}
