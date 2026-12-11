//! The processor status register, P.
//!
//! Reference: <https://www.nesdev.org/wiki/Status_flags>

use bitflags::bitflags;
use serde::{Deserialize, Serialize};

bitflags! {
    /// The processor status register, P.
    ///
    /// Only six of the eight bits are real flip-flops. [`BREAK`](Status::BREAK)
    /// and [`UNUSED`](Status::UNUSED) exist only in the byte the CPU pushes to
    /// the stack, so the CPU keeps `BREAK` clear and `UNUSED` set.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
    pub struct Status: u8 {
        /// Carry out of bit 7 (or borrow, inverted, after a subtraction).
        const CARRY = 1 << 0;
        /// The last result was zero.
        const ZERO = 1 << 1;
        /// IRQs are masked. Does not affect NMI.
        const INTERRUPT_DISABLE = 1 << 2;
        /// Decimal mode. Settable on the 2A03 but has no effect on arithmetic.
        const DECIMAL = 1 << 3;
        /// Set in the pushed byte by `PHP` and `BRK`, clear for NMI and IRQ.
        const BREAK = 1 << 4;
        /// Always set in the pushed byte.
        const UNUSED = 1 << 5;
        /// Signed overflow from the last `ADC` or `SBC`, or bit 6 after `BIT`.
        const OVERFLOW = 1 << 6;
        /// Bit 7 of the last result.
        const NEGATIVE = 1 << 7;
    }
}

impl Status {
    /// Sets [`ZERO`](Status::ZERO) and [`NEGATIVE`](Status::NEGATIVE) from `value`.
    pub(crate) fn set_zn(&mut self, value: u8) {
        self.set(Self::ZERO, value == 0);
        self.set(Self::NEGATIVE, value & 0x80 != 0);
    }

    /// The byte pushed to the stack: `BREAK` set for `PHP`/`BRK` only.
    pub(crate) fn pushed(self, from_instruction: bool) -> u8 {
        let mut pushed = self | Self::UNUSED;
        pushed.set(Self::BREAK, from_instruction);
        pushed.bits()
    }

    /// The status loaded by `PLP` and `RTI`. The two bits that are not real
    /// flip-flops ignore the pulled value.
    pub(crate) fn pulled(byte: u8) -> Self {
        (Self::from_bits_retain(byte) - Self::BREAK) | Self::UNUSED
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn set_zn_tracks_zero_and_sign() {
        let mut p = Status::empty();
        p.set_zn(0);
        assert_eq!(p, Status::ZERO);
        p.set_zn(0x80);
        assert_eq!(p, Status::NEGATIVE);
        p.set_zn(0x01);
        assert_eq!(p, Status::empty());
    }

    #[test]
    fn pushed_byte_sets_break_only_for_instructions() {
        let p = Status::CARRY;
        assert_eq!(p.pushed(true), 0b0011_0001);
        assert_eq!(p.pushed(false), 0b0010_0001);
    }

    #[test]
    fn pulled_byte_ignores_break_and_unused() {
        assert_eq!(Status::pulled(0xFF), Status::all() - Status::BREAK);
        assert_eq!(Status::pulled(0x00), Status::UNUSED);
    }
}
