//! Platform-independent emulation of the Nintendo Entertainment System.
//!
//! This crate performs no I/O and knows nothing about the platform it runs on:
//! callers hand it bytes (a ROM image), plug it into a [`Board`] and drive a
//! [`Cpu`] against that board one instruction at a time.
//! File access lives in `nes-cli`, browser glue in `nes-wasm`.
//!
//! The emulation is cycle-exact at the bus level: every CPU cycle is exactly one
//! call to [`Bus::read`] or [`Bus::write`], in the same order as the real 2A03.
//! That property is what lets the visualizers draw every cycle.

#![forbid(unsafe_code)]

mod apu;
pub mod audio;
pub mod board;
pub mod bus;
pub mod cartridge;
pub mod controller;
pub mod cpu;
pub mod inspect;
mod mapper;
pub mod nes;
pub mod palette;
mod picture_banks;
pub mod ppu;
mod state;

pub use audio::Resampler;
pub use board::{Board, VideoTraffic};
pub use bus::{Bus, DmaUnit, FlatMemory, ReadKind, WriteKind};
pub use cartridge::{Cartridge, Mirroring, NametablePage, RomError};
pub use controller::{Buttons, Port};
pub use cpu::{Cpu, CpuError, Instruction, Registers, Status};
pub use mapper::{BOARDS, BoardKind, CartridgeInfo, MapperError, SaveRamError};
pub use nes::Nes;
pub use ppu::{Beam, Frame, Ppu};
pub use state::StateError;
