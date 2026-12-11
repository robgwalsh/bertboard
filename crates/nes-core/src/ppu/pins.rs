//! The PPU's eight shared pins, which carry the low byte of an address and
//! then the data, and the octal latch outside the chip that holds the low
//! byte while the data is read.
//!
//! Every read takes two dots. On the first, ALE is high: the address goes
//! out, its low byte into the latch. On the second the PPU reads from the
//! high bits it drives then and the low byte in the latch. Rendering keeps
//! this cadence on every dot (odd dots latch, even dots read), and a `$2007`
//! read runs its own beside it, a dot after the CPU's read ends: latch `v`,
//! wait a dot, read into the buffer. When the two meet on one dot, rendering
//! wins an address, a read is shared, and ALE during a read feeds the pins
//! back into the latch: AccuracyCoin's `$2007` Stress Test, ALE + Read and
//! Hybrid Addresses, and blargg's `double_2007_read`.
//!
//! References: <https://www.nesdev.org/wiki/PPU_pinout>,
//! <https://www.nesdev.org/wiki/PPU_rendering>, AccuracyCoin's notes on the
//! PPU DATA state machine.

use serde::{Deserialize, Serialize};

use super::VideoMemory;

/// The dot after a `$2007` read on which the machine latches `v`, counting
/// the dot that ends the CPU's cycle as 1.
const LATCH_DOT: u8 = 3;
/// The dot on which it reads into the buffer.
const READ_DOT: u8 = 5;
/// The dot on which a `$2007` write's machine writes the byte, having
/// latched `v` on [`LATCH_DOT`] too.
const WRITE_DOT: u8 = 4;
/// The dot at whose end `v` moves on after a `$2007` access. Unlike the
/// read, this is never cancelled: each access steps `v` once.
const STEP_DOT: u8 = 4;

/// The shared pins and the octal latch.
#[derive(Clone, Copy, Default, Serialize, Deserialize)]
pub(super) struct Pins {
    /// The low byte of the address, held for the read.
    latch: u8,
    /// What the pins carry now: the last low byte sent or byte read.
    pins: u8,
}

impl Pins {
    /// ALE: `address` goes out and its low byte into the latch.
    pub(super) fn latch(&mut self, address: u16, memory: &mut impl VideoMemory) {
        let [low, _] = address.to_le_bytes();
        self.latch = low;
        self.pins = low;
        memory.set_address(address);
    }

    /// A read from the high bits of `address` and the latched low byte.
    pub(super) fn read(&mut self, address: u16, memory: &mut impl VideoMemory) -> u8 {
        let [_, high] = address.to_le_bytes();
        let data = memory.read(u16::from_le_bytes([self.latch, high]));
        self.pins = data;
        data
    }

    /// ALE and a read on the same dot: the latch takes what is on the pins,
    /// and the read goes through it. The feedback settles at once only when
    /// the byte read is the byte latched; this models the settled case.
    pub(super) fn read_latching(&mut self, address: u16, memory: &mut impl VideoMemory) -> u8 {
        self.latch = self.pins;
        self.read(address, memory)
    }
}

/// What the `$2007` read state machine does on a dot.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(super) enum DataStep {
    /// ALE with the address read.
    Latch(u16),
    /// The read into the buffer.
    Read(u16),
}

/// The `$2007` read state machine.
#[derive(Clone, Copy, Default, Serialize, Deserialize)]
pub(super) struct DataReader {
    /// The address being read, latched on [`LATCH_DOT`].
    address: u16,
    /// Dots since the CPU's read, while the machine runs.
    dots: Option<u8>,
}

impl DataReader {
    /// A `$2007` read, which starts the machine again.
    pub(super) fn start(&mut self) {
        self.dots = Some(0);
    }

    /// Moves on a dot: what the machine does on it. `address` is where `v`
    /// points now, which it latches.
    pub(super) fn step(&mut self, address: u16) -> Option<DataStep> {
        let dots = self.dots? + 1;
        self.dots = (dots < READ_DOT).then_some(dots);
        match dots {
            LATCH_DOT => {
                self.address = address;
                Some(DataStep::Latch(address))
            }
            READ_DOT => Some(DataStep::Read(self.address)),
            _ => None,
        }
    }
}

/// The `$2007` write state machine, beside the read one: it latches `v` and
/// then writes the byte there.
#[derive(Clone, Copy, Default, Serialize, Deserialize)]
pub(super) struct DataWriter {
    address: u16,
    data: u8,
    /// Dots since the CPU's write, while the machine runs.
    dots: Option<u8>,
}

