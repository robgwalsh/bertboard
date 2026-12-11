//! Running test ROMs that check the emulator from inside: a program on the
//! emulated console exercises the hardware and reports what it found.
//!
//! blargg's ROMs, and the others written in his style, report in one of three
//! ways:
//! - The 2005 suites store a code in zero page (1 means passed), disable NMIs
//!   and loop on a `JMP` to itself forever.
//! - Newer ones write `$80` to `$6000` while running and the result code when
//!   done, with a `$DE $B0 $61` signature at `$6001` and a message from
//!   `$6004`. `$81` asks for the reset button, at least 100 ms later.
//! - Some only print to the screen, ending with "Passed", "Failed" or
//!   "Error n", or with a CRC of everything printed when the right output
//!   depends on how the chips happened to power up.

use nes_core::Nes;

use crate::screen::screen_text;
use crate::{Verdict, power_on, summarise};

/// Long enough for the slowest ROM (`1-instr_timing`, about 25 seconds),
/// with a wide margin.
const FRAME_LIMIT: u32 = 60 * 60;

/// Some tests idle in a `JMP` loop while their NMI handler works, with a
/// provisional result written. A loop and result that stay put this many
/// frames mean the test has finished.
const SETTLED_FRAMES: u32 = 10;

/// Frames to wait before pressing reset when a ROM asks: more than 100 ms.
const RESET_DELAY_FRAMES: u32 = 10;

/// The `$6000` status of a ROM still running.
const RUNNING: u8 = 0x80;
/// The `$6000` status of a ROM waiting for the reset button.
const NEEDS_RESET: u8 = 0x81;

/// How a ROM reports its result.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Protocol {
    /// The result code is at this zero-page address.
    ZeroPage(u8),
    /// The status and message at `$6000`.
    Status6000,
    /// The text on the screen.
    Screen,
    /// The CRC printed last on the screen, which must be one of these.
    ScreenCrc(&'static [&'static str]),
}

/// Runs `rom` until it reports a result, and judges it.
pub(crate) fn run(rom: &[u8], protocol: Protocol) -> Verdict {
    match power_on(rom) {
        Ok(mut nes) => run_console(&mut nes, protocol),
        Err(verdict) => verdict,
    }
}

fn run_console(nes: &mut Nes, protocol: Protocol) -> Verdict {
    let mut settled = Settled::default();
    // Frames since the ROM asked for reset, while it waits.
    let mut reset_wait: Option<u32> = None;
    for _ in 0..FRAME_LIMIT {
        if let Err(err) = nes.run_frame() {
            return Verdict::fail(err.to_string());
        }
        if protocol == Protocol::Status6000 {
            reset_wait = match (status_6000(nes), reset_wait) {
                (Some(NEEDS_RESET), Some(RESET_DELAY_FRAMES)) => {
                    nes.reset();
                    // It keeps asking until its reset code has run.
                    Some(0)
                }
                (Some(NEEDS_RESET), wait) => Some(wait.map_or(0, |frames| frames + 1)),
                _ => None,
            };
        }
        let verdict = match protocol {
            Protocol::ZeroPage(result) => {
                let state = looping_pc(nes).zip(zero_page_code(nes, result));
                settled
                    .update(state.map(|(pc, code)| (pc, vec![code])))
                    .map(|code| zero_page_verdict(code[0], &screen_text(nes)))
            }
            Protocol::Status6000 => status_6000_verdict(nes),
            Protocol::Screen | Protocol::ScreenCrc(_) => {
                // The program may still be beeping out its result, so wait
                // for the text to stop changing rather than for a loop.
                let state = Some((0, screen_text(nes).into_bytes()));
                settled
                    .update(state)
                    .and_then(|text| screen_verdict(&String::from_utf8_lossy(&text), protocol))
            }
        };
        if let Some(verdict) = verdict {
            return verdict;
        }
    }
    Verdict::fail(format!(
        "no result after {} seconds",
        FRAME_LIMIT / crate::FRAMES_PER_SECOND
    ))
}

/// A loop address and its payload, and how many frames they have stayed the
/// same.
#[derive(Default)]
struct Settled {
    state: Option<(u16, Vec<u8>)>,
    frames: u32,
}

impl Settled {
    /// Takes this frame's state. Returns the payload once the state has
    /// stayed the same for [`SETTLED_FRAMES`].
    fn update(&mut self, state: Option<(u16, Vec<u8>)>) -> Option<Vec<u8>> {
        self.frames = if state.is_some() && state == self.state {
            self.frames + 1
        } else {
            0
        };
        self.state = state;
        self.state
            .as_ref()
            .filter(|_| self.frames == SETTLED_FRAMES)
            .map(|(_, payload)| payload.clone())
    }
}

