//! The controller port type JavaScript names when pressing buttons.

// wasm-bindgen generates the conversion from a JavaScript number beside the
// enum, and that conversion compares floats exactly, as it must.
#![expect(
    clippy::float_cmp,
    reason = "wasm-bindgen's generated enum conversion compares the JavaScript number exactly"
)]

use nes_core::Port;
use wasm_bindgen::prelude::wasm_bindgen;

/// A controller port on the front of the console.
#[wasm_bindgen]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ControllerPort {
    /// Port 1, read at `$4016`.
    One,
    /// Port 2, read at `$4017`.
    Two,
}

impl From<ControllerPort> for Port {
    fn from(port: ControllerPort) -> Self {
        match port {
            ControllerPort::One => Self::One,
            ControllerPort::Two => Self::Two,
        }
    }
}
