//! Turning the APU's output, one level per CPU cycle, into audio samples.
//!
//! The APU changes its output up to 1.79 million times a second; a sound card
//! plays tens of thousands of samples a second. [`Resampler`] averages the
//! levels over each sample period (a box filter, which also keeps most
//! ultrasonic content out), then applies the two filters the NES's audio
//! circuit puts after the DACs: a high-pass at 90 Hz, which removes the DC
//! offset, and a low-pass at 14 kHz.
//!
//! References:
//! - <https://www.nesdev.org/wiki/APU_Mixer>
//! - <https://www.nesdev.org/wiki/Cycle_reference_chart>

use std::f64::consts::TAU;
use std::num::NonZeroU32;

/// The NTSC CPU clock: the 236.25/11 MHz master clock divided by 12.
pub const CPU_CLOCK_HZ: f64 = 236.25e6 / 11.0 / 12.0;

const HIGH_PASS_HZ: f64 = 90.0;
const LOW_PASS_HZ: f64 = 14_000.0;
/// How far [`Resampler::set_rate_scale`] may stretch the output.
const MAX_RATE_SCALE: f64 = 0.02;

/// Averages per-cycle levels into samples at a fixed rate and filters them.
#[derive(Debug, Clone)]
pub struct Resampler {
    sample_rate: f64,
    cycles_per_sample: f64,
    /// Cycles since the last sample was made.
    elapsed: f64,
    sum: f32,
    count: u16,
    high_pass: HighPass,
    low_pass: LowPass,
    samples: Vec<f32>,
}

impl Resampler {
    /// Makes `sample_rate` samples per second of emulated time.
    #[must_use]
    pub fn new(sample_rate: NonZeroU32) -> Self {
        let sample_rate = f64::from(sample_rate.get());
        Self {
            sample_rate,
            cycles_per_sample: CPU_CLOCK_HZ / sample_rate,
            elapsed: 0.0,
            sum: 0.0,
            count: 0,
            high_pass: HighPass::new(HIGH_PASS_HZ, sample_rate),
            low_pass: LowPass::new(LOW_PASS_HZ, sample_rate),
            samples: Vec::new(),
        }
    }

    /// Makes `scale` times as many samples per second, within 2% either way.
    ///
    /// A player whose display and sound card run on different clocks uses
    /// this to keep its queue of samples from running dry or overflowing.
    pub fn set_rate_scale(&mut self, scale: f64) {
        let scale = scale.clamp(1.0 - MAX_RATE_SCALE, 1.0 + MAX_RATE_SCALE);
        self.cycles_per_sample = CPU_CLOCK_HZ / (self.sample_rate * scale);
    }

    /// Takes the APU's level for one CPU cycle.
    pub(crate) fn push(&mut self, level: f32) {
        self.sum += level;
        self.count += 1;
        self.elapsed += 1.0;
        if self.elapsed >= self.cycles_per_sample {
            self.elapsed -= self.cycles_per_sample;
            let average = self.sum / f32::from(self.count);
            self.sum = 0.0;
            self.count = 0;
            let sample = self.low_pass.apply(self.high_pass.apply(average));
            self.samples.push(sample);
        }
    }

    /// The samples made since the last [`clear`](Self::clear), oldest first,
    /// centred on 0.0 and within about ±1.0.
    #[must_use]
    pub fn samples(&self) -> &[f32] {
        &self.samples
    }

    /// Forgets the samples made so far.
    pub fn clear(&mut self) {
        self.samples.clear();
    }
}

/// A first-order high-pass filter.
#[derive(Debug, Clone)]
struct HighPass {
    alpha: f32,
    previous_input: f32,
    previous_output: f32,
}

impl HighPass {
    fn new(cutoff_hz: f64, sample_rate: f64) -> Self {
        let rc = 1.0 / (TAU * cutoff_hz);
        let dt = 1.0 / sample_rate;
        Self {
            alpha: to_f32(rc / (rc + dt)),
            previous_input: 0.0,
            previous_output: 0.0,
        }
    }

    fn apply(&mut self, input: f32) -> f32 {
        let output = self.alpha * (self.previous_output + input - self.previous_input);
        self.previous_input = input;
        self.previous_output = output;
        output
    }
}

/// A first-order low-pass filter.
#[derive(Debug, Clone)]
struct LowPass {
    alpha: f32,
    previous_output: f32,
}

impl LowPass {
    fn new(cutoff_hz: f64, sample_rate: f64) -> Self {
        let rc = 1.0 / (TAU * cutoff_hz);
        let dt = 1.0 / sample_rate;
        Self {
            alpha: to_f32(dt / (rc + dt)),
            previous_output: 0.0,
        }
    }

    fn apply(&mut self, input: f32) -> f32 {
        self.previous_output += self.alpha * (input - self.previous_output);
        self.previous_output
    }
}

/// A filter coefficient, which is between 0 and 1.
#[expect(
    clippy::cast_possible_truncation,
    reason = "coefficients lie in 0..1, where f32 keeps ample precision"
)]
fn to_f32(coefficient: f64) -> f32 {
    coefficient as f32
}

#[cfg(test)]
mod tests {
    use super::*;

    fn resampler() -> Resampler {
        Resampler::new(NonZeroU32::new(48_000).unwrap())
    }

    /// Pushes one second of a square wave at `hz`, between 0 and `level`.
    fn square(resampler: &mut Resampler, hz: f64, level: f32) {
        let half_period = CPU_CLOCK_HZ / hz / 2.0;
        let mut phase = 0.0;
        let mut high = false;
        for _ in 0..1_789_773 {
            resampler.push(if high { level } else { 0.0 });
            phase += 1.0;
            if phase >= half_period {
                phase -= half_period;
                high = !high;
            }
        }
    }

    #[test]
    fn one_second_makes_one_second_of_samples() {
        let mut resampler = resampler();
        square(&mut resampler, 440.0, 0.5);
        assert!((47_999..=48_001).contains(&resampler.samples().len()));
    }

    #[test]
    fn the_rate_scale_stretches_the_output() {
        let mut resampler = resampler();
        resampler.set_rate_scale(1.01);
        square(&mut resampler, 440.0, 0.5);
        assert!((48_479..=48_481).contains(&resampler.samples().len()));
        resampler.clear();
        assert_eq!(resampler.samples(), []);
    }

    #[test]
    fn the_output_is_centred_on_zero() {
        let mut resampler = resampler();
        square(&mut resampler, 440.0, 0.5);
        let tail = &resampler.samples()[24_000..];
        let mean = tail.iter().sum::<f32>() / 24_000.0;
        assert!(mean.abs() < 0.01, "mean {mean}");
        let peak = tail.iter().copied().fold(0.0, f32::max);
        // About half the step, plus the overshoot of the high-pass at each edge.
        assert!((0.25..0.35).contains(&peak), "peak {peak}");
    }
}
