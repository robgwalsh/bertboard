//! Every chapter of Tony Cruise's *Classic Game Programming on the NES*, run to
//! fixed frames, with each picture checked against a known hash.
//!
//! Each case presses Start at frame 60, which starts the game in the Mega
//! Blast chapters. A picture that changes is looked at (`nes screenshot`,
//! `nes compare`) before its new hash is taken. From CH15 on, the game plays
//! DPCM samples, whose DMA corrupts controller reads (as on hardware), so the
//! game sees phantom presses. Which reads are hit depends on where the DMC's
//! timer and the CPU's wait loops happened to stand at power on, which is
//! random on hardware, so those chapters are only checked before the first
//! sample.
//!
//! The pixel provenance test probes pixels of a frame in play and checks
//! that what the PPU says decided each one agrees with the picture.
//!
//! Needs the ROMs: `scripts/build-book-roms.sh` (requires cc65).

mod common;

use std::fs;

use nes_core::ppu::{PixelOrigin, PixelSource, WIDTH};
use nes_core::{Buttons, Cartridge, Nes, Port};

const START_FRAME: u64 = 60;

/// `(chapter, frame, FNV-1a hash of the picture's colour indices)`.
const EXPECTED: [(u8, u64, u64); 22] = [
    (5, 79, 0x5bea_c9dd_4420_aea5),
    (5, 900, 0x226b_816a_5675_47a5),
    (6, 79, 0x7c83_b056_11de_d2cb),
    (6, 900, 0x7c83_b056_11de_d2cb),
    (7, 79, 0xaa29_c3db_33b2_220b),
    (7, 900, 0xaa29_c3db_33b2_220b),
    (8, 79, 0xaa29_c3db_33b2_220b),
    (8, 900, 0x6af7_ecb9_bd3b_9963),
    (9, 79, 0xaa29_c3db_33b2_220b),
    (9, 900, 0x6af7_ecb9_bd3b_9963),
    (10, 79, 0xaa29_c3db_33b2_220b),
    (10, 900, 0x6af7_ecb9_bd3b_9963),
    (11, 79, 0xd370_8792_9bfc_6c58),
    (11, 900, 0xba93_2d73_4a0f_3ec0),
    (12, 79, 0xd370_8792_9bfc_6c58),
    (12, 900, 0xfd04_b0fb_46b1_a2d3),
    (13, 79, 0x26ef_ad76_6f34_9386),
    (13, 900, 0xf9fb_36a7_2d4d_f7ba),
    (14, 79, 0x26ef_ad76_6f34_9386),
    (14, 900, 0xf9fb_36a7_2d4d_f7ba),
    (15, 79, 0x26ef_ad76_6f34_9386),
    (16, 79, 0x26ef_ad76_6f34_9386),
];

fn fnv1a(bytes: &[u8]) -> u64 {
    bytes.iter().fold(0xcbf2_9ce4_8422_2325, |hash, &byte| {
        (hash ^ u64::from(byte)).wrapping_mul(0x0000_0100_0000_01b3)
    })
}

fn rom_path(chapter: u8) -> String {
    let program = if chapter == 5 { "example" } else { "megablast" };
    format!("book/CH{chapter:02}/{program}.nes")
}

#[test]
#[ignore = "needs the book's ROMs: run scripts/build-book-roms.sh"]
fn chapters_draw_the_expected_pictures() {
    let mut failures = Vec::new();
    for chapter in 5..=16 {
        let path = rom_path(chapter);
        let rom = fs::read(common::test_data(&path)).unwrap_or_else(|err| panic!("{path}: {err}"));
        let mut nes = Nes::new(Cartridge::from_ines(&rom).expect("valid iNES image"))
            .expect("an NROM cartridge");
        let checks: Vec<_> = EXPECTED.iter().filter(|(ch, ..)| *ch == chapter).collect();
        let last = checks.iter().map(|(_, frame, _)| *frame).max().unwrap_or(0);
        for frame in 1..=last {
            let buttons = if frame == START_FRAME {
                Buttons::START
            } else {
                Buttons::empty()
            };
            nes.board_mut().set_buttons(Port::One, buttons);
            nes.run_frame()
                .unwrap_or_else(|err| panic!("{path} frame {frame}: {err}"));
            for &&(_, _, expected) in checks.iter().filter(|(_, at, _)| *at == frame) {
                let actual = fnv1a(nes.frame().pixels());
                if actual != expected {
                    failures.push(format!(
                        "{path} frame {frame}: hash {actual:#018x}, expected {expected:#018x}; \
                         see it with `nes screenshot tests/roms/{path} -o frame.png --frames {frame} --press start@{START_FRAME}`"
                    ));
                }
            }
        }
    }
    assert!(failures.is_empty(), "{}", failures.join("\n"));
}

/// The colour, 0–3, of the pattern pixel at `row` and `column` of a tile.
fn pattern_pixel(pattern: &[u8; 16], row: u8, column: u8) -> u8 {
    let mask = 0x80 >> column;
    let row = usize::from(row);
    u8::from(pattern[row] & mask != 0) | (u8::from(pattern[row + 8] & mask != 0) << 1)
}

