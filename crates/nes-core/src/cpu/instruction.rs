//! Decoding opcodes into instructions.
//!
//! All 256 opcodes decode. 151 are the official instructions; the other 105
//! are what the NMOS 6502's decoder does with the rest, which some NES games
//! use. Their names follow NESdev's.
//!
//! References:
//! - <https://www.nesdev.org/wiki/Instruction_reference>
//! - <https://www.nesdev.org/wiki/CPU_unofficial_opcodes>
//! - <https://www.nesdev.org/wiki/Programming_with_unofficial_opcodes>

use std::fmt;

/// The 56 official 6502 instructions, then the unofficial ones.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
#[expect(missing_docs, reason = "variants are the standard 6502 mnemonics")]
pub enum Mnemonic {
    Adc,
    And,
    Asl,
    Bcc,
    Bcs,
    Beq,
    Bit,
    Bmi,
    Bne,
    Bpl,
    Brk,
    Bvc,
    Bvs,
    Clc,
    Cld,
    Cli,
    Clv,
    Cmp,
    Cpx,
    Cpy,
    Dec,
    Dex,
    Dey,
    Eor,
    Inc,
    Inx,
    Iny,
    Jmp,
    Jsr,
    Lda,
    Ldx,
    Ldy,
    Lsr,
    Nop,
    Ora,
    Pha,
    Php,
    Pla,
    Plp,
    Rol,
    Ror,
    Rti,
    Rts,
    Sbc,
    Sec,
    Sed,
    Sei,
    Sta,
    Stx,
    Sty,
    Tax,
    Tay,
    Tsx,
    Txa,
    Txs,
    Tya,

    // Unofficial: a read-modify-write, then an operation on A with the result.
    Slo,
    Rla,
    Sre,
    Rra,
    Dcp,
    Isc,
    // Unofficial: loads, stores and immediate operations.
    Lax,
    Sax,
    Anc,
    Alr,
    Arr,
    Axs,
    Las,
    // Unofficial and unstable: they depend on analog effects inside the chip.
    Xaa,
    Ahx,
    Shx,
    Shy,
    Tas,
    /// Halts the CPU until it is reset.
    Jam,
}

impl Mnemonic {
    /// The upper-case assembler name, e.g. `"LDA"`.
    #[must_use]
    pub const fn name(self) -> &'static str {
        match self {
            Self::Adc => "ADC",
            Self::And => "AND",
            Self::Asl => "ASL",
            Self::Bcc => "BCC",
            Self::Bcs => "BCS",
            Self::Beq => "BEQ",
            Self::Bit => "BIT",
            Self::Bmi => "BMI",
            Self::Bne => "BNE",
            Self::Bpl => "BPL",
            Self::Brk => "BRK",
            Self::Bvc => "BVC",
            Self::Bvs => "BVS",
            Self::Clc => "CLC",
            Self::Cld => "CLD",
            Self::Cli => "CLI",
            Self::Clv => "CLV",
            Self::Cmp => "CMP",
            Self::Cpx => "CPX",
            Self::Cpy => "CPY",
            Self::Dec => "DEC",
            Self::Dex => "DEX",
            Self::Dey => "DEY",
            Self::Eor => "EOR",
            Self::Inc => "INC",
            Self::Inx => "INX",
            Self::Iny => "INY",
            Self::Jmp => "JMP",
            Self::Jsr => "JSR",
            Self::Lda => "LDA",
            Self::Ldx => "LDX",
            Self::Ldy => "LDY",
            Self::Lsr => "LSR",
            Self::Nop => "NOP",
            Self::Ora => "ORA",
            Self::Pha => "PHA",
            Self::Php => "PHP",
            Self::Pla => "PLA",
            Self::Plp => "PLP",
            Self::Rol => "ROL",
            Self::Ror => "ROR",
            Self::Rti => "RTI",
            Self::Rts => "RTS",
            Self::Sbc => "SBC",
            Self::Sec => "SEC",
            Self::Sed => "SED",
            Self::Sei => "SEI",
            Self::Sta => "STA",
            Self::Stx => "STX",
            Self::Sty => "STY",
            Self::Tax => "TAX",
            Self::Tay => "TAY",
            Self::Tsx => "TSX",
            Self::Txa => "TXA",
            Self::Txs => "TXS",
            Self::Tya => "TYA",
            Self::Slo => "SLO",
            Self::Rla => "RLA",
            Self::Sre => "SRE",
            Self::Rra => "RRA",
            Self::Dcp => "DCP",
            Self::Isc => "ISC",
            Self::Lax => "LAX",
            Self::Sax => "SAX",
            Self::Anc => "ANC",
            Self::Alr => "ALR",
            Self::Arr => "ARR",
            Self::Axs => "AXS",
            Self::Las => "LAS",
            Self::Xaa => "XAA",
            Self::Ahx => "AHX",
            Self::Shx => "SHX",
            Self::Shy => "SHY",
            Self::Tas => "TAS",
            Self::Jam => "JAM",
        }
    }
}

