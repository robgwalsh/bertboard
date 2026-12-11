//! Instruction execution, one bus access per cycle.
//!
//! Every helper here performs exactly the bus accesses the real 6502 makes,
//! including its dummy reads and writes. They are visible on the bus, each
//! costs a cycle, and on the NES they can have side effects: a dummy read of
//! `$2007` advances the PPU's VRAM address just like a real one.
//!
//! Reference: <https://www.nesdev.org/6502_cpu.txt>

use super::{
    Cpu, CpuError, Instruction, Interrupts, MemoryMode, Mnemonic, Mode, Registers, Status, dma,
};
use crate::bus::{Bus, ReadKind, WriteKind};

const STACK_PAGE: u8 = 0x01;
const NMI_VECTOR: u16 = 0xFFFA;
const RESET_VECTOR: u16 = 0xFFFC;
const IRQ_VECTOR: u16 = 0xFFFE;
/// What `XAA` and `LAX #imm` OR into A before using it. On a real chip it
/// varies with the chip and its temperature; this is the value
/// `SingleStepTests` expects.
const UNSTABLE_MAGIC: u8 = 0xEE;

/// Whether an indexed address is computed for a read or for a write.
///
/// Indexed reads only spend the extra "fix the high byte" cycle when the index
/// crosses a page. Writes and read-modify-writes always spend it, because they
/// must not touch the wrong address.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Access {
    Read,
    Write,
}

/// A read-modify-write operation on one byte.
type Modify = fn(&mut Status, u8) -> u8;

/// A CPU borrowed together with its bus for the duration of one instruction.
pub(super) struct Exec<'a, B> {
    pub(super) cpu: &'a mut Cpu,
    pub(super) bus: &'a mut B,
}

