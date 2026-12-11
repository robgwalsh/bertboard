//! Gorlorn's raster effects, held to the dots they were timed for.
//!
//! The game changes the scroll in each line's horizontal blank, and at the
//! horizon it turns the picture off, sends OAM a second time and turns the
//! picture back on (`games/gorlorn/raster.s`). On hardware those writes
//! work only in narrow windows, which no picture from an emulator shows:
//! a write a few dots early or late draws the same frame here and garbage
//! on a console. So this test runs the game on a traced console and checks
//! where every such write landed, on every frame.
//!
//! The windows are the NESdev wiki's: scroll changes in the horizontal
//! blank (dots 257–320), and rendering turned off at "approximately dots
//! 320–340, a region where both OAM1ADDR and OAM2ADDR are 0"
//! (<https://www.nesdev.org/wiki/Errata#Sprites>).
//!
//! Needs the ROM: `scripts/build-games.sh` (requires cc65).

use std::fmt::Write as _;
use std::fs;
use std::num::NonZeroUsize;
use std::path::PathBuf;

use nes_core::{Board, Buttons, Cartridge, Nes, Port};
use nes_trace::{AccessKind, BusEvent, TracingBus};

const PPUMASK: u16 = 0x2001;
const PPUSCROLL: u16 = 0x2005;
const PPUADDR: u16 = 0x2006;
const OAMDMA: u16 = 0x4014;
const MMC3_IRQ_RELOAD: u16 = 0xC001;

/// The last line the picture is drawn on.
const LAST_VISIBLE_LINE: u16 = 239;
/// The first line of the horizon bar (`HORIZON` in raster.s).
const HORIZON: u16 = 112;
/// The line that ends with the picture turned off (`SWAP_OFF` − 1).
const OFF_LINE: u16 = HORIZON - 2;
/// The line that ends with the background back on (`SWAP_BG` − 1).
const BACKGROUND_LINE: u16 = HORIZON + 4;
/// The line that ends with the sprites back on (`SWAP_ON` − 1).
const SPRITES_LINE: u16 = HORIZON + 5;

/// More bus cycles than a frame has, sprite DMA included.
const FRAME_EVENTS: usize = 40_000;

/// Dots in a line.
const LINE_DOTS: u16 = 341;

/// A range of dots, both ends included, and the dots seen in it. With a
/// line, dots are counted from that line's start, so a range can run past
/// dot 340 into the next line.
struct Window {
    what: &'static str,
    line: Option<u16>,
    dots: (u16, u16),
    seen: Option<(u16, u16)>,
    count: u64,
    strays: Vec<String>,
}

impl Window {
    fn new(what: &'static str, line: Option<u16>, dots: (u16, u16)) -> Self {
        Self {
            what,
            line,
            dots,
            seen: None,
            count: 0,
            strays: Vec::new(),
        }
    }

    /// Notes a write, on `frame`, that belongs in this window.
    fn note(&mut self, frame: u64, event: &BusEvent) {
        let line = event.beam.scanline;
        let dot = match self.line {
            Some(first) if line > first => event.beam.dot + (line - first) * LINE_DOTS,
            _ => event.beam.dot,
        };
        self.count += 1;
        self.seen = Some(
            self.seen
                .map_or((dot, dot), |(low, high)| (low.min(dot), high.max(dot))),
        );
        let on_line = self.line.is_none_or(|first| first <= line);
        if !(on_line && (self.dots.0..=self.dots.1).contains(&dot)) && self.strays.len() < 3 {
            self.strays
                .push(format!("frame {frame}: line {line}, dot {dot}"));
        }
    }

    /// One line saying what was seen, and whether it was all in the window.
    fn report(&self, out: &mut String) -> bool {
        let seen = self
            .seen
            .map_or_else(|| "never".to_owned(), |(low, high)| format!("{low}-{high}"));
        let _ = writeln!(
            out,
            "{}: {} writes at dots {seen}, wanted {}-{}{}",
            self.what,
            self.count,
            self.dots.0,
            self.dots.1,
            if self.strays.is_empty() {
                String::new()
            } else {
                format!(" ({})", self.strays.join("; "))
            }
        );
        self.strays.is_empty() && self.count > 0
    }
}

