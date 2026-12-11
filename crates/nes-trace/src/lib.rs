//! Records every bus cycle of an emulated NES, and relates it to the source
//! code that caused it.
//!
//! [`TracingBus`] wraps a board and writes one [`BusEvent`] per cycle into an
//! [`EventRing`], a fixed-capacity ring buffer. A [`StepLog`] keeps the CPU's
//! registers at each instruction. Debuggers and the visualizers read these
//! instead of instrumenting the emulator itself. Each event says where the
//! byte it moved lives, as a [`Place`]: an offset into program ROM, which
//! tells banks apart, or a CPU address. [`DebugInfo`] maps places back to
//! source lines and labels using the cc65 linker's debug file, and
//! [`place_name`] names any place, hardware registers included.

#![forbid(unsafe_code)]

pub mod debug_info;
mod event;
mod io_names;
mod ring;
mod step_log;
mod tracing_bus;

pub use debug_info::{DebugInfo, DebugInfoError, Label, SourceFile, SourceLine};
pub use event::{AccessKind, BusEvent, Place};
pub use io_names::{io_register_name, place_name};
pub use ring::{Columns, EventRing, NOT_ROM};
pub use step_log::{StepColumns, StepLog};
pub use tracing_bus::{TracingBus, VramWriter};