/// The address of the `JMP` loop the CPU is in, if it is in one.
fn looping_pc(nes: &Nes) -> Option<u16> {
    let board = nes.board();
    let pc = nes.cpu().regs.pc;
    let peek = |addr: u16| board.peek(addr).unwrap_or_default();
    let looping = peek(pc) == 0x4C
        && u16::from_le_bytes([peek(pc.wrapping_add(1)), peek(pc.wrapping_add(2))]) == pc;
    looping.then_some(pc)
}

/// The non-zero result code at `addr`.
fn zero_page_code(nes: &Nes, addr: u8) -> Option<u8> {
    Some(nes.board().ram()[usize::from(addr)]).filter(|&code| code != 0)
}

/// A 2005 suite's result: 1 passed; anything else is the number of the
/// check that failed, which the screen explains.
fn zero_page_verdict(code: u8, screen: &str) -> Verdict {
    if code == 1 {
        Verdict::Pass
    } else {
        Verdict::fail(format!("failed #{code}\n{}", summarise(screen)))
    }
}

/// The status at `$6000`, if the signature says a test wrote it.
fn status_6000(nes: &Nes) -> Option<u8> {
    let board = nes.board();
    let peek = |addr: u16| board.peek(addr).unwrap_or_default();
    let signed = [peek(0x6001), peek(0x6002), peek(0x6003)] == [0xDE, 0xB0, 0x61];
    signed.then(|| peek(0x6000))
}

fn status_6000_verdict(nes: &Nes) -> Option<Verdict> {
    let board = nes.board();
    let peek = |addr: u16| board.peek(addr).unwrap_or_default();
    let status = status_6000(nes).filter(|&status| status < RUNNING)?;
    let message = (0x6004..0x8000)
        .map(peek)
        .take_while(|&byte| byte != 0)
        .map(char::from)
        .collect::<String>();
    Some(if status == 0 {
        Verdict::Pass
    } else {
        Verdict::fail(format!("failed #{status}\n{}", summarise(&message)))
    })
}

fn screen_verdict(text: &str, protocol: Protocol) -> Option<Verdict> {
    if let Protocol::ScreenCrc(expected) = protocol {
        // The screen may rest blank before the program prints anything.
        let crc = text.lines().last().unwrap_or_default().trim();
        let printed = crc.len() == 8 && crc.bytes().all(|byte| byte.is_ascii_hexdigit());
        if !printed {
            return None;
        }
        return Some(if expected.contains(&crc) {
            Verdict::Pass
        } else {
            Verdict::fail(format!(
                "printed CRC {crc}, expected {}",
                expected.join(" or ")
            ))
        });
    }
    let lower = text.to_ascii_lowercase();
    if lower.lines().any(|line| line.trim() == "passed") {
        Some(Verdict::Pass)
    } else if lower.contains("failed") || lower.contains("error") {
        Some(Verdict::fail(summarise(text)))
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn screen_text_passes_on_a_line_of_its_own() {
        assert_eq!(
            screen_verdict("cpu_dummy_reads\nPassed", Protocol::Screen),
            Some(Verdict::Pass)
        );
        assert_eq!(
            screen_verdict("6502 TIMING TEST\nPASSED", Protocol::Screen),
            Some(Verdict::Pass)
        );
        assert_eq!(
            screen_verdict("Running tests...\n01-implied", Protocol::Screen),
            None
        );
        assert_eq!(
            screen_verdict("AB ATX #n\nError 1", Protocol::Screen),
            Some(Verdict::fail("AB ATX #n\nError 1"))
        );
    }

    #[test]
    fn a_crc_must_be_one_of_the_expected() {
        let protocol = Protocol::ScreenCrc(&["159A7A8F", "5E3DF9C4"]);
        assert_eq!(
            screen_verdict("11 22\n5E3DF9C4", protocol),
            Some(Verdict::Pass)
        );
        assert_eq!(
            screen_verdict("11 22\nD84F6815", protocol),
            Some(Verdict::fail(
                "printed CRC D84F6815, expected 159A7A8F or 5E3DF9C4"
            ))
        );
        // Nothing printed yet: wait.
        assert_eq!(screen_verdict("", protocol), None);
        assert_eq!(screen_verdict("11 22", protocol), None);
    }

    #[test]
    fn a_state_settles_after_staying_put() {
        let mut settled = Settled::default();
        let state = || Some((0xE000, vec![1]));
        for _ in 0..SETTLED_FRAMES {
            assert_eq!(settled.update(state()), None);
        }
        assert_eq!(settled.update(state()), Some(vec![1]));
        assert_eq!(settled.update(None), None);
    }
}
