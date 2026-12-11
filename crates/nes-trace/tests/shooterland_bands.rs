//! Shooterland's title bands, held to the dots they were timed for.
//!
//! The title's picture is drawn in four bands of 64 lines, each with its
//! own background tiles, and an IRQ switches the background's two tile
//! banks (MMC3 R0 and R1) between bands (`games/shooterland/shooterland.s`).
//! On hardware a bank switched while the PPU fetches a line's tiles draws
//! some of them from the wrong band, which no picture from this emulator
//! shows unless the write is a whole line out. So this test runs the title
//! on a traced console and checks where every switch landed, on every
//! frame: after a band's last line's last background fetch (dot 256) and
//! before the next line's first (dot 321).
//!
//! Needs the ROM: `scripts/build-games.sh` (requires cc65).

use std::fmt::Write as _;
use std::fs;
use std::num::NonZeroUsize;
use std::path::PathBuf;

use nes_core::{Board, Buttons, Cartridge, Nes, Port};
use nes_trace::{AccessKind, TracingBus};

const MMC3_BANK_SELECT: u16 = 0x8000;
const MMC3_BANK_DATA: u16 = 0x8001;
/// The bank registers the bands switch: R0 and R1, the background's.
const BACKGROUND_BANKS: [u8; 2] = [0, 1];

/// The last line of each band but the last (`BAND_LINES` in shooterland.s).
const BAND_ENDS: [u16; 3] = [63, 127, 191];
/// The last line the picture is drawn on.
const LAST_VISIBLE_LINE: u16 = 239;
/// The horizontal blank's dots between the line's last background fetch
/// and the next line's first.
const WINDOW: (u16, u16) = (257, 320);

/// More bus cycles than a frame has, sprite DMA included.
const FRAME_EVENTS: usize = 40_000;
/// Start is pressed on the logo; the title is up two frames later.
const START_FRAME: u64 = 30;
const FIRST_TITLE_FRAME: u64 = 40;
/// Frames of the title to check: long enough for its music to vary what
/// the frame loop is doing when the IRQs come.
const FRAMES: u64 = 1200;

fn rom() -> Vec<u8> {
    let path: PathBuf = [
        env!("CARGO_MANIFEST_DIR"),
        "../../tests/roms/games/shooterland/shooterland.nes",
    ]
    .iter()
    .collect();
    fs::read(&path).unwrap_or_else(|err| panic!("{}: {err}", path.display()))
}

#[test]
#[ignore = "needs Shooterland's ROM: run scripts/build-games.sh"]
fn every_band_switch_lands_in_the_horizontal_blank() {
    let cartridge = Cartridge::from_ines(&rom()).expect("a valid iNES image");
    let board = Board::new(cartridge).expect("an MMC3 cartridge");
    let capacity = NonZeroUsize::new(FRAME_EVENTS).expect("a nonzero capacity");
    let mut nes = Nes::with_bus(TracingBus::new(board, capacity));

    let mut seen: Option<(u16, u16)> = None;
    let mut writes = 0_u64;
    let mut strays = Vec::new();
    // The bank register $8001 writes: the last value written to $8000.
    let mut select = 0_u8;
    for frame in 1..FIRST_TITLE_FRAME + FRAMES {
        let buttons = if frame == START_FRAME {
            Buttons::START
        } else {
            Buttons::empty()
        };
        nes.board_mut().set_buttons(Port::One, buttons);
        nes.bus_mut().events_mut().clear();
        nes.run_frame()
            .unwrap_or_else(|err| panic!("frame {frame}: {err}"));
        if frame < FIRST_TITLE_FRAME {
            continue;
        }

        let mut lines = Vec::new();
        for event in nes.bus().events().iter() {
            if event.kind != AccessKind::Write {
                continue;
            }
            match event.addr {
                MMC3_BANK_SELECT => select = event.data & 7,
                MMC3_BANK_DATA
                    if BACKGROUND_BANKS.contains(&select)
                        && event.beam.scanline <= LAST_VISIBLE_LINE =>
                {
                    let (line, dot) = (event.beam.scanline, event.beam.dot);
                    lines.push(line);
                    writes += 1;
                    seen =
                        Some(seen.map_or((dot, dot), |(low, high)| (low.min(dot), high.max(dot))));
                    let in_window =
                        BAND_ENDS.contains(&line) && (WINDOW.0..=WINDOW.1).contains(&dot);
                    if !in_window && strays.len() < 5 {
                        strays.push(format!("frame {frame}: line {line}, dot {dot}"));
                    }
                }
                _ => {}
            }
        }
        // Each band's end has its two switches, R0's and R1's.
        let expected: Vec<u16> = BAND_ENDS.iter().flat_map(|&line| [line, line]).collect();
        if lines != expected && strays.len() < 5 {
            strays.push(format!("frame {frame}: switches on lines {lines:?}"));
        }
    }

    let mut report = String::new();
    let seen = seen.map_or_else(|| "never".to_owned(), |(low, high)| format!("{low}-{high}"));
    let _ = writeln!(
        report,
        "band switches: {writes} at dots {seen}, wanted {}-{} on lines {BAND_ENDS:?}",
        WINDOW.0, WINDOW.1
    );
    for stray in &strays {
        let _ = writeln!(report, "  {stray}");
    }
    // The report is the tool for retiming the handler (BAND_DELAY): on a
    // failure it says where the switches landed.
    assert!(strays.is_empty() && writes == FRAMES * 6, "\n{report}");
}