impl DataWriter {
    /// A `$2007` write of `data`, which starts the machine again.
    pub(super) fn start(&mut self, data: u8) {
        self.data = data;
        self.dots = Some(0);
    }

    /// Moves on a dot: the address and byte to write on it, if it writes.
    /// `address` is where `v` points now.
    pub(super) fn step(&mut self, address: u16) -> Option<(u16, u8)> {
        let dots = self.dots? + 1;
        self.dots = (dots < WRITE_DOT).then_some(dots);
        if dots == LATCH_DOT {
            self.address = address;
        }
        (dots == WRITE_DOT).then_some((self.address, self.data))
    }
}

/// The steps of `v` that `$2007` accesses still owe.
#[derive(Clone, Copy, Default, Serialize, Deserialize)]
pub(super) struct AddressSteps {
    /// Dots until `v` steps, for each access that has yet to step it
    /// (accesses are at least 3 dots apart, so two at most); 0 when free.
    dots: [u8; 2],
}

impl AddressSteps {
    /// An access, which steps `v` on [`STEP_DOT`].
    pub(super) fn owe(&mut self) {
        if let Some(free) = self.dots.iter_mut().find(|dots| **dots == 0) {
            *free = STEP_DOT;
        }
    }

    /// Ends a dot: how many times `v` steps now.
    pub(super) fn due(&mut self) -> usize {
        let mut due = 0;
        for dots in &mut self.dots {
            if *dots > 0 {
                *dots -= 1;
                if *dots == 0 {
                    due += 1;
                }
            }
        }
        due
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Memory([u8; 0x4000], Vec<u16>);

    impl VideoMemory for Memory {
        fn read(&mut self, addr: u16) -> u8 {
            self.0[usize::from(addr)]
        }
        fn write(&mut self, addr: u16, data: u8) {
            self.0[usize::from(addr)] = data;
        }
        fn set_address(&mut self, addr: u16) {
            self.1.push(addr);
        }
        fn peek(&self, addr: u16) -> u8 {
            self.0[usize::from(addr)]
        }
    }

    fn memory() -> Memory {
        let mut bytes = [0; 0x4000];
        for (address, byte) in bytes.iter_mut().enumerate() {
            *byte = u8::try_from(address % 251).unwrap_or(0);
        }
        Memory(bytes, Vec::new())
    }

    #[test]
    fn a_read_takes_the_high_bits_now_and_the_low_byte_latched() {
        let mut memory = memory();
        let mut pins = Pins::default();
        pins.latch(0x2C19, &mut memory);
        assert_eq!(memory.1, [0x2C19]);
        assert_eq!(pins.read(0x2F00, &mut memory), memory.0[0x2F19]);
    }

    #[test]
    fn ale_during_a_read_latches_the_byte_on_the_pins() {
        let mut memory = memory();
        memory.0[0x2FC7] = 0xFF;
        let mut pins = Pins::default();
        pins.latch(0x2FC7, &mut memory);
        assert_eq!(pins.read(0x2FC7, &mut memory), 0xFF);
        pins.read_latching(0x0F03, &mut memory);
        assert_eq!(pins.read(0x0F03, &mut memory), memory.0[0x0FFF]);
    }

    #[test]
    fn the_machine_latches_on_its_third_dot_and_reads_on_its_fifth() {
        let mut reader = DataReader::default();
        assert_eq!(reader.step(0x0123), None);
        reader.start();
        let steps: Vec<_> = (0..7).map(|dot| reader.step(0x0120 + dot)).collect();
        assert_eq!(
            steps,
            [
                None,
                None,
                Some(DataStep::Latch(0x0122)),
                None,
                Some(DataStep::Read(0x0122)),
                None,
                None
            ]
        );
    }

    #[test]
    fn a_write_latches_v_and_then_writes() {
        let mut writer = DataWriter::default();
        writer.start(9);
        let steps: Vec<_> = (0..5).map(|dot| writer.step(0x0120 + dot)).collect();
        assert_eq!(steps, [None, None, None, Some((0x0122, 9)), None]);
    }

    #[test]
    fn every_access_steps_v_once() {
        let mut steps = AddressSteps::default();
        let mut due = Vec::new();
        for dot in 0..12 {
            if dot % 3 == 0 && dot < 6 {
                steps.owe();
            }
            due.push(steps.due());
        }
        assert_eq!(due, [0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0]);
    }
}
