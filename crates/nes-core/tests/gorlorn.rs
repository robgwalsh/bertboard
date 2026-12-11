//! Gorlorn, the first game in `games/`, played through on the core: the
//! menu, a game until the hero dies, and the career statistics its battery
//! keeps. The game's variables are found by name in ld65's label file.
//!
//! The pictures cover the scanline IRQs that slide the grid, and the
//! horizon bar where the picture goes off for a second set of sprites: a
//! split landing a line off shows. Where in a line those writes land does
//! not show in a picture; `nes-trace`'s `gorlorn_raster` test checks that.
//! A picture that changes is looked at (`nes screenshot`, `nes compare`)
//! before its new hash is taken.
//!
//! Needs the ROM: `scripts/build-games.sh` (requires cc65).

mod common;

use std::collections::HashMap;
use std::fs;

use nes_core::{Buttons, Cartridge, Nes, Port};

/// The game's screens, as `screen` holds them (screens.s).
const MENU: u8 = 0;
const SUMMON: u8 = 1;
const PLAY: u8 = 2;
const DEATH: u8 = 3;
const STATS: u8 = 4;

/// Enemies the field holds (enemies.s), and a free slot's state.
const MAX_ENEMIES: usize = 32;
const ENEMY_FREE: u8 = 0;
/// The first line of the horizon bar (raster.s), which splits the sprites
/// into two sets.
const HORIZON: u8 = 112;

/// Decimal counters' length (math.s).
const DIGITS: usize = 10;
/// The battery RAM's first address.
const SAVE_RAM: usize = 0x6000;

/// `(frame, FNV-1a hash of the picture's colour indices)`, Start pressed at
/// frame 70 and nothing else: the menu, the summoning, and play.
const PICTURES: [(u64, u64); 4] = [
    (60, 0x34ab_c098_75ae_cee2),
    (120, 0x205b_1395_56dc_6b39),
    (400, 0x8fdb_7df8_f3d1_58f8),
    (1500, 0xf71c_455e_1c52_909a),
];

fn fnv1a(bytes: &[u8]) -> u64 {
    bytes.iter().fold(0xcbf2_9ce4_8422_2325, |hash, &byte| {
        (hash ^ u64::from(byte)).wrapping_mul(0x0000_0100_0000_01b3)
    })
}

/// The console running Gorlorn, and the addresses of its labels.
struct Game {
    nes: Nes,
    labels: HashMap<String, usize>,
    frame: u64,
}

impl Game {
    fn boot() -> Self {
        let rom = fs::read(common::test_data("games/gorlorn/gorlorn.nes"))
            .expect("the ROM: run scripts/build-games.sh");
        let labels = fs::read_to_string(common::test_data("games/gorlorn/gorlorn.labels.txt"))
            .expect("the label file");
        // VICE label format: `al 000027 .irq_next`.
        let labels = labels
            .lines()
            .filter_map(|line| {
                let mut words = line.split_whitespace().skip(1);
                let address = usize::from_str_radix(words.next()?, 16).ok()?;
                Some((words.next()?.strip_prefix('.')?.to_owned(), address))
            })
            .collect();
        let nes = Nes::new(Cartridge::from_ines(&rom).expect("a valid iNES image"))
            .expect("an MMC3 cartridge");
        Self {
            nes,
            labels,
            frame: 0,
        }
    }

    fn address(&self, label: &str) -> usize {
        self.labels[label]
    }

    /// A byte of work RAM.
    fn ram(&self, label: &str) -> u8 {
        self.nes.board().ram()[self.address(label)]
    }

    /// A decimal counter in work RAM or battery RAM, as a number.
    fn counter(&self, label: &str) -> u64 {
        let address = self.address(label);
        let digits = if address >= SAVE_RAM {
            &self.save_ram()[address - SAVE_RAM..][..DIGITS]
        } else {
            &self.nes.board().ram()[address..][..DIGITS]
        };
        digits.iter().fold(0, |value, &digit| {
            assert!(digit < 10, "{label} holds a digit of {digit}");
            value * 10 + u64::from(digit)
        })
    }

