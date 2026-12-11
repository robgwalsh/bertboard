//! The standard NES controller: eight buttons read one bit at a time.
//!
//! Writing 1 and then 0 to bit 0 of `$4016` (the strobe) latches every button
//! into a shift register inside each controller. Each read of `$4016` (port 1)
//! or `$4017` (port 2) then returns the next button on data line D0, in the
//! order of the bits of [`Buttons`]. While the strobe is held at 1 the register
//! keeps reloading, so every read returns button A.
//!
//! Reference: <https://www.nesdev.org/wiki/Standard_controller>

use bitflags::bitflags;
use serde::{Deserialize, Serialize};

use crate::inspect::PadState;

bitflags! {
    /// The buttons held down on a controller. Bit `n` is the `n`th button the
    /// controller reports.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
    pub struct Buttons: u8 {
        /// The A button.
        const A = 1 << 0;
        /// The B button.
        const B = 1 << 1;
        /// The Select button.
        const SELECT = 1 << 2;
        /// The Start button.
        const START = 1 << 3;
        /// Up on the control pad.
        const UP = 1 << 4;
        /// Down on the control pad.
        const DOWN = 1 << 5;
        /// Left on the control pad.
        const LEFT = 1 << 6;
        /// Right on the control pad.
        const RIGHT = 1 << 7;
    }
}

/// One of the two controller ports on the front of the console.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Port {
    /// Port 1, read at `$4016`.
    One,
    /// Port 2, read at `$4017`.
    Two,
}

/// A standard controller plugged into a port.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub(crate) struct Controller {
    buttons: Buttons,
    /// The 4021 shift register: bit 0 is the next button to be reported.
    shift: u8,
    strobe: bool,
}

impl Controller {
    /// Sets which buttons are held down.
    pub(crate) fn set_buttons(&mut self, buttons: Buttons) {
        self.buttons = buttons;
        self.reload_while_strobed();
    }

    /// The buttons held down.
    pub(crate) fn buttons(&self) -> Buttons {
        self.buttons
    }

    /// Sets the strobe line, bit 0 of the last write to `$4016`.
    pub(crate) fn set_strobe(&mut self, strobe: bool) {
        self.strobe = strobe;
        self.reload_while_strobed();
    }

    /// The shift register and strobe, for tools that show them.
    pub(crate) fn inspect(&self) -> PadState {
        PadState {
            shift: self.shift,
            strobe: self.strobe,
        }
    }

    /// Reports the next button in bit 0 and shifts to the one after it.
    ///
    /// Ones shift in behind the buttons, so after eight reads an official
    /// controller reports 1 until it is strobed again.
    pub(crate) fn read(&mut self) -> u8 {
        let bit = self.shift & 1;
        if !self.strobe {
            self.shift = (self.shift >> 1) | 0x80;
        }
        bit
    }

    fn reload_while_strobed(&mut self) {
        if self.strobe {
            self.shift = self.buttons.bits();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn latched(buttons: Buttons) -> Controller {
        let mut controller = Controller::default();
        controller.set_buttons(buttons);
        controller.set_strobe(true);
        controller.set_strobe(false);
        controller
    }

    #[test]
    fn reports_buttons_in_order_then_ones() {
        let mut controller = latched(Buttons::A | Buttons::START | Buttons::RIGHT);
        let bits: Vec<u8> = (0..10).map(|_| controller.read()).collect();
        assert_eq!(bits, [1, 0, 0, 1, 0, 0, 0, 1, 1, 1]);
    }

    #[test]
    fn strobe_high_keeps_reporting_button_a() {
        let mut controller = Controller::default();
        controller.set_strobe(true);
        controller.set_buttons(Buttons::A | Buttons::B);
        assert_eq!([controller.read(), controller.read()], [1, 1]);
        controller.set_buttons(Buttons::B);
        assert_eq!(controller.read(), 0);
    }

    #[test]
    fn buttons_pressed_after_the_latch_are_not_seen() {
        let mut controller = latched(Buttons::empty());
        controller.set_buttons(Buttons::A);
        assert_eq!(controller.read(), 0);
    }
}
