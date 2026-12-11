//! Names for CPU addresses: the memory-mapped I/O registers, which a trace
//! can name even for a program with no debug information, and the program's
//! own labels when it has some.
//!
//! The names are the ones the wiki at nesdev.org uses:
//! - <https://www.nesdev.org/wiki/PPU_registers>
//! - <https://www.nesdev.org/wiki/2A03>

use crate::{DebugInfo, Place};

const PPU_REGISTERS: [&str; 8] = [
    "PPUCTRL",
    "PPUMASK",
    "PPUSTATUS",
    "OAMADDR",
    "OAMDATA",
    "PPUSCROLL",
    "PPUADDR",
    "PPUDATA",
];

/// `$4000`–`$4017`, in order. `$4009` and `$400D` are unused.
const APU_AND_IO_REGISTERS: [Option<&str>; 0x18] = [
    Some("SQ1_VOL"),
    Some("SQ1_SWEEP"),
    Some("SQ1_LO"),
    Some("SQ1_HI"),
    Some("SQ2_VOL"),
    Some("SQ2_SWEEP"),
    Some("SQ2_LO"),
    Some("SQ2_HI"),
    Some("TRI_LINEAR"),
    None,
    Some("TRI_LO"),
    Some("TRI_HI"),
    Some("NOISE_VOL"),
    None,
    Some("NOISE_LO"),
    Some("NOISE_HI"),
    Some("DMC_FREQ"),
    Some("DMC_RAW"),
    Some("DMC_START"),
    Some("DMC_LEN"),
    Some("OAMDMA"),
    Some("SND_CHN"),
    Some("JOY1"),
    Some("JOY2"),
];

/// The name of the I/O register at `addr`, if one is there. The PPU's eight
/// registers repeat every 8 bytes up to `$3FFF`, and each mirror gets the
/// same name.
#[must_use]
pub fn io_register_name(addr: u16) -> Option<&'static str> {
    match addr {
        0x2000..=0x3FFF => PPU_REGISTERS.get(usize::from(addr & 0x07)).copied(),
        0x4000..=0x4017 => APU_AND_IO_REGISTERS
            .get(usize::from(addr - 0x4000))
            .copied()
            .flatten(),
        _ => None,
    }
}

/// A name for the byte at `place`: the I/O register there, or else the
/// program's label for it from `debug_info`, as in `nmi+17`.
#[must_use]
pub fn place_name(place: Place, debug_info: Option<&DebugInfo>) -> Option<String> {
    let register = match place {
        Place::Cpu(addr) => io_register_name(addr),
        Place::Rom(_) => None,
    };
    register
        .map(str::to_owned)
        .or_else(|| Some(debug_info?.label(place)?.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_registers_and_their_mirrors() {
        assert_eq!(io_register_name(0x2002), Some("PPUSTATUS"));
        assert_eq!(io_register_name(0x3FFF), Some("PPUDATA"));
        assert_eq!(io_register_name(0x4014), Some("OAMDMA"));
        assert_eq!(io_register_name(0x4017), Some("JOY2"));
    }

    #[test]
    fn prefers_register_names_to_labels() {
        let info = DebugInfo::parse(
            "version	major=2,minor=0
seg	id=0,name=\"CODE\",start=0x008000,size=0x0010,type=ro,ooffs=16
sym	id=0,name=\"reset\",val=0x8000,seg=0,type=lab
",
        )
        .unwrap();
        assert_eq!(
            place_name(Place::Rom(2), Some(&info)).as_deref(),
            Some("reset+2")
        );
        assert_eq!(
            place_name(Place::Cpu(0x2007), Some(&info)).as_deref(),
            Some("PPUDATA")
        );
        assert_eq!(place_name(Place::Rom(2), None), None);
    }

    #[test]
    fn leaves_other_addresses_unnamed() {
        assert_eq!(io_register_name(0x1FFF), None);
        assert_eq!(io_register_name(0x4009), None);
        assert_eq!(io_register_name(0x4018), None);
        assert_eq!(io_register_name(0x8000), None);
    }
}
