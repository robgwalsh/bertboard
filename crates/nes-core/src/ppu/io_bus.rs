//! The PPU's I/O bus: the data lines between the CPU and the PPU's registers.
//!
//! The lines hold the last value driven onto them, so reading a write-only
//! register, or the undriven bits of `$2002` or a palette byte, gives that
//! value back. Each bit is a capacitor: a bit refreshed with a 1 leaks away to
//! 0 if nothing refreshes it for about 600 ms. Only the bits a register
//! access drives are refreshed: every bit of a write, of a `$2004` read and of
//! a `$2007` read of VRAM, the top three of a `$2002` read and the low six of
//! a palette read.
//!
//! Reference: <https://www.nesdev.org/wiki/PPU_registers#Ports> (open bus and
//! decay), and blargg's `ppu_open_bus` test.

use serde::{Deserialize, Serialize};

/// Frames a 1 survives on the bus without a refresh: about 600 ms.
const DECAY_FRAMES: u64 = 36;

/// The I/O bus's eight bits and when each was last refreshed.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub(super) struct IoBus {
    value: u8,
    /// The frame on which each bit, from bit 0 up, was last refreshed.
    refreshed: [u64; 8],
}

impl IoBus {
    /// What the bus holds.
    pub(super) fn value(&self) -> u8 {
        self.value
    }

    /// Drives the bits of `driven` from `data` on frame `frame`, refreshing
    /// them. The other bits keep their value and their age.
    pub(super) fn drive(&mut self, data: u8, driven: u8, frame: u64) {
        self.value = (self.value & !driven) | (data & driven);
        for (bit, refreshed) in self.refreshed.iter_mut().enumerate() {
            if driven & (1 << bit) != 0 {
                *refreshed = frame;
            }
        }
    }

    /// Lets every bit that has gone unrefreshed too long decay to 0, as of
    /// frame `frame`.
    pub(super) fn decay(&mut self, frame: u64) {
        for (bit, &refreshed) in self.refreshed.iter().enumerate() {
            if frame.saturating_sub(refreshed) >= DECAY_FRAMES {
                self.value &= !(1 << bit);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn driven_bits_replace_the_value_and_the_rest_stay() {
        let mut bus = IoBus::default();
        bus.drive(0xFF, 0xFF, 0);
        bus.drive(0x00, 0xE0, 0);
        assert_eq!(bus.value(), 0x1F);
    }

    #[test]
    fn bits_decay_unless_refreshed() {
        let mut bus = IoBus::default();
        bus.drive(0xFF, 0xFF, 0);
        bus.drive(0xFF, 0x0F, 30);
        bus.decay(DECAY_FRAMES - 1);
        assert_eq!(bus.value(), 0xFF, "not yet");
        bus.decay(DECAY_FRAMES);
        assert_eq!(bus.value(), 0x0F, "the refreshed half lasts longer");
        bus.decay(30 + DECAY_FRAMES);
        assert_eq!(bus.value(), 0);
    }
}
