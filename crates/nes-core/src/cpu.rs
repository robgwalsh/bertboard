//! The CPU half of the NES's 2A03 chip: a 6502 core and the sprite DMA unit
//! that shares its bus.
//!
//! The 2A03's CPU is an NMOS 6502 with binary-coded decimal arithmetic disabled.
//! This implementation is cycle-exact at the bus level: each instruction makes
//! exactly the reads and writes the real chip makes, dummy accesses included,
//! in the same order.
//!
//! All 256 opcodes run, the unofficial ones included. The twelve that lock
//! up a real 6502 stop execution with [`CpuError::Jammed`].
//!
//! References:
//! - <https://www.nesdev.org/wiki/CPU>
//! - <https://www.nesdev.org/wiki/CPU_interrupts>
//! - <https://www.nesdev.org/6502_cpu.txt> (cycle-by-cycle bus activity)
//! - <https://www.nesdev.org/wiki/DMA>

mod dma;
mod execute;
mod instruction;
mod status;

use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::bus::Bus;
use crate::inspect::CpuState;
use execute::Exec;
pub use instruction::{Instruction, MemoryMode, Mnemonic, Mode};
pub use status::Status;

/// The programmer-visible registers.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
pub struct Registers {
    /// Accumulator.
    pub a: u8,
    /// X index register.
    pub x: u8,
    /// Y index register.
    pub y: u8,
    /// Stack pointer: the low byte of the next free stack slot in page `$01`.
    pub s: u8,
    /// Program counter.
    pub pc: u16,
    /// Processor status flags.
    pub p: Status,
}

/// Why the CPU could not execute an instruction.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Error)]
pub enum CpuError {
    /// The CPU ran one of the twelve opcodes that lock up a 6502 until it is
    /// reset. The opcode fetch has already happened: the program counter
    /// points at the byte after the opcode.
    #[error("the CPU jammed on opcode ${opcode:02X} at ${addr:04X}, and stops until reset")]
    Jammed {
        /// The opcode byte that was fetched.
        opcode: u8,
        /// Where it was fetched from.
        addr: u16,
    },
}

/// Interrupt lines as the CPU has sampled them.
///
/// The 6502 samples its interrupt inputs at the end of every cycle but only
/// acts on the value it sampled during an instruction's second-to-last cycle,
/// which is why `CLI` takes effect one instruction late.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[expect(
    clippy::struct_excessive_bools,
    reason = "each flag models an independent latch in the 6502's interrupt logic"
)]
struct Interrupts {
    /// Level of /NMI at the previous sample, for edge detection.
    nmi_line: bool,
    /// An asserting /NMI edge was seen and has not been serviced yet.
    nmi_pending: bool,
    /// Whether an interrupt was due as of the cycle before the last one.
    poll_previous: bool,
    /// Whether an interrupt was due as of the last cycle.
    poll_current: bool,
}

/// A 6502 CPU, driven one instruction at a time against a [`Bus`].
///
/// The CPU does not own its bus: the caller passes it to [`step`](Cpu::step),
/// so the same bus can also be inspected or shared with other chips.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Cpu {
    /// The programmer-visible registers. Writable, so tests and tools can set
    /// up any starting state.
    pub regs: Registers,
    cycles: u64,
    interrupts: Interrupts,
    /// Page of a sprite DMA requested by a write to `$4014` and not yet started.
    oam_dma: Option<u8>,
}

impl Cpu {
    /// Creates a CPU in its power-on state.
    ///
    /// The program counter is not valid until [`reset`](Cpu::reset) has run
    /// the reset sequence, which loads it from the vector at `$FFFC`.
    ///
    /// Reference: <https://www.nesdev.org/wiki/CPU_power_up_state>
    #[must_use]
    pub fn new() -> Self {
        Self {
            regs: Registers {
                p: Status::INTERRUPT_DISABLE | Status::UNUSED,
                ..Registers::default()
            },
            cycles: 0,
            interrupts: Interrupts::default(),
            oam_dma: None,
        }
    }

    /// Total CPU cycles since this CPU was created, including cycles spent
    /// halted by DMA.
    #[must_use]
    pub fn cycles(&self) -> u64 {
        self.cycles
    }

    /// The registers and interrupt logic, for tools that show them.
    #[must_use]
    pub fn inspect(&self) -> CpuState {
        CpuState {
            registers: self.regs,
            cycles: self.cycles,
            nmi_pending: self.interrupts.nmi_pending,
            interrupt_due: self.interrupts.poll_current,
            sprite_dma_page: self.oam_dma,
        }
    }

    /// Runs the 7-cycle reset sequence: three stack accesses that move the
    /// stack pointer without writing, then a jump through the reset vector.
    /// It sets the I flag and leaves A, X and Y alone, so it serves both at
    /// power-on and when the reset button is pressed.
    pub fn reset<B: Bus>(&mut self, bus: &mut B) {
        Exec { cpu: self, bus }.reset();
    }