/// Addressing modes that name a location in memory.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum MemoryMode {
    /// `$nn`: an address in page zero.
    ZeroPage,
    /// `$nn,X`: page-zero address plus X, wrapping within page zero.
    ZeroPageX,
    /// `$nn,Y`: page-zero address plus Y, wrapping within page zero.
    ZeroPageY,
    /// `$nnnn`: a full 16-bit address.
    Absolute,
    /// `$nnnn,X`: 16-bit address plus X.
    AbsoluteX,
    /// `$nnnn,Y`: 16-bit address plus Y.
    AbsoluteY,
    /// `($nn,X)`: pointer in page zero at operand plus X.
    IndirectX,
    /// `($nn),Y`: pointer in page zero, plus Y.
    IndirectY,
}

/// How an instruction finds its operand.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Mode {
    /// No operand.
    Implied,
    /// Operates on the accumulator (`ASL A`).
    Accumulator,
    /// `#$nn`: the operand byte itself.
    Immediate,
    /// A signed 8-bit branch offset.
    Relative,
    /// `($nnnn)`: `JMP` through a 16-bit pointer.
    Indirect,
    /// An operand in memory.
    Memory(MemoryMode),
}

impl Mode {
    /// Number of operand bytes following the opcode.
    #[must_use]
    pub const fn operand_len(self) -> u8 {
        match self {
            Self::Implied | Self::Accumulator => 0,
            Self::Immediate
            | Self::Relative
            | Self::Memory(
                MemoryMode::ZeroPage
                | MemoryMode::ZeroPageX
                | MemoryMode::ZeroPageY
                | MemoryMode::IndirectX
                | MemoryMode::IndirectY,
            ) => 1,
            Self::Indirect
            | Self::Memory(MemoryMode::Absolute | MemoryMode::AbsoluteX | MemoryMode::AbsoluteY) => {
                2
            }
        }
    }
}

impl fmt::Display for Mode {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::Implied => "",
            Self::Accumulator => "A",
            Self::Immediate => "#imm",
            Self::Relative => "rel",
            Self::Indirect => "(abs)",
            Self::Memory(MemoryMode::ZeroPage) => "zp",
            Self::Memory(MemoryMode::ZeroPageX) => "zp,X",
            Self::Memory(MemoryMode::ZeroPageY) => "zp,Y",
            Self::Memory(MemoryMode::Absolute) => "abs",
            Self::Memory(MemoryMode::AbsoluteX) => "abs,X",
            Self::Memory(MemoryMode::AbsoluteY) => "abs,Y",
            Self::Memory(MemoryMode::IndirectX) => "(zp,X)",
            Self::Memory(MemoryMode::IndirectY) => "(zp),Y",
        })
    }
}

/// A decoded opcode: what to do and where the operand comes from.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct Instruction {
    /// The operation.
    pub mnemonic: Mnemonic,
    /// How the operand is addressed.
    pub mode: Mode,
    /// Whether the opcode is one of the 151 the 6502 was documented with.
    pub official: bool,
}

impl Instruction {
    /// Decodes an opcode. Every byte is some instruction.
    #[must_use]
    pub const fn decode(opcode: u8) -> Self {
        if let Some((mnemonic, mode)) = Self::official(opcode) {
            Self {
                mnemonic,
                mode,
                official: true,
            }
        } else {
            let (mnemonic, mode) = Self::unofficial(opcode);
            Self {
                mnemonic,
                mode,
                official: false,
            }
        }
    }

    /// Whether the instruction locks the CPU up.
    #[must_use]
    pub const fn jams(self) -> bool {
        matches!(self.mnemonic, Mnemonic::Jam)
    }

