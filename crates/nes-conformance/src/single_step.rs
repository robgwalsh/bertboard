//! The `SingleStepTests` `nes6502` suite: 10,000 randomised cases for each
//! opcode that does not jam the CPU, the unofficial ones included. Each case
//! checks every bus cycle of one instruction, in order, plus the registers
//! and memory afterwards.
//!
//! Format: <https://github.com/SingleStepTests/65x02/tree/main/nes6502>

use nes_core::{Bus, Cpu, FlatMemory, ReadKind, Registers, Status, WriteKind};
use serde::Deserialize;

use crate::Verdict;

#[derive(Debug, Deserialize)]
pub(crate) struct Case {
    name: String,
    initial: MachineState,
    #[serde(rename = "final")]
    expected: MachineState,
    cycles: Vec<Cycle>,
}

#[derive(Debug, Deserialize)]
struct MachineState {
    pc: u16,
    s: u8,
    a: u8,
    x: u8,
    y: u8,
    p: u8,
    ram: Vec<(u16, u8)>,
}

impl MachineState {
    fn registers(&self) -> Registers {
        Registers {
            a: self.a,
            x: self.x,
            y: self.y,
            s: self.s,
            pc: self.pc,
            p: Status::from_bits_retain(self.p),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Direction {
    Read,
    Write,
}

type Cycle = (u16, u8, Direction);

/// Flat memory that logs every bus cycle.
#[derive(Default)]
struct RecordingBus {
    memory: FlatMemory,
    cycles: Vec<Cycle>,
}

impl Bus for RecordingBus {
    fn read(&mut self, addr: u16, _kind: ReadKind) -> u8 {
        let data = self.memory[addr];
        self.cycles.push((addr, data, Direction::Read));
        data
    }

    fn write(&mut self, addr: u16, data: u8, _kind: WriteKind) {
        self.memory[addr] = data;
        self.cycles.push((addr, data, Direction::Write));
    }
}

impl RecordingBus {
    /// Zeroes every address the case could have touched, so the next case
    /// starts from clean memory without reallocating 64 KiB.
    fn reset_after(&mut self, case: &Case) {
        let touched = case.initial.ram.iter().chain(&case.expected.ram);
        for &(addr, _) in touched {
            self.memory[addr] = 0;
        }
        for &(addr, _, _) in &self.cycles {
            self.memory[addr] = 0;
        }
        self.cycles.clear();
    }
}

/// Runs every case of one opcode's file.
pub(crate) fn run(cases: &[Case]) -> Verdict {
    let mut bus = RecordingBus::default();
    let mut failures = cases.iter().filter_map(|case| {
        let result = run_case(case, &mut bus);
        bus.reset_after(case);
        result
            .err()
            .map(|mismatch| format!("[{}] {mismatch}", case.name))
    });
    let Some(first) = failures.next() else {
        return Verdict::Pass;
    };
    let failed = 1 + failures.count();
    Verdict::fail(format!(
        "{failed} of {} cases failed; the first:\n{first}",
        cases.len()
    ))
}

/// Runs one case, describing the first mismatch on failure.
fn run_case(case: &Case, bus: &mut RecordingBus) -> Result<(), String> {
    for &(addr, value) in &case.initial.ram {
        bus.memory[addr] = value;
    }
    let mut cpu = Cpu::new();
    cpu.regs = case.initial.registers();
    cpu.step(bus).map_err(|err| err.to_string())?;

    let expected = case.expected.registers();
    if cpu.regs != expected {
        return Err(format!("registers {:?}, expected {expected:?}", cpu.regs));
    }
    if bus.cycles != case.cycles {
        return Err(format!(
            "bus cycles {:?}, expected {:?}",
            bus.cycles, case.cycles
        ));
    }
    for &(addr, value) in &case.expected.ram {
        let actual = bus.memory[addr];
        if actual != value {
            return Err(format!(
                "${addr:04X} = ${actual:02X}, expected ${value:02X}"
            ));
        }
    }
    Ok(())
}
