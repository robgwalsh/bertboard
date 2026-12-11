//! Turning the PPU's colour indices into RGB.
//!
//! The PPU does not output RGB. It outputs an NTSC composite signal: each
//! colour is a square wave between two voltages, whose phase is the hue. The
//! palette here is computed the way a TV decodes that signal, from voltages
//! measured on real hardware, rather than copied from any captured palette.
//!
//! A colour index `$LH` has luma `L` (0-3) and hue `H` (0-15). Hue 0 is a flat
//! high voltage (grey), hues 1-12 are waves 30° apart, hue 13 is a flat low
//! voltage, and hues 14 and 15 are black.
//!
//! Reference: <https://www.nesdev.org/wiki/NTSC_video>

use std::f64::consts::PI;

/// Measured signal voltages for the low and high halves of the wave at each
/// luma level, terminated into 75 Ω.
const SIGNAL_LOW: [f64; 4] = [0.228, 0.312, 0.552, 0.880];
const SIGNAL_HIGH: [f64; 4] = [0.616, 0.840, 1.100, 1.100];
/// Voltages the TV treats as black and white.
const BLACK: f64 = 0.312;
const WHITE: f64 = 1.100;
/// Samples per colour-subcarrier cycle: the PPU's master clock runs at six
/// times the subcarrier, on both edges.
const SAMPLES: u8 = 12;

/// The 64 colours, as RGB, for colour indices `$00`–`$3F`.
#[must_use]
pub fn ntsc() -> [[u8; 3]; 64] {
    std::array::from_fn(|index| {
        let index = u8::try_from(index).unwrap_or(u8::MAX);
        decode(index)
    })
}

/// The normalised signal for one sample of colour `index`.
fn sample(index: u8, phase: u8) -> f64 {
    let hue = index & 0x0F;
    let luma = if hue > 13 { 1 } else { usize::from(index >> 4) };
    let (low, high) = (SIGNAL_LOW[luma], SIGNAL_HIGH[luma]);
    let in_phase = (hue + phase) % SAMPLES < SAMPLES / 2;
    let voltage = match hue {
        0 => high,
        13.. => low,
        _ if in_phase => high,
        _ => low,
    };
    (voltage - BLACK) / (WHITE - BLACK)
}

/// Decodes one period of a colour's wave to RGB, as an NTSC TV does: luma is
/// the average, and the two chroma components come from multiplying by the
/// subcarrier and a copy 90° out of phase.
fn decode(index: u8) -> [u8; 3] {
    let (mut y, mut u, mut v) = (0.0, 0.0, 0.0);
    for phase in 0..SAMPLES {
        let level = sample(index, phase) / f64::from(SAMPLES);
        // The +2.5 lines the decoder up with the colour burst, which the PPU
        // sends as hue 8.
        let angle = PI * (f64::from(phase) + 2.5) / 6.0;
        y += level;
        u += level * angle.sin() * 2.0;
        v += level * angle.cos() * 2.0;
    }
    [
        y + 1.139_883 * v,
        y - 0.394_642 * u - 0.580_622 * v,
        y + 2.032_062 * u,
    ]
    .map(to_byte)
}

#[expect(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    reason = "float-to-int `as` saturates, so values outside 0-255 clamp as intended"
)]
fn to_byte(channel: f64) -> u8 {
    (channel * 255.0).round() as u8
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn greys_have_equal_channels() {
        let palette = ntsc();
        for index in [0x00, 0x10, 0x20, 0x2D, 0x0F] {
            let [r, g, b] = palette[index];
            assert!(r == g && g == b, "${index:02X} = {:?}", palette[index]);
        }
        assert_eq!(palette[0x0F], [0, 0, 0]);
        assert_eq!(palette[0x20], [255, 255, 255]);
        assert_eq!(palette[0x30], [255, 255, 255]);
    }

    #[test]
    fn hues_land_where_games_expect_them() {
        let palette = ntsc();
        let [r, g, b] = palette[0x16];
        assert!(r > g && r > b, "$16 is red: {:?}", palette[0x16]);
        let [r, g, b] = palette[0x1A];
        assert!(g > r && g > b, "$1A is green: {:?}", palette[0x1A]);
        let [r, g, b] = palette[0x12];
        assert!(b > r && b > g, "$12 is blue: {:?}", palette[0x12]);
        let [r, g, b] = palette[0x28];
        assert!(r > b && g > b, "$28 is yellow: {:?}", palette[0x28]);
    }
}