    /// The 151 official opcodes.
    #[rustfmt::skip]
    const fn official(opcode: u8) -> Option<(Mnemonic, Mode)> {
        use Mnemonic as M;
        const IMP: Mode = Mode::Implied;
        const ACC: Mode = Mode::Accumulator;
        const IMM: Mode = Mode::Immediate;
        const REL: Mode = Mode::Relative;
        const IND: Mode = Mode::Indirect;
        const ZP: Mode = Mode::Memory(MemoryMode::ZeroPage);
        const ZPX: Mode = Mode::Memory(MemoryMode::ZeroPageX);
        const ZPY: Mode = Mode::Memory(MemoryMode::ZeroPageY);
        const ABS: Mode = Mode::Memory(MemoryMode::Absolute);
        const ABX: Mode = Mode::Memory(MemoryMode::AbsoluteX);
        const ABY: Mode = Mode::Memory(MemoryMode::AbsoluteY);
        const IZX: Mode = Mode::Memory(MemoryMode::IndirectX);
        const IZY: Mode = Mode::Memory(MemoryMode::IndirectY);

        let (mnemonic, mode) = match opcode {
            0x69 => (M::Adc, IMM), 0x65 => (M::Adc, ZP), 0x75 => (M::Adc, ZPX), 0x6D => (M::Adc, ABS),
            0x7D => (M::Adc, ABX), 0x79 => (M::Adc, ABY), 0x61 => (M::Adc, IZX), 0x71 => (M::Adc, IZY),
            0x29 => (M::And, IMM), 0x25 => (M::And, ZP), 0x35 => (M::And, ZPX), 0x2D => (M::And, ABS),
            0x3D => (M::And, ABX), 0x39 => (M::And, ABY), 0x21 => (M::And, IZX), 0x31 => (M::And, IZY),
            0x0A => (M::Asl, ACC), 0x06 => (M::Asl, ZP), 0x16 => (M::Asl, ZPX), 0x0E => (M::Asl, ABS),
            0x1E => (M::Asl, ABX),
            0x90 => (M::Bcc, REL), 0xB0 => (M::Bcs, REL), 0xF0 => (M::Beq, REL), 0x30 => (M::Bmi, REL),
            0xD0 => (M::Bne, REL), 0x10 => (M::Bpl, REL), 0x50 => (M::Bvc, REL), 0x70 => (M::Bvs, REL),
            0x24 => (M::Bit, ZP), 0x2C => (M::Bit, ABS),
            0x00 => (M::Brk, IMP),
            0x18 => (M::Clc, IMP), 0xD8 => (M::Cld, IMP), 0x58 => (M::Cli, IMP), 0xB8 => (M::Clv, IMP),
            0xC9 => (M::Cmp, IMM), 0xC5 => (M::Cmp, ZP), 0xD5 => (M::Cmp, ZPX), 0xCD => (M::Cmp, ABS),
            0xDD => (M::Cmp, ABX), 0xD9 => (M::Cmp, ABY), 0xC1 => (M::Cmp, IZX), 0xD1 => (M::Cmp, IZY),
            0xE0 => (M::Cpx, IMM), 0xE4 => (M::Cpx, ZP), 0xEC => (M::Cpx, ABS),
            0xC0 => (M::Cpy, IMM), 0xC4 => (M::Cpy, ZP), 0xCC => (M::Cpy, ABS),
            0xC6 => (M::Dec, ZP), 0xD6 => (M::Dec, ZPX), 0xCE => (M::Dec, ABS), 0xDE => (M::Dec, ABX),
            0xCA => (M::Dex, IMP), 0x88 => (M::Dey, IMP),
            0x49 => (M::Eor, IMM), 0x45 => (M::Eor, ZP), 0x55 => (M::Eor, ZPX), 0x4D => (M::Eor, ABS),
            0x5D => (M::Eor, ABX), 0x59 => (M::Eor, ABY), 0x41 => (M::Eor, IZX), 0x51 => (M::Eor, IZY),
            0xE6 => (M::Inc, ZP), 0xF6 => (M::Inc, ZPX), 0xEE => (M::Inc, ABS), 0xFE => (M::Inc, ABX),
            0xE8 => (M::Inx, IMP), 0xC8 => (M::Iny, IMP),
            0x4C => (M::Jmp, ABS), 0x6C => (M::Jmp, IND),
            0x20 => (M::Jsr, ABS),
            0xA9 => (M::Lda, IMM), 0xA5 => (M::Lda, ZP), 0xB5 => (M::Lda, ZPX), 0xAD => (M::Lda, ABS),
            0xBD => (M::Lda, ABX), 0xB9 => (M::Lda, ABY), 0xA1 => (M::Lda, IZX), 0xB1 => (M::Lda, IZY),
            0xA2 => (M::Ldx, IMM), 0xA6 => (M::Ldx, ZP), 0xB6 => (M::Ldx, ZPY), 0xAE => (M::Ldx, ABS),
            0xBE => (M::Ldx, ABY),
            0xA0 => (M::Ldy, IMM), 0xA4 => (M::Ldy, ZP), 0xB4 => (M::Ldy, ZPX), 0xAC => (M::Ldy, ABS),
            0xBC => (M::Ldy, ABX),
            0x4A => (M::Lsr, ACC), 0x46 => (M::Lsr, ZP), 0x56 => (M::Lsr, ZPX), 0x4E => (M::Lsr, ABS),
            0x5E => (M::Lsr, ABX),
            0xEA => (M::Nop, IMP),
            0x09 => (M::Ora, IMM), 0x05 => (M::Ora, ZP), 0x15 => (M::Ora, ZPX), 0x0D => (M::Ora, ABS),
            0x1D => (M::Ora, ABX), 0x19 => (M::Ora, ABY), 0x01 => (M::Ora, IZX), 0x11 => (M::Ora, IZY),
            0x48 => (M::Pha, IMP), 0x08 => (M::Php, IMP), 0x68 => (M::Pla, IMP), 0x28 => (M::Plp, IMP),
            0x2A => (M::Rol, ACC), 0x26 => (M::Rol, ZP), 0x36 => (M::Rol, ZPX), 0x2E => (M::Rol, ABS),
            0x3E => (M::Rol, ABX),
            0x6A => (M::Ror, ACC), 0x66 => (M::Ror, ZP), 0x76 => (M::Ror, ZPX), 0x6E => (M::Ror, ABS),
            0x7E => (M::Ror, ABX),
            0x40 => (M::Rti, IMP), 0x60 => (M::Rts, IMP),
            0xE9 => (M::Sbc, IMM), 0xE5 => (M::Sbc, ZP), 0xF5 => (M::Sbc, ZPX), 0xED => (M::Sbc, ABS),
            0xFD => (M::Sbc, ABX), 0xF9 => (M::Sbc, ABY), 0xE1 => (M::Sbc, IZX), 0xF1 => (M::Sbc, IZY),
            0x38 => (M::Sec, IMP), 0xF8 => (M::Sed, IMP), 0x78 => (M::Sei, IMP),
            0x85 => (M::Sta, ZP), 0x95 => (M::Sta, ZPX), 0x8D => (M::Sta, ABS), 0x9D => (M::Sta, ABX),
            0x99 => (M::Sta, ABY), 0x81 => (M::Sta, IZX), 0x91 => (M::Sta, IZY),
            0x86 => (M::Stx, ZP), 0x96 => (M::Stx, ZPY), 0x8E => (M::Stx, ABS),
            0x84 => (M::Sty, ZP), 0x94 => (M::Sty, ZPX), 0x8C => (M::Sty, ABS),
            0xAA => (M::Tax, IMP), 0xA8 => (M::Tay, IMP), 0xBA => (M::Tsx, IMP),
            0x8A => (M::Txa, IMP), 0x9A => (M::Txs, IMP), 0x98 => (M::Tya, IMP),
            _ => return None,
        };
        Some((mnemonic, mode))
    }