impl<B: Bus> Exec<'_, B> {
    /// Fetches, decodes and executes one instruction.
    pub(super) fn instruction(&mut self) -> Result<(), CpuError> {
        let addr = self.cpu.regs.pc;
        let opcode = self.read_as(addr, ReadKind::OpcodeFetch);
        self.cpu.regs.pc = addr.wrapping_add(1);

        let instruction = Instruction::decode(opcode);
        if instruction.jams() {
            return Err(CpuError::Jammed { opcode, addr });
        }
        self.execute(instruction);
        Ok(())
    }

    /// Runs the reset sequence. Interrupts and sprite DMA waiting to start
    /// are forgotten; the registers other than S, P and PC keep their values.
    pub(super) fn reset(&mut self) {
        self.cpu.interrupts = Interrupts::default();
        self.cpu.oam_dma = None;
        self.dummy_read_pc();
        self.dummy_read_pc();
        for _ in 0..3 {
            self.peek_stack();
            self.cpu.regs.s = self.cpu.regs.s.wrapping_sub(1);
        }
        self.cpu.regs.p.insert(Status::INTERRUPT_DISABLE);
        self.cpu.regs.pc = self.read_word(RESET_VECTOR);
    }

    /// Services an NMI if one is pending, otherwise an IRQ.
    pub(super) fn service_interrupt(&mut self) {
        self.dummy_read_pc();
        self.dummy_read_pc();
        self.enter_handler(false);
    }

    fn execute(&mut self, Instruction { mnemonic, mode, .. }: Instruction) {
        use Mnemonic as M;
        match mnemonic {
            M::Lda => self.read_into(mode, |r, v| r.a = zn(&mut r.p, v)),
            M::Ldx => self.read_into(mode, |r, v| r.x = zn(&mut r.p, v)),
            M::Ldy => self.read_into(mode, |r, v| r.y = zn(&mut r.p, v)),
            M::Sta => self.store(mode, self.cpu.regs.a),
            M::Stx => self.store(mode, self.cpu.regs.x),
            M::Sty => self.store(mode, self.cpu.regs.y),

            M::Adc => self.read_into(mode, add_with_carry),
            // With decimal mode absent, subtraction is addition of the complement.
            M::Sbc => self.read_into(mode, |r, v| add_with_carry(r, !v)),
            M::And => self.read_into(mode, |r, v| r.a = zn(&mut r.p, r.a & v)),
            M::Ora => self.read_into(mode, |r, v| r.a = zn(&mut r.p, r.a | v)),
            M::Eor => self.read_into(mode, |r, v| r.a = zn(&mut r.p, r.a ^ v)),
            M::Cmp => self.read_into(mode, |r, v| compare(&mut r.p, r.a, v)),
            M::Cpx => self.read_into(mode, |r, v| compare(&mut r.p, r.x, v)),
            M::Cpy => self.read_into(mode, |r, v| compare(&mut r.p, r.y, v)),
            M::Bit => self.read_into(mode, bit_test),

            M::Asl => self.modify(mode, shift_left),
            M::Lsr => self.modify(mode, shift_right),
            M::Rol => self.modify(mode, rotate_left),
            M::Ror => self.modify(mode, rotate_right),
            M::Inc => self.modify(mode, increment),
            M::Dec => self.modify(mode, decrement),

            M::Inx => self.implied(|r| r.x = zn(&mut r.p, r.x.wrapping_add(1))),
            M::Iny => self.implied(|r| r.y = zn(&mut r.p, r.y.wrapping_add(1))),
            M::Dex => self.implied(|r| r.x = zn(&mut r.p, r.x.wrapping_sub(1))),
            M::Dey => self.implied(|r| r.y = zn(&mut r.p, r.y.wrapping_sub(1))),
            M::Tax => self.implied(|r| r.x = zn(&mut r.p, r.a)),
            M::Tay => self.implied(|r| r.y = zn(&mut r.p, r.a)),
            M::Txa => self.implied(|r| r.a = zn(&mut r.p, r.x)),
            M::Tya => self.implied(|r| r.a = zn(&mut r.p, r.y)),
            M::Tsx => self.implied(|r| r.x = zn(&mut r.p, r.s)),
            M::Txs => self.implied(|r| r.s = r.x),
            M::Clc => self.implied(|r| r.p.remove(Status::CARRY)),
            M::Cld => self.implied(|r| r.p.remove(Status::DECIMAL)),
            M::Cli => self.implied(|r| r.p.remove(Status::INTERRUPT_DISABLE)),
            M::Clv => self.implied(|r| r.p.remove(Status::OVERFLOW)),
            M::Sec => self.implied(|r| r.p.insert(Status::CARRY)),
            M::Sed => self.implied(|r| r.p.insert(Status::DECIMAL)),
            M::Sei => self.implied(|r| r.p.insert(Status::INTERRUPT_DISABLE)),
            // The unofficial NOPs with an operand read it, and ignore it.
            M::Nop => match mode {
                Mode::Implied => self.implied(|_| ()),
                _ => self.read_into(mode, |_, _| ()),
            },

            M::Bcc => self.branch(!self.cpu.regs.p.contains(Status::CARRY)),
            M::Bcs => self.branch(self.cpu.regs.p.contains(Status::CARRY)),
            M::Bne => self.branch(!self.cpu.regs.p.contains(Status::ZERO)),
            M::Beq => self.branch(self.cpu.regs.p.contains(Status::ZERO)),
            M::Bpl => self.branch(!self.cpu.regs.p.contains(Status::NEGATIVE)),
            M::Bmi => self.branch(self.cpu.regs.p.contains(Status::NEGATIVE)),
            M::Bvc => self.branch(!self.cpu.regs.p.contains(Status::OVERFLOW)),
            M::Bvs => self.branch(self.cpu.regs.p.contains(Status::OVERFLOW)),

            M::Jmp => self.jump(mode),
            M::Jsr => self.jump_to_subroutine(),
            M::Rts => self.return_from_subroutine(),
            M::Rti => self.return_from_interrupt(),
            M::Brk => self.brk(),

            M::Pha => self.push_register(self.cpu.regs.a),
            M::Php => self.push_register(self.cpu.regs.p.pushed(true)),
            M::Pla => self.pull_into(|r, v| r.a = zn(&mut r.p, v)),
            M::Plp => self.pull_into(|r, v| r.p = Status::pulled(v)),

            M::Slo
            | M::Rla
            | M::Sre
            | M::Rra
            | M::Dcp
            | M::Isc
            | M::Lax
            | M::Sax
            | M::Anc
            | M::Alr
            | M::Arr
            | M::Axs
            | M::Las
            | M::Xaa
            | M::Ahx
            | M::Shx
            | M::Shy
            | M::Tas
            | M::Jam => self.execute_unofficial(mnemonic, mode),
        }
    }

    /// The unofficial instructions other than `NOP` and `SBC #imm`, which
    /// share their official forms' code.
    fn execute_unofficial(&mut self, mnemonic: Mnemonic, mode: Mode) {
        use Mnemonic as M;
        let Registers { a, x, y, .. } = self.cpu.regs;
        match mnemonic {
            M::Slo => self.modify_then(mode, shift_left, |r, v| r.a = zn(&mut r.p, r.a | v)),
            M::Rla => self.modify_then(mode, rotate_left, |r, v| r.a = zn(&mut r.p, r.a & v)),
            M::Sre => self.modify_then(mode, shift_right, |r, v| r.a = zn(&mut r.p, r.a ^ v)),
            M::Rra => self.modify_then(mode, rotate_right, add_with_carry),
            M::Dcp => self.modify_then(mode, decrement, |r, v| compare(&mut r.p, r.a, v)),
            M::Isc => self.modify_then(mode, increment, |r, v| add_with_carry(r, !v)),
            M::Lax => match mode {
                Mode::Immediate => self.read_into(mode, |r, v| {
                    let value = (r.a | UNSTABLE_MAGIC) & v;
                    r.a = value;
                    r.x = zn(&mut r.p, value);
                }),
                _ => self.read_into(mode, |r, v| {
                    r.a = v;
                    r.x = zn(&mut r.p, v);
                }),
            },
            M::Sax => self.store(mode, a & x),
            M::Anc => self.read_into(mode, |r, v| {
                r.a = zn(&mut r.p, r.a & v);
                r.p.set(Status::CARRY, r.a & 0x80 != 0);
            }),
            M::Alr => self.read_into(mode, |r, v| r.a = shift_right(&mut r.p, r.a & v)),
            M::Arr => self.read_into(mode, and_rotate_right),
            M::Axs => self.read_into(mode, |r, v| {
                let both = r.a & r.x;
                r.p.set(Status::CARRY, both >= v);
                r.x = zn(&mut r.p, both.wrapping_sub(v));
            }),
            M::Las => self.read_into(mode, |r, v| {
                let value = zn(&mut r.p, v & r.s);
                r.a = value;
                r.x = value;
                r.s = value;
            }),
            M::Xaa => self.read_into(mode, |r, v| {
                r.a = zn(&mut r.p, (r.a | UNSTABLE_MAGIC) & r.x & v);
            }),
            M::Ahx => self.store_and_high(mode, a & x),
            M::Shx => self.store_and_high(mode, x),
            M::Shy => self.store_and_high(mode, y),
            M::Tas => {
                self.cpu.regs.s = a & x;
                self.store_and_high(mode, a & x);
            }
            M::Jam => unreachable!("Exec::instruction stops before executing a JAM"),
            _ => unreachable!("Exec::execute runs the official instructions itself"),
        }
    }

    // --- Operand access ----------------------------------------------------

    /// Reads the operand of a load, arithmetic, logic or compare instruction
    /// and hands it to `op`.
    fn read_into(&mut self, mode: Mode, op: impl FnOnce(&mut Registers, u8)) {
        let value = match mode {
            Mode::Immediate => self.fetch(),
            Mode::Memory(memory) => {
                let addr = self.address(memory, Access::Read);
                self.read(addr)
            }
            Mode::Implied | Mode::Accumulator | Mode::Relative | Mode::Indirect => {
                unreachable!("Instruction::decode never pairs a read instruction with {mode:?}")
            }
        };
        op(&mut self.cpu.regs, value);
    }

    fn store(&mut self, mode: Mode, value: u8) {
        let Mode::Memory(memory) = mode else {
            unreachable!("Instruction::decode never pairs a store with {mode:?}");
        };
        let addr = self.address(memory, Access::Write);
        self.write(addr, value);
    }

    /// Applies `op` to the accumulator or to a byte in memory.
    ///
    /// In memory, the 6502 writes the unmodified byte back before writing the
    /// result: two write cycles to the same address.
    fn modify(&mut self, mode: Mode, op: Modify) {
        match mode {
            Mode::Accumulator => {
                self.dummy_read_pc();
                let regs = &mut self.cpu.regs;
                regs.a = op(&mut regs.p, regs.a);
            }
            Mode::Memory(memory) => {
                let addr = self.address(memory, Access::Write);
                let value = self.read(addr);
                self.write(addr, value);
                let result = op(&mut self.cpu.regs.p, value);
                self.write(addr, result);
            }
            Mode::Implied | Mode::Immediate | Mode::Relative | Mode::Indirect => {
                unreachable!("Instruction::decode never pairs a read-modify-write with {mode:?}")
            }
        }
    }

    /// The unofficial read-modify-writes: `op` on a byte in memory, as
    /// [`modify`](Self::modify) does, then `then` with the result and the
    /// registers, in the same cycles.
    fn modify_then(&mut self, mode: Mode, op: Modify, then: impl FnOnce(&mut Registers, u8)) {
        let Mode::Memory(memory) = mode else {
            unreachable!(
                "Instruction::decode pairs unofficial read-modify-writes only with memory"
            );
        };
        let addr = self.address(memory, Access::Write);
        let value = self.read(addr);
        self.write(addr, value);
        let result = op(&mut self.cpu.regs.p, value);
        self.write(addr, result);
        then(&mut self.cpu.regs, result);
    }

    /// `AHX`, `SHX`, `SHY` and `TAS`: an indexed store of `value` masked with
    /// one more than the high byte of the base address. When indexing crosses
    /// a page, the stored byte also replaces the address's high byte, because
    /// the chip computes both on the same lines.
    ///
    /// If DMA halts the CPU on the read before the write, the high byte is
    /// no longer on those lines when the write comes: the instruction stores
    /// `value` itself where an ordinary indexed store would (AccuracyCoin's
    /// tests of these instructions).
    fn store_and_high(&mut self, mode: Mode, value: u8) {
        let (base, index) = match mode {
            Mode::Memory(MemoryMode::AbsoluteX) => (self.fetch_word(), self.cpu.regs.x),
            Mode::Memory(MemoryMode::AbsoluteY) => (self.fetch_word(), self.cpu.regs.y),
            Mode::Memory(MemoryMode::IndirectY) => {
                let pointer = self.fetch();
                (self.read_zero_page_word(pointer), self.cpu.regs.y)
            }
            _ => unreachable!("Instruction::decode pairs AHX, SHX, SHY and TAS only with indexing"),
        };
        let [low, high] = base.to_le_bytes();
        let (low, crossed_page) = low.overflowing_add(index);
        let before = self.cpu.cycles;
        self.read(u16::from_le_bytes([low, high]));
        let halted = self.cpu.cycles - before > 1;
        if halted {
            self.write(base.wrapping_add(u16::from(index)), value);
        } else {
            let stored = value & high.wrapping_add(1);
            let high = if crossed_page { stored } else { high };
            self.write(u16::from_le_bytes([low, high]), stored);
        }
    }

    /// Resolves an operand address, making the mode's intermediate bus accesses.
    fn address(&mut self, mode: MemoryMode, access: Access) -> u16 {
        match mode {
            MemoryMode::ZeroPage => u16::from(self.fetch()),
            MemoryMode::ZeroPageX => self.zero_page_indexed(self.cpu.regs.x),
            MemoryMode::ZeroPageY => self.zero_page_indexed(self.cpu.regs.y),
            MemoryMode::Absolute => self.fetch_word(),
            MemoryMode::AbsoluteX => {
                let base = self.fetch_word();
                self.indexed(base, self.cpu.regs.x, access)
            }
            MemoryMode::AbsoluteY => {
                let base = self.fetch_word();
                self.indexed(base, self.cpu.regs.y, access)
            }
            MemoryMode::IndirectX => {
                let pointer = self.fetch();
                self.read(u16::from(pointer));
                self.read_zero_page_word(pointer.wrapping_add(self.cpu.regs.x))
            }
            MemoryMode::IndirectY => {
                let pointer = self.fetch();
                let base = self.read_zero_page_word(pointer);
                self.indexed(base, self.cpu.regs.y, access)
            }
        }
    }

    /// Adds an index to a page-zero base, wrapping within page zero. The CPU
    /// reads the unindexed address while it performs the addition.
    fn zero_page_indexed(&mut self, index: u8) -> u16 {
        let base = self.fetch();
        self.read(u16::from(base));
        u16::from(base.wrapping_add(index))
    }

    /// Adds an index to a 16-bit base.
    ///
    /// The 6502 adds to the low byte first and reads from the result before it
    /// has fixed up the high byte. That read is skipped only for reads that do
    /// not cross a page.
    fn indexed(&mut self, base: u16, index: u8, access: Access) -> u16 {
        let [low, high] = base.to_le_bytes();
        let (low, crossed_page) = low.overflowing_add(index);
        if crossed_page || access == Access::Write {
            self.read(u16::from_le_bytes([low, high]));
        }
        base.wrapping_add(u16::from(index))
    }

    // --- Control flow ------------------------------------------------------

    /// A taken branch costs one extra cycle, and a second if it crosses a page.
    ///
    /// A branch polls for interrupts as a two-cycle instruction does, on its
    /// first cycle, whether or not it is taken. A taken branch's extra cycle
    /// does not poll again, so an interrupt that arrives during it waits until
    /// after the next instruction; the page-crossing cycle does, and either
    /// poll is enough.
    fn branch(&mut self, taken: bool) {
        let offset = i8::from_ne_bytes([self.fetch()]);
        if !taken {
            return;
        }
        let first_poll = self.cpu.interrupts.poll_previous;
        self.dummy_read_pc();
        let pc = self.cpu.regs.pc;
        let target = pc.wrapping_add_signed(i16::from(offset));
        let [target_low, target_high] = target.to_le_bytes();
        let [_, pc_high] = pc.to_le_bytes();
        if target_high == pc_high {
            self.cpu.interrupts.poll_previous = first_poll;
        } else {
            self.read(u16::from_le_bytes([target_low, pc_high]));
            self.cpu.interrupts.poll_previous |= first_poll;
        }
        self.cpu.regs.pc = target;
    }

    fn jump(&mut self, mode: Mode) {
        self.cpu.regs.pc = match mode {
            Mode::Memory(MemoryMode::Absolute) => self.fetch_word(),
            // The pointer's high byte is read without carrying into the page,
            // so `JMP ($10FF)` reads from $10FF and $1000.
            Mode::Indirect => {
                let pointer = self.fetch_word();
                let [low, page] = pointer.to_le_bytes();
                let target_low = self.read(pointer);
                let target_high = self.read(u16::from_le_bytes([low.wrapping_add(1), page]));
                u16::from_le_bytes([target_low, target_high])
            }
            _ => unreachable!("Instruction::decode never pairs JMP with {mode:?}"),
        };
    }

    /// Pushes the address of the operand's last byte, not the next instruction.
    fn jump_to_subroutine(&mut self) {
        let target_low = self.fetch();
        self.peek_stack();
        let [pc_low, pc_high] = self.cpu.regs.pc.to_le_bytes();
        self.push(pc_high);
        self.push(pc_low);
        let target_high = self.read(self.cpu.regs.pc);
        self.cpu.regs.pc = u16::from_le_bytes([target_low, target_high]);
    }

    fn return_from_subroutine(&mut self) {
        let low = self.pull_after_dummy_reads();
        let high = self.pull();
        let pc = u16::from_le_bytes([low, high]);
        self.read(pc);
        self.cpu.regs.pc = pc.wrapping_add(1);
    }

    fn return_from_interrupt(&mut self) {
        let status = self.pull_after_dummy_reads();
        self.cpu.regs.p = Status::pulled(status);
        let low = self.pull();
        let high = self.pull();
        self.cpu.regs.pc = u16::from_le_bytes([low, high]);
    }

    /// `BRK` skips the byte after its opcode, so handlers return past it.
    fn brk(&mut self) {
        self.fetch();
        self.enter_handler(true);
    }

    /// The end of `BRK` and of the interrupt sequence: pushes the return
    /// address and status, then jumps through a vector.
    ///
    /// The vector is chosen after the return address is pushed, so an NMI
    /// that has arrived by then takes over a `BRK` or an IRQ (*interrupt
    /// hijacking*): the status is pushed as the sequence began it, with B set
    /// for `BRK`, but the NMI's handler runs, and that NMI is spent.
    fn enter_handler(&mut self, from_brk: bool) {
        let [pc_low, pc_high] = self.cpu.regs.pc.to_le_bytes();
        self.push(pc_high);
        self.push(pc_low);
        let vector = if self.cpu.interrupts.nmi_pending {
            self.cpu.interrupts.nmi_pending = false;
            NMI_VECTOR
        } else {
            IRQ_VECTOR
        };
        self.push(self.cpu.regs.p.pushed(from_brk));
        self.cpu.regs.p.insert(Status::INTERRUPT_DISABLE);
        self.cpu.regs.pc = self.read_word(vector);
        // The first instruction of a handler always runs before another
        // interrupt is taken.
        self.cpu.interrupts.poll_previous = false;
        self.cpu.interrupts.poll_current = false;
    }

    // --- Register-only and stack instructions -------------------------------

    /// A two-cycle instruction that only touches registers. The second cycle
    /// reads the next byte and discards it.
    fn implied(&mut self, op: impl FnOnce(&mut Registers)) {
        self.dummy_read_pc();
        op(&mut self.cpu.regs);
    }

    /// `PHA` and `PHP`: a dummy cycle, then the push.
    fn push_register(&mut self, value: u8) {
        self.dummy_read_pc();
        self.push(value);
    }

    /// `PLA` and `PLP`: two dummy cycles, the pull, then `op` on the result.
    fn pull_into(&mut self, op: impl FnOnce(&mut Registers, u8)) {
        let value = self.pull_after_dummy_reads();
        op(&mut self.cpu.regs, value);
    }

    // --- Bus cycles --------------------------------------------------------

    fn read(&mut self, addr: u16) -> u8 {
        self.read_as(addr, ReadKind::Data)
    }

    /// A CPU read cycle. A pending DMA halts the CPU here, because the 2A03
    /// can only halt its CPU on a read: the DMA runs first, then the read.
    fn read_as(&mut self, addr: u16, kind: ReadKind) -> u8 {
        if self.cpu.oam_dma.is_some() || self.bus.dmc_dma_request().is_some() {
            self.dma(addr);
        }
        self.cycle_read(addr, kind)
    }

    /// A CPU write cycle. A write to [`dma::OAM_DMA`] also reaches the 2A03's
    /// own DMA unit, which schedules a copy.
    fn write(&mut self, addr: u16, data: u8) {
        self.cycle_write(addr, data, WriteKind::Data);
        if addr == dma::OAM_DMA {
            self.cpu.oam_dma = Some(data);
        }
    }

    /// One read cycle on the bus, whoever is driving it.
    pub(super) fn cycle_read(&mut self, addr: u16, kind: ReadKind) -> u8 {
        let value = self.bus.read(addr, kind);
        self.end_cycle();
        value
    }

    /// One write cycle on the bus, whoever is driving it.
    pub(super) fn cycle_write(&mut self, addr: u16, data: u8, kind: WriteKind) {
        self.bus.write(addr, data, kind);
        self.end_cycle();
    }

    fn read_word(&mut self, addr: u16) -> u16 {
        let low = self.read(addr);
        let high = self.read(addr.wrapping_add(1));
        u16::from_le_bytes([low, high])
    }

    /// Reads a 16-bit pointer from page zero; the high byte wraps within the page.
    fn read_zero_page_word(&mut self, addr: u8) -> u16 {
        let low = self.read(u16::from(addr));
        let high = self.read(u16::from(addr.wrapping_add(1)));
        u16::from_le_bytes([low, high])
    }

    fn fetch(&mut self) -> u8 {
        let value = self.read(self.cpu.regs.pc);
        self.cpu.regs.pc = self.cpu.regs.pc.wrapping_add(1);
        value
    }

    fn fetch_word(&mut self) -> u16 {
        let low = self.fetch();
        let high = self.fetch();
        u16::from_le_bytes([low, high])
    }

    fn dummy_read_pc(&mut self) {
        self.read(self.cpu.regs.pc);
    }

    fn push(&mut self, value: u8) {
        self.write(stack_address(self.cpu.regs.s), value);
        self.cpu.regs.s = self.cpu.regs.s.wrapping_sub(1);
    }

    fn pull(&mut self) -> u8 {
        self.cpu.regs.s = self.cpu.regs.s.wrapping_add(1);
        self.read(stack_address(self.cpu.regs.s))
    }

    /// Reads the current stack slot without moving the stack pointer.
    fn peek_stack(&mut self) {
        self.read(stack_address(self.cpu.regs.s));
    }

    /// The first pull of `PLA`, `PLP`, `RTS` and `RTI`: two dummy cycles, then the pull.
    fn pull_after_dummy_reads(&mut self) -> u8 {
        self.dummy_read_pc();
        self.peek_stack();
        self.pull()
    }

    /// Bookkeeping at the end of every bus cycle: count it and sample the
    /// interrupt lines. The edge detector keeps sampling while DMA has the
    /// CPU halted, so an NMI raised during a DMA is not lost.
    fn end_cycle(&mut self) {
        self.cpu.cycles += 1;
        let nmi = self.bus.nmi_asserted();
        let irq = self.bus.irq_asserted() && !self.cpu.regs.p.contains(Status::INTERRUPT_DISABLE);
        let interrupts = &mut self.cpu.interrupts;
        if nmi && !interrupts.nmi_line {
            interrupts.nmi_pending = true;
        }
        interrupts.nmi_line = nmi;
        interrupts.poll_previous = interrupts.poll_current;
        interrupts.poll_current = interrupts.nmi_pending || irq;
    }
}

