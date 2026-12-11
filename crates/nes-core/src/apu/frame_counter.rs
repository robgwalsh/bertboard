//! The frame counter (frame sequencer): the APU's slow clock, which steps the
//! envelopes and the triangle's linear counter four times a frame (quarter
//! frames), the length counters and sweeps twice (half frames), and can raise
//! an IRQ once a frame.
//!
//! The step times below are in CPU cycles since the sequence restarted, from
//! the APU-cycle table on the wiki: APU cycle `n`'s put half is CPU cycle
//! `2n + 1`.
//!
//! A write to `$4017` restarts the sequence 3 CPU cycles later if it lands on
//! a put cycle and 4 if on a get cycle; blargg's `4-jitter` test checks the
//! difference, and AccuracyCoin, which tells get from put by sprite DMA, which
//! is which.
//!
//! The four-step sequence sets the interrupt flag on its last three cycles.
//! On the first two it is set even while interrupts are inhibited (they only
//! keep it off /IRQ); on the third it is set to whether they are allowed. A
//! `$4015` read clears the flag, but only as the APU next moves from a put
//! cycle to a get cycle, so a read on a get cycle leaves it set for one more
//! cycle. AccuracyCoin's frame counter tests pin all of this.
//!
//! Reference: <https://www.nesdev.org/wiki/APU_Frame_Counter>

use crate::inspect::FrameCounterState;
use serde::{Deserialize, Serialize};

/// What the frame counter clocks on one cycle.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub(super) struct Clocks {
    pub(super) quarter: bool,
    pub(super) half: bool,
}

impl Clocks {
    const QUARTER: Self = Self {
        quarter: true,
        half: false,
    };
    const BOTH: Self = Self {
        quarter: true,
        half: true,
    };
}

/// The two sequences, selected by bit 7 of `$4017`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
enum Mode {
    /// Four steps with an IRQ at the end.
    FourStep,
    /// Five steps, no IRQ.
    FiveStep,
}

const QUARTER_1: u32 = 7_457;
const HALF_1: u32 = 14_913;
const QUARTER_3: u32 = 22_371;
/// The four-step sequence raises its IRQ flag on three cycles in a row from here.
const FOUR_STEP_IRQ: u32 = 29_828;
const FOUR_STEP_HALF_2: u32 = 29_829;
const FOUR_STEP_LENGTH: u32 = 29_830;
const FIVE_STEP_HALF_2: u32 = 37_281;
const FIVE_STEP_LENGTH: u32 = 37_282;

/// The frame counter.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct FrameCounter {
    mode: Mode,
    irq_inhibit: bool,
    /// The frame interrupt flag.
    pub(super) irq: bool,
    /// CPU cycles since the sequence restarted.
    cycle: u32,
    /// A `$4017` write waiting to restart the sequence: the mode it selects
    /// and the cycles left until then.
    pending: Option<(Mode, u8)>,
    /// A `$4015` read asked for the interrupt flag to be cleared at the end
    /// of the next put cycle.
    acknowledged: bool,
}

impl Default for FrameCounter {
    fn default() -> Self {
        Self {
            mode: Mode::FourStep,
            irq_inhibit: false,
            irq: false,
            cycle: 0,
            pending: None,
            acknowledged: false,
        }
    }
}

impl FrameCounter {
    pub(super) fn inspect(&self) -> FrameCounterState {
        FrameCounterState {
            five_step: self.mode == Mode::FiveStep,
            irq_inhibit: self.irq_inhibit,
            irq: self.irq,
            cycle: self.cycle,
        }
    }

    /// A `$4017` write on CPU cycle `cycle`.
    pub(super) fn write(&mut self, data: u8, cycle: u64) {
        self.irq_inhibit = data & 0x40 != 0;
        if self.irq_inhibit {
            self.irq = false;
        }
        let mode = if data & 0x80 != 0 {
            Mode::FiveStep
        } else {
            Mode::FourStep
        };
        let delay = if cycle.is_multiple_of(2) { 4 } else { 3 };
        self.pending = Some((mode, delay));
    }

    /// A `$4015` read: the interrupt flag clears at the end of the next put
    /// cycle.
    pub(super) fn acknowledge(&mut self) {
        self.acknowledged = true;
    }

    /// Whether the frame interrupt is pulling /IRQ: its flag is set and
    /// interrupts are not inhibited.
    pub(super) fn asserts_irq(&self) -> bool {
        self.irq && !self.irq_inhibit
    }

