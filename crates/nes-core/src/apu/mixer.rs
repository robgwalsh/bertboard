//! The APU's mixer: the channels' DACs and how their outputs combine. The
//! DACs are not linear, and channels in the same group affect each other's
//! loudness, so the mix is looked up from tables built from blargg's
//! formulas.
//!
//! Reference: <https://www.nesdev.org/wiki/APU_Mixer>

/// `pulse_out` for every sum of the two pulse levels, 0 to 30.
const PULSE: [f32; 31] = pulse_table();
/// `tnd_out` for every value of `3 * triangle + 2 * noise + dmc`, 0 to 202.
const TND: [f32; 203] = tnd_table();

const fn pulse_table() -> [f32; 31] {
    let mut table = [0.0; 31];
    let mut index = 1;
    let mut sum = 1.0;
    while index < table.len() {
        table[index] = 95.52 / (8128.0 / sum + 100.0);
        index += 1;
        sum += 1.0;
    }
    table
}

const fn tnd_table() -> [f32; 203] {
    let mut table = [0.0; 203];
    let mut index = 1;
    let mut weighted = 1.0;
    while index < table.len() {
        table[index] = 163.67 / (24329.0 / weighted + 100.0);
        index += 1;
        weighted += 1.0;
    }
    table
}

/// The mixed output, from 0.0 to about 1.0, for the channels' levels: pulses,
/// triangle and noise 0 to 15, DMC 0 to 127.
pub(super) fn mix(pulse1: u8, pulse2: u8, triangle: u8, noise: u8, dmc: u8) -> f32 {
    let pulse = usize::from(pulse1) + usize::from(pulse2);
    let tnd = 3 * usize::from(triangle) + 2 * usize::from(noise) + usize::from(dmc);
    PULSE[pulse] + TND[tnd]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn silence_is_zero() {
        assert!(mix(0, 0, 0, 0, 0).abs() < f32::EPSILON);
    }

    #[test]
    fn everything_at_full_is_about_one() {
        let full = mix(15, 15, 15, 15, 127);
        assert!((0.95..1.05).contains(&full), "{full}");
    }

    #[test]
    fn the_tables_follow_the_formulas() {
        let formula = 95.88 / (8128.0 / 15.0 + 100.0);
        assert!((mix(15, 0, 0, 0, 0) - formula).abs() < 0.001);
        // The triangle, noise and DMC table is an approximation, within 4%.
        let formula = 159.79 / (1.0 / (15.0 / 8227.0) + 100.0);
        assert!((mix(0, 0, 15, 0, 0) / formula - 1.0).abs() < 0.04);
    }
}