    /// The 105 unofficial opcodes: every byte [`official`](Self::official)
    /// does not decode.
    #[rustfmt::skip]
    const fn unofficial(opcode: u8) -> (Mnemonic, Mode) {
        use Mnemonic as M;
        const IMP: Mode = Mode::Implied;
        const IMM: Mode = Mode::Immediate;
        const ZP: Mode = Mode::Memory(MemoryMode::ZeroPage);
        const ZPX: Mode = Mode::Memory(MemoryMode::ZeroPageX);
        const ZPY: Mode = Mode::Memory(MemoryMode::ZeroPageY);
        const ABS: Mode = Mode::Memory(MemoryMode::Absolute);
        const ABX: Mode = Mode::Memory(MemoryMode::AbsoluteX);
        const ABY: Mode = Mode::Memory(MemoryMode::AbsoluteY);
        const IZX: Mode = Mode::Memory(MemoryMode::IndirectX);
        const IZY: Mode = Mode::Memory(MemoryMode::IndirectY);

        match opcode {
            0x07 => (M::Slo, ZP), 0x17 => (M::Slo, ZPX), 0x0F => (M::Slo, ABS), 0x1F => (M::Slo, ABX),
            0x1B => (M::Slo, ABY), 0x03 => (M::Slo, IZX), 0x13 => (M::Slo, IZY),
            0x27 => (M::Rla, ZP), 0x37 => (M::Rla, ZPX), 0x2F => (M::Rla, ABS), 0x3F => (M::Rla, ABX),
            0x3B => (M::Rla, ABY), 0x23 => (M::Rla, IZX), 0x33 => (M::Rla, IZY),
            0x47 => (M::Sre, ZP), 0x57 => (M::Sre, ZPX), 0x4F => (M::Sre, ABS), 0x5F => (M::Sre, ABX),
            0x5B => (M::Sre, ABY), 0x43 => (M::Sre, IZX), 0x53 => (M::Sre, IZY),
            0x67 => (M::Rra, ZP), 0x77 => (M::Rra, ZPX), 0x6F => (M::Rra, ABS), 0x7F => (M::Rra, ABX),
            0x7B => (M::Rra, ABY), 0x63 => (M::Rra, IZX), 0x73 => (M::Rra, IZY),
            0xC7 => (M::Dcp, ZP), 0xD7 => (M::Dcp, ZPX), 0xCF => (M::Dcp, ABS), 0xDF => (M::Dcp, ABX),
            0xDB => (M::Dcp, ABY), 0xC3 => (M::Dcp, IZX), 0xD3 => (M::Dcp, IZY),
            0xE7 => (M::Isc, ZP), 0xF7 => (M::Isc, ZPX), 0xEF => (M::Isc, ABS), 0xFF => (M::Isc, ABX),
            0xFB => (M::Isc, ABY), 0xE3 => (M::Isc, IZX), 0xF3 => (M::Isc, IZY),
            0xA7 => (M::Lax, ZP), 0xB7 => (M::Lax, ZPY), 0xAF => (M::Lax, ABS), 0xBF => (M::Lax, ABY),
            0xA3 => (M::Lax, IZX), 0xB3 => (M::Lax, IZY), 0xAB => (M::Lax, IMM),
            0x87 => (M::Sax, ZP), 0x97 => (M::Sax, ZPY), 0x8F => (M::Sax, ABS), 0x83 => (M::Sax, IZX),
            0x0B | 0x2B => (M::Anc, IMM),
            0x4B => (M::Alr, IMM), 0x6B => (M::Arr, IMM), 0xCB => (M::Axs, IMM), 0xEB => (M::Sbc, IMM),
            0xBB => (M::Las, ABY),
            0x8B => (M::Xaa, IMM),
            0x93 => (M::Ahx, IZY), 0x9F => (M::Ahx, ABY),
            0x9E => (M::Shx, ABY), 0x9C => (M::Shy, ABX), 0x9B => (M::Tas, ABY),
            0x1A | 0x3A | 0x5A | 0x7A | 0xDA | 0xFA => (M::Nop, IMP),
            0x80 | 0x82 | 0x89 | 0xC2 | 0xE2 => (M::Nop, IMM),
            0x04 | 0x44 | 0x64 => (M::Nop, ZP),
            0x14 | 0x34 | 0x54 | 0x74 | 0xD4 | 0xF4 => (M::Nop, ZPX),
            0x0C => (M::Nop, ABS),
            0x1C | 0x3C | 0x5C | 0x7C | 0xDC | 0xFC => (M::Nop, ABX),
            // The rest: $02, $12, $22, $32, $42, $52, $62, $72, $92, $B2,
            // $D2 and $F2, and any byte `official` decodes, which never reach here.
            _ => (M::Jam, IMP),
        }
    }
}