    /// The reset button: the sequence starts again as at power-on, but in the
    /// mode last written, as if that value had been written again.
    pub(super) fn reset(&mut self) {
        if let Some((mode, _)) = self.pending.take() {
            self.mode = mode;
        }
        self.irq = false;
        self.acknowledged = false;
        self.cycle = 0;
    }

    /// One CPU cycle, a put cycle if `put`. Returns what to clock on it.
    ///
    /// An acknowledged flag clears before the sequence moves on, so a flag
    /// the sequence sets on the same cycle stays set.
    pub(super) fn tick(&mut self, put: bool) -> Clocks {
        if put && self.acknowledged {
            self.irq = false;
            self.acknowledged = false;
        }
        self.step()
    }

    /// Moves the sequence on by one CPU cycle.
    fn step(&mut self) -> Clocks {
        if let Some((mode, delay)) = self.pending {
            if delay == 1 {
                self.pending = None;
                self.mode = mode;
                self.cycle = 0;
                return match mode {
                    Mode::FiveStep => Clocks::BOTH,
                    Mode::FourStep => Clocks::default(),
                };
            }
            self.pending = Some((mode, delay - 1));
        }

        self.cycle += 1;
        let clocks = match (self.mode, self.cycle) {
            (_, QUARTER_1 | QUARTER_3) => Clocks::QUARTER,
            (_, HALF_1)
            | (Mode::FourStep, FOUR_STEP_HALF_2)
            | (Mode::FiveStep, FIVE_STEP_HALF_2) => Clocks::BOTH,
            _ => Clocks::default(),
        };
        if self.mode == Mode::FourStep {
            match self.cycle {
                FOUR_STEP_IRQ | FOUR_STEP_HALF_2 => self.irq = true,
                FOUR_STEP_LENGTH => self.irq = !self.irq_inhibit,
                _ => {}
            }
        }
        let length = match self.mode {
            Mode::FourStep => FOUR_STEP_LENGTH,
            Mode::FiveStep => FIVE_STEP_LENGTH,
        };
        if self.cycle == length {
            self.cycle = 0;
        }
        clocks
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The cycles, counted from the write, on which each kind of clock fires.
    fn clock_cycles(data: u8, write_cycle: u64, cycles: u32) -> (Vec<u32>, Vec<u32>) {
        let mut counter = FrameCounter::default();
        counter.write(data, write_cycle);
        let mut quarters = Vec::new();
        let mut halves = Vec::new();
        for cycle in 1..=cycles {
            let clocks = counter.tick(cycle % 2 == 0);
            if clocks.quarter {
                quarters.push(cycle);
            }
            if clocks.half {
                halves.push(cycle);
            }
        }
        (quarters, halves)
    }

    #[test]
    fn four_step_sequence() {
        let (quarters, halves) = clock_cycles(0x00, 1, 40_000);
        assert_eq!(quarters, [7460, 14916, 22374, 29832, 37290]);
        assert_eq!(halves, [14916, 29832]);
    }

    #[test]
    fn five_step_sequence_clocks_at_once() {
        let (quarters, halves) = clock_cycles(0x80, 1, 40_000);
        assert_eq!(quarters, [3, 7460, 14916, 22374, 37284]);
        assert_eq!(halves, [3, 14916, 37284]);
    }

    #[test]
    fn writes_on_get_cycles_take_a_cycle_longer() {
        let (quarters, _) = clock_cycles(0x80, 0, 10);
        assert_eq!(quarters, [4]);
    }

    #[test]
    fn irq_flag_is_set_unless_inhibited() {
        let mut counter = FrameCounter::default();
        counter.write(0x00, 1);
        for cycle in 0..29_831 {
            counter.tick(cycle % 2 == 1);
        }
        assert!(counter.asserts_irq());
        counter.write(0x40, 0);
        assert!(!counter.irq, "setting the inhibit flag clears it");
    }

    #[test]
    fn inhibited_the_flag_is_set_for_two_cycles_but_never_asserted() {
        let mut counter = FrameCounter::default();
        counter.write(0x40, 1);
        let mut set = Vec::new();
        for cycle in 1..=29_840 {
            counter.tick(cycle % 2 == 1);
            assert!(!counter.asserts_irq());
            if counter.irq {
                set.push(cycle);
            }
        }
        assert_eq!(set, [29_831, 29_832]);
    }

    #[test]
    fn a_read_clears_the_flag_at_the_end_of_the_next_put_cycle() {
        let mut counter = FrameCounter {
            irq: true,
            ..FrameCounter::default()
        };
        counter.acknowledge();
        counter.tick(false);
        assert!(counter.irq, "not on a get cycle");
        counter.tick(true);
        assert!(!counter.irq);
    }
}
