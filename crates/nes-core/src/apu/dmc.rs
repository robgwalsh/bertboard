//! The delta modulation channel (DMC): plays 1-bit delta-encoded samples that
//! it fetches from CPU memory by DMA, one byte at a time.
//!
//! The channel asks for a byte when its one-byte sample buffer empties and
//! the sample has bytes left. The CPU's DMA unit does the fetch (see
//! `cpu/dma.rs`) and hands the byte back with [`Dmc::complete_dma`]. The
//! request is held back until the cycle the hardware would halt the CPU on:
//!
//! - A *load* after a `$4015` write starts a sample: the get cycle of the
//!   second APU cycle after the write. No other DMA starts before it.
//! - A *reload* when the output unit empties the buffer, which its timer
//!   does on a get cycle: the next cycle, a put.
//!
//! Once asked for, a DMA happens even if the sample is stopped before it
//! starts. If the sample stopped (by a `$4015` write, or by fetching its
//! last byte) in the APU cycle before a reload would have been asked for,
//! the DMA unit still halts the CPU, but only for that one cycle, and not
//! at all if the CPU is writing then: an *aborted* DMA.
//!
//! References: <https://www.nesdev.org/wiki/APU_DMC>,
//! <https://www.nesdev.org/wiki/DMA#DMC_DMA>, and AccuracyCoin's DMA abort
//! and Delta Modulation Channel tests.

use super::timer::Timer;
use crate::inspect::DmcState;
use serde::{Deserialize, Serialize};

/// The NTSC rates, in APU cycles between output steps (half the CPU cycles
/// in the wiki's table).
const RATES: [u16; 16] = [
    214, 190, 170, 160, 143, 127, 113, 107, 95, 80, 71, 64, 53, 42, 36, 27,
];

/// A DMA the DMC has asked for.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
struct DmaRequest {
    /// The cycle from which it halts the CPU.
    from: u64,
    /// An aborted DMA, which halts the CPU on cycle `from` only, if then.
    aborted: bool,
}

/// The DMC channel.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct Dmc {
    irq_enabled: bool,
    looping: bool,
    timer: Timer,
    /// The 7-bit output level.
    level: u8,

    sample_address: u16,
    sample_length: u16,
    /// The memory reader: the next byte's address and how many are left.
    address: u16,
    remaining: u16,
    buffer: Option<u8>,
    /// The DMA the memory reader has asked for and not had yet.
    dma: Option<DmaRequest>,
    /// No DMA starts before this cycle: the load a `$4015` write asked for.
    dma_floor: u64,
    /// The cycle the sample last stopped on, by a `$4015` write or by
    /// fetching its last byte.
    stopped_at: Option<u64>,

    /// The output unit: the byte being played, bit by bit, or `None` for
    /// eight bits of silence when the buffer was empty.
    shifter: Option<u8>,
    bits_left: u8,

    pub(super) irq: bool,
}

impl Default for Dmc {
    fn default() -> Self {
        Self {
            irq_enabled: false,
            looping: false,
            timer: Timer::with_period(RATES[0] - 1),
            level: 0,
            sample_address: 0xC000,
            sample_length: 1,
            address: 0xC000,
            remaining: 0,
            buffer: None,
            dma: None,
            dma_floor: 0,
            stopped_at: None,
            shifter: None,
            bits_left: 8,
            irq: false,
        }
    }
}

impl Dmc {
    /// Writes `$4010`–`$4013`; `register` is the address's low two bits.
    pub(super) fn write(&mut self, register: u16, data: u8) {
        match register {
            0 => {
                self.irq_enabled = data & 0x80 != 0;
                if !self.irq_enabled {
                    self.irq = false;
                }
                self.looping = data & 0x40 != 0;
                self.timer.period = RATES[usize::from(data & 0x0F)] - 1;
            }
            1 => self.level = data & 0x7F,
            2 => self.sample_address = 0xC000 | (u16::from(data) << 6),
            _ => self.sample_length = (u16::from(data) << 4) | 1,
        }
    }

    /// The DMC bit of a `$4015` write, made on CPU cycle `cycle`. Enabling
    /// starts the sample over if it had finished, loading its first byte if
    /// the buffer is empty; disabling stops it.
    pub(super) fn set_enabled(&mut self, enabled: bool, cycle: u64) {
        self.irq = false;
        if !enabled {
            if self.remaining > 0 {
                self.stopped_at = Some(cycle);
            }
            self.remaining = 0;
        } else if self.remaining == 0 {
            self.restart();
            // The get cycle of the second APU cycle after this one.
            self.dma_floor = (cycle & !1) + 4;
            if self.buffer.is_none() {
                self.dma = Some(DmaRequest {
                    from: self.dma_floor,
                    aborted: false,
                });
            }
        }
    }

    pub(super) fn inspect(&self) -> DmcState {
        DmcState {
            irq_enabled: self.irq_enabled,
            looping: self.looping,
            timer_period: self.timer.period,
            level: self.level,
            sample_address: self.sample_address,
            sample_length: self.sample_length,
            address: self.address,
            remaining: self.remaining,
            buffer_full: self.buffer.is_some(),
            irq: self.irq,
        }
    }