impl fmt::Display for Instruction {
    /// Writes the mnemonic and mode, marking unofficial opcodes with `*` as
    /// nestest's log does: `LDA abs,X`, `*SLO zp`.
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        if !self.official {
            f.write_str("*")?;
        }
        f.write_str(self.mnemonic.name())?;
        match self.mode {
            Mode::Implied => Ok(()),
            mode => write!(f, " {mode}"),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn count(test: impl Fn(Instruction) -> bool) -> usize {
        (0..=u8::MAX)
            .map(Instruction::decode)
            .filter(|&instruction| test(instruction))
            .count()
    }

    #[test]
    fn decodes_151_official_opcodes_and_105_others() {
        assert_eq!(count(|instruction| instruction.official), 151);
        assert_eq!(count(|instruction| !instruction.official), 105);
        assert_eq!(count(Instruction::jams), 12);
        assert_eq!(
            count(|instruction| !instruction.official && instruction.mnemonic == Mnemonic::Nop),
            27
        );
    }

    #[test]
    fn displays_mnemonic_and_mode() {
        let lda = Instruction::decode(0xBD);
        assert_eq!(lda.to_string(), "LDA abs,X");
        assert_eq!(lda.mode.operand_len(), 2);
        assert_eq!(Instruction::decode(0xEA).to_string(), "NOP");
        assert_eq!(Instruction::decode(0x07).to_string(), "*SLO zp");
        assert_eq!(Instruction::decode(0xEB).to_string(), "*SBC #imm");
    }
}
