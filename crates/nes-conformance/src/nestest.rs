//! kevtris's nestest, run in "automation mode" from `$C000`.
//!
//! After every instruction the CPU state is compared with the golden log that
//! ships with the ROM, through its official opcodes and then its unofficial
//! ones, and at the end nestest must have reported no failures in either.

use nes_core::{Board, Cpu, Registers, Status};

use crate::{Verdict, power_on_board};

/// The log's cycle count includes the 7-cycle reset sequence, which automation
/// mode skips by starting directly at `$C000`.
const RESET_CYCLES: u64 = 7;

/// nestest stores the number of the first failing official-opcode test here,
const OFFICIAL_RESULT: usize = 0x0002;
/// and of the first failing unofficial-opcode test here.
const UNOFFICIAL_RESULT: usize = 0x0003;

/// CPU state as printed at the start of a log line, before the instruction runs.
#[derive(Debug, PartialEq, Eq)]
struct State {
    pc: u16,
    a: u8,
    x: u8,
    y: u8,
    p: u8,
    s: u8,
    cycles: u64,
}

impl State {
    /// Parses a line such as
    /// `C000  4C F5 C5  JMP $C5F5   A:00 X:00 Y:00 P:24 SP:FD PPU:  0, 21 CYC:7`.
    fn parse(line: &str) -> Option<Self> {
        let field = |tag: &str| {
            let start = line.find(tag)? + tag.len();
            line[start..].split_whitespace().next()
        };
        let hex = |tag: &str| u8::from_str_radix(field(tag)?, 16).ok();
        Some(Self {
            pc: u16::from_str_radix(line.get(..4)?, 16).ok()?,
            a: hex("A:")?,
            x: hex("X:")?,
            y: hex("Y:")?,
            p: hex("P:")?,
            s: hex("SP:")?,
            cycles: field("CYC:")?.parse().ok()?,
        })
    }

    fn of(cpu: &Cpu) -> Self {
        let r = cpu.regs;
        Self {
            pc: r.pc,
            a: r.a,
            x: r.x,
            y: r.y,
            p: r.p.bits(),
            s: r.s,
            cycles: cpu.cycles() + RESET_CYCLES,
        }
    }
}

/// Runs `rom` against the golden `log`.
pub(crate) fn run(rom: &[u8], log: &str) -> Verdict {
    let mut board = match power_on_board(rom) {
        Ok(board) => board,
        Err(verdict) => return verdict,
    };
    let mut cpu = Cpu::new();
    cpu.regs = Registers {
        pc: 0xC000,
        s: 0xFD,
        p: Status::INTERRUPT_DISABLE | Status::UNUSED,
        ..Registers::default()
    };
    for (index, line) in log.lines().enumerate() {
        let line_number = index + 1;
        let Some(expected) = State::parse(line) else {
            return Verdict::fail(format!("log line {line_number} does not parse: {line}"));
        };
        let actual = State::of(&cpu);
        if actual != expected {
            return Verdict::fail(format!(
                "before log line {line_number}: {actual:?}, expected {expected:?}"
            ));
        }
        if let Err(err) = cpu.step(&mut board) {
            return Verdict::fail(format!("log line {line_number}: {err}"));
        }
    }
    results(&board)
}

fn results(board: &Board) -> Verdict {
    match [board.ram()[OFFICIAL_RESULT], board.ram()[UNOFFICIAL_RESULT]] {
        [0, 0] => Verdict::Pass,
        [official, unofficial] => Verdict::fail(format!(
            "failing tests: official ${official:02X}, unofficial ${unofficial:02X}"
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn log_lines_parse() {
        let line = "C000  4C F5 C5  JMP $C5F5                       A:00 X:00 Y:00 P:24 SP:FD PPU:  0, 21 CYC:7";
        assert_eq!(
            State::parse(line),
            Some(State {
                pc: 0xC000,
                a: 0,
                x: 0,
                y: 0,
                p: 0x24,
                s: 0xFD,
                cycles: 7
            })
        );
        assert_eq!(State::parse("C000 nonsense"), None);
    }
}