fn rom() -> Vec<u8> {
    let path: PathBuf = [
        env!("CARGO_MANIFEST_DIR"),
        "../../tests/roms/games/gorlorn/gorlorn.nes",
    ]
    .iter()
    .collect();
    fs::read(&path).unwrap_or_else(|err| panic!("{}: {err}", path.display()))
}

/// Frames to run: long enough for the field to fill.
const FRAMES: u64 = 6000;

#[test]
#[ignore = "needs Gorlorn's ROM: run scripts/build-games.sh"]
fn every_mid_frame_write_lands_in_its_window() {
    let cartridge = Cartridge::from_ines(&rom()).expect("a valid iNES image");
    let board = Board::new(cartridge).expect("an MMC3 cartridge");
    let capacity = NonZeroUsize::new(FRAME_EVENTS).expect("a nonzero capacity");
    let mut nes = Nes::with_bus(TracingBus::new(board, capacity));

    // Scroll changes that take effect at once: PPUSCROLL's first write (x)
    // and PPUADDR's second.
    let mut scroll = Window::new("scroll change", None, (257, 320));
    let mut off = Window::new("picture off", Some(OFF_LINE), (320, 337));
    let mut bar = Window::new("bar colour", Some(OFF_LINE + 1), (257, 337));
    let mut bar_end = Window::new("bar's end", Some(BACKGROUND_LINE), (257, 320));
    let mut background = Window::new("background on", Some(BACKGROUND_LINE), (257, 316));
    // After the line's last sprite fetch, and before the next line's first.
    let mut reload = Window::new(
        "counter reload",
        Some(BACKGROUND_LINE),
        (322, LINE_DOTS + 250),
    );
    let mut sprites = Window::new("sprites on", Some(SPRITES_LINE), (257, 340));
    let mut swaps = 0_u64;

    for frame in 1..=FRAMES {
        // Start at frame 70, then leave the hero alone: the enemies gather
        // until the field wants the second set of sprites, and the game
        // swaps only then. A is tapped now and then so that kills and their
        // bursts vary the frame loop's timing.
        let buttons = match frame {
            70 => Buttons::START,
            _ if frame % 256 < 8 => Buttons::A,
            _ => Buttons::empty(),
        };
        nes.board_mut().set_buttons(Port::One, buttons);
        nes.bus_mut().events_mut().clear();
        nes.run_frame()
            .unwrap_or_else(|err| panic!("frame {frame}: {err}"));

        // The write toggle PPUSCROLL and PPUADDR share: false before the
        // first write of a pair.
        let mut second = false;
        let mut masks = 0;
        let events = nes.bus().events();
        // Only frames with a swap: the others draw with the picture off.
        let swapped = events
            .iter()
            .any(|event| event.addr == OAMDMA && event.beam.scanline <= LAST_VISIBLE_LINE);
        if !swapped {
            continue;
        }
        swaps += 1;
        for event in events.iter() {
            if event.kind != AccessKind::Write || event.beam.scanline > LAST_VISIBLE_LINE {
                continue;
            }
            match event.addr {
                PPUSCROLL => {
                    if !second && event.beam.rendering {
                        scroll.note(frame, &event);
                    }
                    second = !second;
                }
                PPUADDR => {
                    if second {
                        if !event.beam.rendering && event.beam.scanline == OFF_LINE + 1 {
                            bar.note(frame, &event);
                        } else if !event.beam.rendering {
                            bar_end.note(frame, &event);
                        } else {
                            scroll.note(frame, &event);
                        }
                    }
                    second = !second;
                }
                PPUMASK => {
                    match masks {
                        0 => off.note(frame, &event),
                        1 => background.note(frame, &event),
                        _ => sprites.note(frame, &event),
                    }
                    masks += 1;
                }
                MMC3_IRQ_RELOAD => reload.note(frame, &event),
                _ => {}
            }
        }
        assert_eq!(masks, 3, "frame {frame}: off, background on, sprites on");
    }

    let mut report = String::new();
    let mut good = swaps > 500;
    let _ = writeln!(report, "{swaps} frames swapped sprites at the horizon");
    for window in [
        &scroll,
        &off,
        &bar,
        &bar_end,
        &background,
        &reload,
        &sprites,
    ] {
        good &= window.report(&mut report);
    }
    // The report is the tool for retiming the handler: on a failure it
    // says where each kind of write landed.
    assert!(good, "\n{report}");
}
