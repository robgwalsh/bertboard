use nes_core::{Registers, Status};

/// The CPU's registers at the start of each instruction, with the cycle it
/// started on.
///
/// Whoever drives the CPU fills it, one entry before each
/// [`Cpu::step`](nes_core::Cpu::step). Paired with an [`EventRing`](crate::EventRing)
/// it gives the registers in force at any bus event. Like the ring, it stores
/// each field as its own column so JavaScript can read them without copying.
#[derive(Debug, Clone, Default)]
pub struct StepLog {
    cycles: Vec<u64>,
    pcs: Vec<u16>,
    a: Vec<u8>,
    x: Vec<u8>,
    y: Vec<u8>,
    s: Vec<u8>,
    p: Vec<u8>,
}

/// The log's columns, one entry per instruction, oldest first.
#[derive(Debug, Clone, Copy)]
pub struct StepColumns<'a> {
    /// The cycle each instruction started on.
    pub cycles: &'a [u64],
    /// Program counter.
    pub pcs: &'a [u16],
    /// Accumulator.
    pub a: &'a [u8],
    /// X index register.
    pub x: &'a [u8],
    /// Y index register.
    pub y: &'a [u8],
    /// Stack pointer.
    pub s: &'a [u8],
    /// Status flags, as the byte `PHP` would push without the B flag.
    pub p: &'a [u8],
}

impl StepLog {
    /// An empty log.
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Logs an instruction about to start on `cycle` with `regs`.
    pub fn push(&mut self, cycle: u64, regs: &Registers) {
        self.cycles.push(cycle);
        self.pcs.push(regs.pc);
        self.a.push(regs.a);
        self.x.push(regs.x);
        self.y.push(regs.y);
        self.s.push(regs.s);
        self.p.push(regs.p.bits());
    }

    /// Number of instructions logged.
    #[must_use]
    pub fn len(&self) -> usize {
        self.cycles.len()
    }

    /// Whether nothing is logged.
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.cycles.is_empty()
    }

    /// Forgets every entry.
    pub fn clear(&mut self) {
        self.cycles.clear();
        self.pcs.clear();
        self.a.clear();
        self.x.clear();
        self.y.clear();
        self.s.clear();
        self.p.clear();
    }

    /// The columns as stored, without copying.
    #[must_use]
    pub fn columns(&self) -> StepColumns<'_> {
        StepColumns {
            cycles: &self.cycles,
            pcs: &self.pcs,
            a: &self.a,
            x: &self.x,
            y: &self.y,
            s: &self.s,
            p: &self.p,
        }
    }

    /// The index of the instruction running on `cycle`: the last one that
    /// started on or before it.
    #[must_use]
    pub fn index_at(&self, cycle: u64) -> Option<usize> {
        self.cycles
            .partition_point(|&start| start <= cycle)
            .checked_sub(1)
    }

    /// The registers at the start of the instruction at `index`.
    #[must_use]
    pub fn registers(&self, index: usize) -> Option<Registers> {
        Some(Registers {
            a: *self.a.get(index)?,
            x: *self.x.get(index)?,
            y: *self.y.get(index)?,
            s: *self.s.get(index)?,
            pc: *self.pcs.get(index)?,
            p: Status::from_bits_retain(*self.p.get(index)?),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn regs(pc: u16, a: u8) -> Registers {
        Registers {
            pc,
            a,
            ..Registers::default()
        }
    }

    #[test]
    fn finds_the_instruction_running_on_a_cycle() {
        let mut log = StepLog::new();
        log.push(10, &regs(0x8000, 1));
        log.push(12, &regs(0x8001, 2));
        log.push(15, &regs(0x8003, 3));

        assert_eq!(log.index_at(9), None);
        assert_eq!(log.index_at(10), Some(0));
        assert_eq!(log.index_at(14), Some(1));
        assert_eq!(log.index_at(99), Some(2));
        assert_eq!(log.registers(1), Some(regs(0x8001, 2)));
        assert_eq!(log.registers(3), None);
    }

    #[test]
    fn clear_forgets_everything() {
        let mut log = StepLog::new();
        log.push(0, &regs(0x8000, 0));
        log.clear();
        assert!(log.is_empty());
        assert_eq!(log.columns().pcs, []);
    }
}
