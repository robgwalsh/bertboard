//! Writing audio as a WAV file: 16-bit PCM, one channel.
//!
//! Reference: <http://soundfile.sapp.org/doc/WaveFormat/>

use std::io::{self, Write};

const BYTES_PER_SAMPLE: u16 = 2;
const CHANNELS: u16 = 1;
/// The format tag for uncompressed PCM.
const PCM: u16 = 1;

/// Writes `samples`, which lie in -1.0 to 1.0 (louder ones are clipped), as a
/// WAV file at `sample_rate`.
///
/// # Errors
///
/// Returns any error from `out`, or an `InvalidInput` error if the samples
/// would not fit in one WAV file (4 GiB).
pub(crate) fn write(mut out: impl Write, sample_rate: u32, samples: &[f32]) -> io::Result<()> {
    let too_long = || {
        io::Error::new(
            io::ErrorKind::InvalidInput,
            "too many samples for one WAV file",
        )
    };
    let data_len = u32::try_from(samples.len())
        .ok()
        .and_then(|len| len.checked_mul(u32::from(BYTES_PER_SAMPLE)))
        .ok_or_else(too_long)?;
    let riff_len = data_len.checked_add(36).ok_or_else(too_long)?;
    let block_align = CHANNELS * BYTES_PER_SAMPLE;

    out.write_all(b"RIFF")?;
    out.write_all(&riff_len.to_le_bytes())?;
    out.write_all(b"WAVEfmt ")?;
    out.write_all(&16u32.to_le_bytes())?;
    out.write_all(&PCM.to_le_bytes())?;
    out.write_all(&CHANNELS.to_le_bytes())?;
    out.write_all(&sample_rate.to_le_bytes())?;
    out.write_all(&(sample_rate * u32::from(block_align)).to_le_bytes())?;
    out.write_all(&block_align.to_le_bytes())?;
    out.write_all(&(BYTES_PER_SAMPLE * 8).to_le_bytes())?;
    out.write_all(b"data")?;
    out.write_all(&data_len.to_le_bytes())?;
    for &sample in samples {
        out.write_all(&to_pcm(sample).to_le_bytes())?;
    }
    Ok(())
}

#[expect(
    clippy::cast_possible_truncation,
    reason = "the value is clamped to the range of i16 first"
)]
fn to_pcm(sample: f32) -> i16 {
    (sample.clamp(-1.0, 1.0) * f32::from(i16::MAX)).round() as i16
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_a_canonical_header_and_clipped_samples() {
        let mut out = Vec::new();
        write(&mut out, 48_000, &[0.0, 1.0, -2.0]).unwrap();
        assert_eq!(out.len(), 44 + 6);
        assert_eq!(&out[..4], b"RIFF");
        assert_eq!(out[4..8], 42u32.to_le_bytes());
        assert_eq!(&out[8..16], b"WAVEfmt ");
        assert_eq!(out[24..28], 48_000u32.to_le_bytes());
        assert_eq!(out[28..32], 96_000u32.to_le_bytes(), "bytes per second");
        assert_eq!(out[34..36], 16u16.to_le_bytes(), "bits per sample");
        assert_eq!(&out[36..40], b"data");
        assert_eq!(out[40..44], 6u32.to_le_bytes());
        assert_eq!(out[44..], [0, 0, 0xFF, 0x7F, 0x01, 0x80]);
    }
}