const fn stack_address(s: u8) -> u16 {
    u16::from_le_bytes([s, STACK_PAGE])
}

/// Sets Z and N from `value` and passes it through.
fn zn(p: &mut Status, value: u8) -> u8 {
    p.set_zn(value);
    value
}

fn add_with_carry(regs: &mut Registers, value: u8) {
    let carry_in = u16::from(regs.p.contains(Status::CARRY));
    let [result, carry_out] = (u16::from(regs.a) + u16::from(value) + carry_in).to_le_bytes();
    regs.p.set(Status::CARRY, carry_out != 0);
    // Overflow: both inputs share a sign that the result does not.
    regs.p.set(
        Status::OVERFLOW,
        (regs.a ^ result) & (value ^ result) & 0x80 != 0,
    );
    regs.a = zn(&mut regs.p, result);
}

fn compare(p: &mut Status, register: u8, value: u8) {
    p.set(Status::CARRY, register >= value);
    p.set_zn(register.wrapping_sub(value));
}

fn bit_test(regs: &mut Registers, value: u8) {
    regs.p.set(Status::ZERO, regs.a & value == 0);
    regs.p.set(Status::OVERFLOW, value & 0x40 != 0);
    regs.p.set(Status::NEGATIVE, value & 0x80 != 0);
}