    /// The centre lines of the enemies on the field, from the cartridge's
    /// work RAM.
    fn enemy_lines(&self) -> Vec<u8> {
        let ram = self.save_ram();
        let states = &ram[self.address("enemy_state") - SAVE_RAM..][..MAX_ENEMIES];
        let lines = &ram[self.address("enemy_y") - SAVE_RAM..][..MAX_ENEMIES];
        states
            .iter()
            .zip(lines)
            .filter(|&(&state, _)| state != ENEMY_FREE)
            .map(|(_, &line)| line)
            .collect()
    }

    fn save_ram(&self) -> &[u8] {
        self.nes.board().save_ram().expect("a battery")
    }

    /// Runs a frame holding `buttons`.
    fn frame(&mut self, buttons: Buttons) {
        self.nes.board_mut().set_buttons(Port::One, buttons);
        self.nes
            .run_frame()
            .unwrap_or_else(|err| panic!("frame {}: {err}", self.frame + 1));
        self.frame += 1;
    }

    /// Runs frames holding `buttons` until `screen` is `wanted`, for at
    /// most `limit` frames.
    fn until_screen(&mut self, wanted: u8, buttons: Buttons, limit: u64) {
        for _ in 0..limit {
            if self.ram("screen") == wanted {
                return;
            }
            self.frame(buttons);
        }
        panic!(
            "screen {} after {limit} frames, not {wanted}",
            self.ram("screen")
        );
    }

    /// Runs the first second, which brings up the menu.
    fn power_on(&mut self) {
        for _ in 0..60 {
            self.frame(Buttons::empty());
        }
        assert_eq!(self.ram("screen"), MENU);
    }

    /// Presses `button` for one frame, then lets it go for one.
    fn press(&mut self, button: Buttons) {
        self.frame(button);
        self.frame(Buttons::empty());
    }

    /// The saved block's checksum: its bytes added, plus $5A (stats.s).
    fn save_checksum_ok(&self) -> bool {
        let start = self.address("save_start") - SAVE_RAM;
        let end = self.address("save_end") - SAVE_RAM;
        let sum = self.save_ram()[start..end]
            .iter()
            .fold(0x5A_u8, |sum, &byte| sum.wrapping_add(byte));
        sum == self.save_ram()[end]
    }
}

#[test]
#[ignore = "needs Gorlorn's ROM: run scripts/build-games.sh"]
fn draws_the_expected_pictures() {
    let mut game = Game::boot();
    let mut failures = Vec::new();
    for (frame, expected) in PICTURES {
        while game.frame < frame {
            let buttons = if game.frame + 1 == 70 {
                Buttons::START
            } else {
                Buttons::empty()
            };
            game.frame(buttons);
        }
        let actual = fnv1a(game.nes.frame().pixels());
        if actual != expected {
            failures.push(format!(
                "frame {frame}: hash {actual:#018x}, expected {expected:#018x}; see it with \
                 `nes screenshot tests/roms/games/gorlorn/gorlorn.nes -o frame.png --frames {frame} --press start@70`"
            ));
        }
    }
    assert!(failures.is_empty(), "{}", failures.join("\n"));
}