    /// Executes one instruction, or services a pending interrupt instead.
    ///
    /// A sprite DMA requested by the previous instruction runs at the start of
    /// the step, before the opcode fetch it delays.
    ///
    /// # Errors
    ///
    /// Returns [`CpuError::Jammed`] when the fetched opcode is one that locks
    /// up the CPU.
    pub fn step<B: Bus>(&mut self, bus: &mut B) -> Result<(), CpuError> {
        let mut exec = Exec { cpu: self, bus };
        if exec.cpu.interrupts.poll_previous {
            exec.service_interrupt();
            Ok(())
        } else {
            exec.instruction()
        }
    }
}

impl Default for Cpu {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bus::{FlatMemory, ReadKind, WriteKind};

    /// A flat-memory bus whose interrupt lines the test controls.
    #[derive(Default)]
    struct TestBus {
        memory: FlatMemory,
        nmi: bool,
        irq: bool,
    }

    impl Bus for TestBus {
        fn read(&mut self, addr: u16, kind: ReadKind) -> u8 {
            self.memory.read(addr, kind)
        }

        fn write(&mut self, addr: u16, data: u8, kind: WriteKind) {
            self.memory.write(addr, data, kind);
        }

        fn nmi_asserted(&self) -> bool {
            self.nmi
        }

        fn irq_asserted(&self) -> bool {
            self.irq
        }
    }

    /// A bus with `program` at `$8000`, all three vectors set and the CPU reset.
    fn boot(program: &[u8]) -> (Cpu, TestBus) {
        let mut bus = TestBus::default();
        bus.memory.load(0x8000, program);
        bus.memory
            .load(0xFFFA, &[0x00, 0x90, 0x00, 0x80, 0x00, 0xA0]);
        let mut cpu = Cpu::new();
        cpu.reset(&mut bus);
        (cpu, bus)
    }

    #[test]
    fn reset_loads_vector_and_takes_seven_cycles() {
        let (cpu, _) = boot(&[]);
        assert_eq!(cpu.regs.pc, 0x8000);
        assert_eq!(cpu.regs.s, 0xFD);
        assert!(cpu.regs.p.contains(Status::INTERRUPT_DISABLE));
        assert_eq!(cpu.cycles(), 7);
    }

    #[test]
    fn reset_keeps_registers_but_moves_the_stack_without_writing() {
        // LDA #$12; LDX #$34; PHA
        let (mut cpu, mut bus) = boot(&[0xA9, 0x12, 0xA2, 0x34, 0x48]);
        for _ in 0..3 {
            cpu.step(&mut bus).unwrap();
        }
        let stack = bus.memory[0x01FC];
        cpu.reset(&mut bus);
        assert_eq!((cpu.regs.a, cpu.regs.x), (0x12, 0x34));
        assert_eq!(cpu.regs.s, 0xFC - 3);
        assert_eq!(cpu.regs.pc, 0x8000);
        assert!(cpu.regs.p.contains(Status::INTERRUPT_DISABLE));
        assert_eq!(bus.memory[0x01FC], stack, "nothing pushed");
    }

    #[test]
    fn jam_opcode_is_an_error() {
        let (mut cpu, mut bus) = boot(&[0x02]);
        assert_eq!(
            cpu.step(&mut bus),
            Err(CpuError::Jammed {
                opcode: 0x02,
                addr: 0x8000
            })
        );
    }

    #[test]
    fn nmi_is_edge_triggered() {
        // NOP; NOP; NOP
        let (mut cpu, mut bus) = boot(&[0xEA, 0xEA, 0xEA]);
        bus.memory.load(0x9000, &[0xEA, 0xEA]);
        bus.nmi = true;
        cpu.step(&mut bus).unwrap();
        cpu.step(&mut bus).unwrap();
        assert_eq!(cpu.regs.pc, 0x9000, "NMI handler entered");
        assert_eq!(
            [bus.memory[0x01FD], bus.memory[0x01FC]],
            [0x80, 0x01],
            "address of the next instruction pushed"
        );
        assert_eq!(
            bus.memory[0x01FB], 0b0010_0100,
            "status pushed with BREAK clear"
        );

        // Holding the line asserted does not trigger a second NMI.
        cpu.step(&mut bus).unwrap();
        cpu.step(&mut bus).unwrap();
        assert_eq!(cpu.regs.pc, 0x9002);
    }