/// What is wrong with `origin` as an explanation of a pixel drawn as `drawn`.
fn inconsistencies(origin: &PixelOrigin, drawn: u8) -> Vec<String> {
    let mut wrong = Vec::new();
    let mut expect = |ok: bool, what: &str| {
        if !ok {
            wrong.push(what.to_owned());
        }
    };
    expect(origin.colour == drawn, "the colour is not the one drawn");
    let mut entry = usize::from(origin.palette_address & 0x1F);
    if entry & 0x13 == 0x10 {
        entry &= 0x0F;
    }
    expect(
        origin.palette[entry] == drawn,
        "the palette entry holds another colour",
    );
    let background = origin.background.map_or(0, |tile| tile.colour);
    if let Some(tile) = origin.background {
        let [low, _] = tile.nametable_address.to_le_bytes();
        let shift = ((low >> 4) & 0b100) | (low & 0b10);
        expect(
            tile.palette == (tile.attribute >> shift) & 0b11,
            "the palette is not the attribute byte's",
        );
        expect(
            pattern_pixel(&tile.pattern, tile.row, tile.column) == tile.colour,
            "the tile's pattern has another colour there",
        );
    }
    if let Some(sprite) = origin.sprite {
        expect(
            pattern_pixel(&sprite.pattern, sprite.row, sprite.column) == sprite.colour,
            "the sprite's pattern has another colour there",
        );
    }
    match origin.source {
        PixelSource::Background => expect(
            background != 0
                && origin.palette_address
                    == 0x3F00
                        | u16::from(
                            origin.background.map_or(0, |tile| tile.palette) << 2 | background,
                        )
                && origin.sprite.is_none_or(|sprite| sprite.behind_background),
            "the background did not win",
        ),
        PixelSource::Sprite => expect(
            origin.sprite.is_some_and(|sprite| {
                (background == 0 || !sprite.behind_background)
                    && origin.palette_address
                        == 0x3F10 | u16::from(sprite.palette << 2 | sprite.colour)
            }),
            "the sprite did not win",
        ),
        PixelSource::Backdrop => expect(
            background == 0 && origin.sprite.is_none() && origin.palette_address == 0x3F00,
            "something covered the backdrop",
        ),
        PixelSource::RenderingOff => expect(false, "rendering is on in play"),
    }
    wrong
}

#[test]
#[ignore = "needs the book's ROMs: run scripts/build-book-roms.sh"]
fn pixel_origins_agree_with_the_picture() {
    const FRAME: u64 = 300;
    let path = rom_path(13);
    let rom = fs::read(common::test_data(&path)).unwrap_or_else(|err| panic!("{path}: {err}"));
    let mut nes =
        Nes::new(Cartridge::from_ines(&rom).expect("valid iNES image")).expect("an NROM cartridge");
    for frame in 1..FRAME {
        let buttons = if frame == START_FRAME {
            Buttons::START
        } else {
            Buttons::empty()
        };
        nes.board_mut().set_buttons(Port::One, buttons);
        nes.run_frame().expect("the game never jams");
    }
    nes.board_mut().set_buttons(Port::One, Buttons::empty());
    let before = nes.save_state();
    nes.run_frame().expect("the game never jams");
    let picture = nes.frame().pixels().to_vec();

    // A grid over the screen, and every pixel of the sprites the game put
    // in its OAM buffer at $0200.
    let mut pixels: Vec<(u8, u8)> = (0..240)
        .step_by(5)
        .flat_map(|y| (0..=255).step_by(5).map(move |x| (x, y)))
        .collect();
    let oam = &nes.board().ram()[0x0200..0x0300];
    for sprite in oam
        .as_chunks::<4>()
        .0
        .iter()
        .filter(|entry| entry[0] < 0xEF)
    {
        let (top, left) = (sprite[0].saturating_add(1), sprite[3]);
        for (dy, dx) in (0..8).flat_map(|dy| (0..8).map(move |dx| (dy, dx))) {
            if let (Some(y), Some(x)) = (top.checked_add(dy), left.checked_add(dx))
                && y < 240
            {
                pixels.push((x, y));
            }
        }
    }

    let mut failures = Vec::new();
    let mut sources = Vec::new();
    for &(x, y) in &pixels {
        nes.load_state(&before).expect("a state of this game");
        nes.board_mut().probe_pixel(Some((x, y)));
        nes.run_frame().expect("the game never jams");
        let origin = *nes
            .board()
            .ppu()
            .pixel_origin()
            .unwrap_or_else(|| panic!("({x}, {y}) was not drawn"));
        let drawn = picture[usize::from(y) * WIDTH + usize::from(x)];
        let wrong = inconsistencies(&origin, drawn);
        if !wrong.is_empty() {
            failures.push(format!("({x}, {y}): {}", wrong.join("; ")));
        }
        sources.push(origin.source);
    }
    assert!(
        failures.is_empty(),
        "{} of {} pixels:
{}",
        failures.len(),
        pixels.len(),
        failures.join(
            "
"
        )
    );
    for source in [
        PixelSource::Background,
        PixelSource::Sprite,
        PixelSource::Backdrop,
    ] {
        assert!(sources.contains(&source), "no pixel came from {source:?}");
    }
}