#[test]
#[ignore = "needs Gorlorn's ROM: run scripts/build-games.sh"]
fn plays_a_game_and_keeps_its_statistics() {
    let mut game = Game::boot();
    game.power_on();
    assert!(game.save_checksum_ok(), "a new cartridge's save is set up");
    assert_eq!(game.counter("save_games"), 0);

    game.press(Buttons::START);
    assert_eq!(game.ram("screen"), SUMMON);
    game.until_screen(PLAY, Buttons::empty(), 300);

    // The hero shoots only while A is held.
    for _ in 0..60 {
        game.frame(Buttons::empty());
    }
    assert_eq!(game.counter("game_shots"), 0, "the hero waits for A");

    // Holding A in the middle, the hero shoots every 15 frames, except
    // while frozen by a hit (120 frames each), and the enemies come.
    for _ in 0..600 {
        game.frame(Buttons::A);
    }
    let hits = u64::from(70 - game.ram("hero_health")) / 10;
    assert!(hits > 0, "the enemies hit back");
    assert!(
        game.counter("game_shots") >= (600 - 120 * hits) / 15,
        "the hero fires while A is held"
    );
    assert!(game.counter("game_kills") > 0, "and hits something");
    assert!(game.counter("game_score") >= 2 * game.counter("game_kills"));

    // Until they win.
    game.until_screen(DEATH, Buttons::A, 20_000);
    let score = game.counter("game_score");
    let shots = game.counter("game_shots");
    let kills = game.counter("game_kills");
    assert!(game.save_checksum_ok());
    assert_eq!(game.counter("save_games"), 1);
    assert_eq!(game.counter("save_high_score"), score);
    assert_eq!(game.counter("save_career_score"), score);
    assert_eq!(game.counter("save_shots"), shots);
    assert_eq!(game.counter("save_kills"), kills);
    assert_eq!(game.ram("new_high_score"), 1);

    // The battery keeps it for the next session.
    let saved = game.save_ram().to_vec();
    let mut next = Game::boot();
    next.nes
        .board_mut()
        .load_save_ram(&saved)
        .expect("RAM the size of the cartridge's");
    next.power_on();
    assert!(next.save_checksum_ok());
    assert_eq!(next.counter("save_games"), 1);
    assert_eq!(next.counter("save_high_score"), score);

    // The statistics page opens and closes, and the grid comes back.
    next.press(Buttons::DOWN);
    next.press(Buttons::A);
    assert_eq!(next.ram("screen"), STATS);
    for _ in 0..60 {
        next.frame(Buttons::empty());
    }
    assert_ne!(next.ram("text_line"), 0, "the page shows");
    next.press(Buttons::B);
    next.until_screen(MENU, Buttons::empty(), 120);
    assert_eq!(next.ram("grid_drop"), 0);
}

#[test]
#[ignore = "needs Gorlorn's ROM: run scripts/build-games.sh"]
fn the_field_holds_more_than_one_set_of_sprites() {
    let mut game = Game::boot();
    game.power_on();
    game.press(Buttons::START);
    game.until_screen(PLAY, Buttons::empty(), 300);

    // Left alone, the enemies gather. An enemy is two sprites, and the PPU
    // holds 64, so more than 32 enemies' worth of sprites cannot be shown
    // at once without the second set the horizon bar brings.
    let mut most = 0;
    let mut most_split = (0, 0);
    while game.ram("screen") == PLAY && game.frame < 6000 {
        game.frame(Buttons::empty());
        let lines = game.enemy_lines();
        let above = lines.iter().filter(|&&line| line < HORIZON).count();
        if lines.len() > most {
            most = lines.len();
            most_split = (above, lines.len() - above);
        }
    }
    assert!(most > 16, "at most {most} enemies at once");
    assert!(
        most_split.0 > 0 && most_split.1 > 0,
        "{most} enemies, {most_split:?} above and below the horizon"
    );
}

#[test]
#[ignore = "needs Gorlorn's ROM: run scripts/build-games.sh"]
fn a_damaged_save_starts_again_from_zero() {
    let mut game = Game::boot();
    game.power_on();
    let mut saved = game.save_ram().to_vec();
    let games = game.address("save_games") - SAVE_RAM;
    saved[games + DIGITS - 1] = 7; // a game recorded, but the checksum not updated

    let mut next = Game::boot();
    next.nes
        .board_mut()
        .load_save_ram(&saved)
        .expect("RAM the size of the cartridge's");
    next.power_on();
    assert!(next.save_checksum_ok());
    assert_eq!(next.counter("save_games"), 0);
}