fn shift_left(p: &mut Status, value: u8) -> u8 {
    p.set(Status::CARRY, value & 0x80 != 0);
    zn(p, value << 1)
}

fn shift_right(p: &mut Status, value: u8) -> u8 {
    p.set(Status::CARRY, value & 0x01 != 0);
    zn(p, value >> 1)
}

fn rotate_left(p: &mut Status, value: u8) -> u8 {
    let carry_in = u8::from(p.contains(Status::CARRY));
    p.set(Status::CARRY, value & 0x80 != 0);
    zn(p, (value << 1) | carry_in)
}

fn rotate_right(p: &mut Status, value: u8) -> u8 {
    let carry_in = u8::from(p.contains(Status::CARRY)) << 7;
    p.set(Status::CARRY, value & 0x01 != 0);
    zn(p, (value >> 1) | carry_in)
}

/// `ARR`: AND, then rotate A right, with C and V taken from bits 6 and 5
/// of the result, as the adder left them.
fn and_rotate_right(regs: &mut Registers, value: u8) {
    let carry_in = u8::from(regs.p.contains(Status::CARRY)) << 7;
    let result = ((regs.a & value) >> 1) | carry_in;
    regs.a = zn(&mut regs.p, result);
    regs.p.set(Status::CARRY, result & 0x40 != 0);
    regs.p
        .set(Status::OVERFLOW, ((result >> 6) ^ (result >> 5)) & 1 != 0);
}

fn increment(p: &mut Status, value: u8) -> u8 {
    zn(p, value.wrapping_add(1))
}

fn decrement(p: &mut Status, value: u8) -> u8 {
    zn(p, value.wrapping_sub(1))
}