    /// Whether the sample has bytes left to fetch, for `$4015` reads.
    pub(super) fn is_active(&self) -> bool {
        self.remaining > 0
    }

    fn restart(&mut self) {
        self.address = self.sample_address;
        self.remaining = self.sample_length;
    }

    /// The address of the byte the memory reader wants on CPU cycle `cycle`,
    /// if it wants one.
    pub(super) fn dma_request(&self, cycle: u64) -> Option<u16> {
        let due = match self.dma? {
            DmaRequest {
                from,
                aborted: true,
            } => cycle == from,
            DmaRequest { from, .. } => cycle >= from,
        };
        due.then_some(self.address)
    }

    /// Fills the sample buffer with the byte DMA fetched on CPU cycle
    /// `cycle` and moves the reader on.
    pub(super) fn complete_dma(&mut self, data: u8, cycle: u64) {
        self.dma = None;
        self.buffer = Some(data);
        self.address = self.address.checked_add(1).unwrap_or(0x8000);
        if self.remaining == 0 {
            return;
        }
        self.remaining -= 1;
        if self.remaining == 0 {
            if self.looping {
                self.restart();
            } else {
                self.stopped_at = Some(cycle);
                if self.irq_enabled {
                    self.irq = true;
                }
            }
        }
    }

    /// One APU cycle, the CPU cycle numbered `cycle`: plays the next bit when
    /// the timer fires.
    pub(super) fn clock_timer(&mut self, cycle: u64) {
        if !self.timer.clock() {
            return;
        }
        if let Some(shifter) = &mut self.shifter {
            if *shifter & 1 != 0 {
                if self.level <= 125 {
                    self.level += 2;
                }
            } else if self.level >= 2 {
                self.level -= 2;
            }
            *shifter >>= 1;
        }
        self.bits_left -= 1;
        if self.bits_left == 0 {
            self.bits_left = 8;
            self.shifter = self.buffer.take();
            if self.shifter.is_some() {
                self.ask_to_reload(cycle);
            }
        }
    }

    /// The output unit has just emptied the buffer, on get cycle `cycle`.
    /// A sample that stops on this very cycle still reloads; one that
    /// stopped in the APU cycle before gets an aborted DMA.
    fn ask_to_reload(&mut self, cycle: u64) {
        let playing = self.remaining > 0 || self.stopped_at == Some(cycle);
        let just_stopped = self
            .stopped_at
            .is_some_and(|stopped| (cycle.saturating_sub(2)..cycle).contains(&stopped));
        if playing {
            // On the next cycle, a put, but not before a load the CPU has
            // just asked for.
            self.dma = Some(DmaRequest {
                from: self.dma_floor.max(cycle + 1),
                aborted: false,
            });
        } else if just_stopped {
            self.dma = Some(DmaRequest {
                from: cycle + 1,
                aborted: true,
            });
        }
    }

    /// The channel's level, 0 to 127.
    pub(super) fn output(&self) -> u8 {
        self.level
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A DMC at the fastest rate playing a `length`-byte sample from `$C000`.
    fn started(length: u8, flags: u8) -> Dmc {
        let mut dmc = Dmc::default();
        dmc.write(0, flags | 0x0F);
        dmc.write(3, length);
        dmc.set_enabled(true, 10);
        dmc
    }

    #[test]
    fn a_load_is_requested_on_the_second_apu_cycle_after_the_write() {
        let dmc = started(0, 0);
        assert_eq!(dmc.dma_request(13), None);
        assert_eq!(dmc.dma_request(14), Some(0xC000));
    }

    #[test]
    fn a_one_byte_sample_raises_the_irq_once_fetched() {
        let mut dmc = started(0, 0x80);
        dmc.complete_dma(0xFF, 14);
        assert!(dmc.irq);
        assert!(!dmc.is_active());
        assert_eq!(dmc.dma_request(100), None, "buffer full and nothing left");
    }

    #[test]
    fn looping_samples_restart_without_an_irq() {
        let mut dmc = started(0, 0xC0);
        dmc.complete_dma(0xFF, 14);
        assert!(!dmc.irq);
        assert!(dmc.is_active());
    }

    #[test]
    fn plays_bits_as_steps_of_two() {
        let mut dmc = started(1, 0);
        dmc.write(1, 64);
        dmc.complete_dma(0b0000_0011, 14);
        let mut levels = Vec::new();
        for cycle in 0..(27 * 12) {
            dmc.clock_timer(cycle);
            levels.push(dmc.output());
        }
        levels.dedup();
        // Silent for the eight bits already in the shifter, then the byte:
        // two ones, then zeros.
        assert_eq!(levels, [64, 66, 68, 66, 64]);
    }

    #[test]
    fn emptying_the_buffer_requests_the_next_byte_on_a_put_cycle() {
        let mut dmc = started(1, 0);
        dmc.complete_dma(0x00, 14);
        // The timer counts on get cycles.
        let mut cycle = 0;
        while dmc.buffer.is_some() {
            dmc.clock_timer(cycle);
            cycle += 2;
        }
        let emptied = cycle - 2;
        let request = (emptied..emptied + 4)
            .find(|&cycle| dmc.dma_request(cycle).is_some())
            .unwrap();
        assert_eq!(request, emptied + 1, "the next cycle, a put");
    }
}