    #[test]
    fn irq_waits_for_cli_plus_one_instruction() {
        // CLI; NOP; NOP
        let (mut cpu, mut bus) = boot(&[0x58, 0xEA, 0xEA]);
        bus.irq = true;
        cpu.step(&mut bus).unwrap();
        assert_eq!(cpu.regs.pc, 0x8001, "CLI itself completes");
        cpu.step(&mut bus).unwrap();
        assert_eq!(cpu.regs.pc, 0x8002, "the instruction after CLI still runs");
        cpu.step(&mut bus).unwrap();
        assert_eq!(cpu.regs.pc, 0xA000, "then the IRQ is taken");
        assert!(cpu.regs.p.contains(Status::INTERRUPT_DISABLE));
    }

    /// A bus that raises /NMI or /IRQ once it has run a number of cycles.
    struct TimedBus {
        memory: FlatMemory,
        cycles: u64,
        nmi_from: u64,
        irq_from: u64,
    }

    impl TimedBus {
        /// `program` at `$8000` with the vectors of [`boot`], the CPU reset,
        /// and the cycle count back at 0.
        fn boot(program: &[u8], nmi_from: u64, irq_from: u64) -> (Cpu, Self) {
            let (mut cpu, bus) = boot(program);
            cpu.cycles = 0;
            let bus = Self {
                memory: bus.memory,
                cycles: 0,
                nmi_from,
                irq_from,
            };
            (cpu, bus)
        }
    }

    impl Bus for TimedBus {
        fn read(&mut self, addr: u16, kind: ReadKind) -> u8 {
            self.cycles += 1;
            self.memory.read(addr, kind)
        }

        fn write(&mut self, addr: u16, data: u8, kind: WriteKind) {
            self.cycles += 1;
            self.memory.write(addr, data, kind);
        }

        fn nmi_asserted(&self) -> bool {
            self.cycles >= self.nmi_from
        }

        fn irq_asserted(&self) -> bool {
            self.cycles >= self.irq_from
        }
    }

    #[test]
    fn an_nmi_during_brk_takes_over_its_vector() {
        // BRK, with /NMI raised during the first push: cycle 3 of 7.
        let (mut cpu, mut bus) = TimedBus::boot(&[0x00, 0x00], 3, u64::MAX);
        bus.memory.load(0x9000, &[0xEA]);
        cpu.step(&mut bus).unwrap();
        assert_eq!(cpu.regs.pc, 0x9000, "the NMI's handler runs");
        assert_eq!(
            bus.memory[0x01FB] & 0b0001_0000,
            0b0001_0000,
            "the status is pushed with B set, as BRK began it"
        );
        cpu.step(&mut bus).unwrap();
        assert_eq!(cpu.regs.pc, 0x9001, "and that NMI is spent");

        // Raised during the status push, it is too late for this BRK.
        let (mut cpu, mut bus) = TimedBus::boot(&[0x00, 0x00], 5, u64::MAX);
        cpu.step(&mut bus).unwrap();
        assert_eq!(cpu.regs.pc, 0xA000);
    }

    #[test]
    fn a_taken_branch_does_not_poll_on_its_last_cycle() {
        // CLI (cycles 1-2); BNE +0, taken (3-5); NOP (6-7); NOP. /IRQ rises
        // during the branch's last cycle.
        let program = [0x58, 0xD0, 0x00, 0xEA, 0xEA];
        let (mut cpu, mut bus) = TimedBus::boot(&program, u64::MAX, 4);
        cpu.step(&mut bus).unwrap();
        cpu.step(&mut bus).unwrap();
        assert_eq!(cpu.regs.pc, 0x8003, "the branch completes");
        cpu.step(&mut bus).unwrap();
        assert_eq!(cpu.regs.pc, 0x8004, "the next instruction still runs");
        cpu.step(&mut bus).unwrap();
        assert_eq!(cpu.regs.pc, 0xA000, "then the IRQ is taken");

        // One cycle earlier, the branch's first poll sees it.
        let (mut cpu, mut bus) = TimedBus::boot(&program, u64::MAX, 3);
        cpu.step(&mut bus).unwrap();
        cpu.step(&mut bus).unwrap();
        cpu.step(&mut bus).unwrap();
        assert_eq!(cpu.regs.pc, 0xA000);
    }

    #[test]
    fn irq_is_ignored_while_interrupts_are_disabled() {
        let (mut cpu, mut bus) = boot(&[0xEA, 0xEA]);
        bus.irq = true;
        cpu.step(&mut bus).unwrap();
        cpu.step(&mut bus).unwrap();
        assert_eq!(cpu.regs.pc, 0x8002);
    }

    #[test]
    fn every_opcode_but_the_jams_executes() {
        for opcode in 0..=u8::MAX {
            if Instruction::decode(opcode).jams() {
                continue;
            }
            let (mut cpu, mut bus) = boot(&[opcode, 0x10, 0x20]);
            assert_eq!(cpu.step(&mut bus), Ok(()), "opcode ${opcode:02X}");
        }
    }
}
