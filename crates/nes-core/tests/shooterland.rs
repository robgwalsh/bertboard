//! Shooterland, the second game in `games/`, on the core: its pictures,
//! every level played for a while with every tick inside its frame, and the
//! save files its battery keeps. The game's variables are found by name in
//! ld65's label file.
//!
//! The rules themselves are checked tick by tick against the `shooterland`
//! package's simulation by the web app's `oracle.test.ts`; this test plays
//! all 138 levels, which the core does quickly without tracing.
//!
//! A picture that changes is looked at (`nes screenshot`, `nes compare`)
//! before its new hash is taken.
//!
//! Needs the ROM: `scripts/build-games.sh` (requires cc65).

mod common;

use std::collections::HashMap;
use std::fs;

use nes_core::{Buttons, Cartridge, Nes, Port};

/// The game's screens, as `screen` holds them (screens.s).
const MAP: u8 = 3;
const PLAY: u8 = 6;
const RESULT: u8 = 7;

/// The sim's outcomes (sim.s).
const LOST: u8 = 2;

/// The battery RAM's first address.
const SAVE_RAM: usize = 0x6000;
/// The fixed program banks' place in the iNES image: after the header and
/// fourteen 8 KB banks.
const FIXED_IN_ROM: usize = 16 + 14 * 0x2000;
const FIXED_ADDRESS: usize = 0xC000;
/// Worlds the cartridge holds (levels.s).
const WORLDS: usize = 6;

/// `(frame, FNV-1a hash of the picture's colour indices, button pressed at
/// frame 30)`: the logo fading in, and the title.
const PICTURES: [(u64, u64, Buttons); 2] = [
    (100, 0xa8b3_cc54_0a28_a9fa, Buttons::empty()),
    (90, 0x2e61_6bb3_6f10_8cef, Buttons::START),
];

fn fnv1a(bytes: &[u8]) -> u64 {
    bytes.iter().fold(0xcbf2_9ce4_8422_2325, |hash, &byte| {
        (hash ^ u64::from(byte)).wrapping_mul(0x0000_0100_0000_01b3)
    })
}

/// The console running Shooterland, and the addresses of its labels.
struct Game {
    nes: Nes,
    rom: Vec<u8>,
    labels: HashMap<String, usize>,
    frame: u64,
}

impl Game {
    fn boot() -> Self {
        let rom = fs::read(common::test_data("games/shooterland/shooterland.nes"))
            .expect("the ROM: run scripts/build-games.sh");
        let labels = fs::read_to_string(common::test_data(
            "games/shooterland/shooterland.labels.txt",
        ))
        .expect("the label file");
        // VICE label format: `al 0066CC .dying_ticks`.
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
            rom,
            labels,
            frame: 0,
        }
    }

    /// Boots with `save` as the battery RAM.
    fn boot_with(save: &[u8]) -> Self {
        let mut game = Self::boot();
        game.nes
            .board_mut()
            .load_save_ram(save)
            .expect("RAM the size of the cartridge's");
        game
    }

    fn address(&self, label: &str) -> usize {
        *self
            .labels
            .get(label)
            .unwrap_or_else(|| panic!("no label {label}"))
    }

    /// A byte of work RAM or of the cartridge's RAM.
    fn ram(&self, label: &str) -> u8 {
        self.byte_at(self.address(label))
    }

    fn byte_at(&self, address: usize) -> u8 {
        if address >= SAVE_RAM {
            self.save_ram()[address - SAVE_RAM]
        } else {
            self.nes.board().ram()[address]
        }
    }

    /// A little-endian counter of `bytes` bytes.
    fn number(&self, label: &str, bytes: usize) -> u32 {
        let address = self.address(label);
        (0..bytes).rev().fold(0, |value, i| {
            (value << 8) | u32::from(self.byte_at(address + i))
        })
    }

    /// A byte of the fixed program banks, by its CPU address.
    fn rom_byte(&self, label: &str, index: usize) -> u8 {
        self.rom[FIXED_IN_ROM + self.address(label) - FIXED_ADDRESS + index]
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

    /// Lets 20 frames pass, then presses `button` for one.
    fn press(&mut self, button: Buttons) {
        for _ in 0..20 {
            self.frame(Buttons::empty());
        }
        self.frame(button);
    }

    /// From power-on, through the logo, the title and file 1, to the map.
    fn enter_map(&mut self) {
        self.press(Buttons::START);
        self.press(Buttons::START);
        self.press(Buttons::A);
        assert_eq!(self.ram("screen"), MAP);
    }

    /// From the map, through the level's intro, to its first tick.
    fn enter_play(&mut self) {
        self.press(Buttons::A);
        self.press(Buttons::A);
        for _ in 0..30 {
            if self.number("ticks", 3) > 0 {
                break;
            }
            self.frame(Buttons::empty());
        }
        assert_eq!(self.ram("screen"), PLAY);
        assert_eq!(self.number("ticks", 3), 1, "the level started");
    }

    /// The offset in a save file of a field of `save` (save.s).
    fn field(&self, label: &str) -> usize {
        self.address(label) - self.address("save")
    }

    /// File 1's offset in the battery RAM.
    fn file_one(&self) -> usize {
        self.address("save_files") - SAVE_RAM
    }

    /// Whether file `slot`'s checksum holds: its bytes added, plus $5A.
    fn file_checksum_ok(&self, slot: usize) -> bool {
        let size = self.field("save_checksum");
        let start = self.file_one() + slot * 0x140;
        let sum = self.save_ram()[start..start + size]
            .iter()
            .fold(0x5A_u8, |sum, &byte| sum.wrapping_add(byte));
        sum == self.save_ram()[start + size]
    }

    /// A battery image whose file 1 has every level cleared within its time
    /// to beat, with the map at `level`.
    fn every_level_open(&self, level: usize) -> Vec<u8> {
        let mut image = vec![0_u8; self.save_ram().len()];
        let size = self.field("save_checksum");
        let file = self.file_one();
        let mut bytes = vec![0_u8; size + 1];
        bytes[..7].copy_from_slice(b"SHOOTER");
        bytes[self.field("save_version")] = 1;
        let world = (0..WORLDS)
            .rev()
            .find(|&w| usize::from(self.rom_byte("world_first", w)) <= level)
            .expect("a world");
        bytes[self.field("save_world")] = u8::try_from(world).expect("a world number");
        bytes[self.field("save_level")] =
            u8::try_from(level - usize::from(self.rom_byte("world_first", world)))
                .expect("a level number");
        let best = self.field("save_best");
        let levels = (self.field("save_checksum") - best) / 2;
        for i in 0..levels {
            bytes[best + 2 * i] = 1;
        }
        bytes[size] = bytes[..size]
            .iter()
            .fold(0x5A_u8, |sum, &byte| sum.wrapping_add(byte));
        image[file..=file + size].copy_from_slice(&bytes);
        image
    }

    /// How many levels the cartridge holds.
    fn level_count(&self) -> usize {
        (self.field("save_checksum") - self.field("save_best")) / 2
    }
}

#[test]
#[ignore = "needs Shooterland's ROM: run scripts/build-games.sh"]
fn draws_the_expected_pictures() {
    let mut failures = Vec::new();
    for (frame, expected, button) in PICTURES {
        let mut game = Game::boot();
        while game.frame < frame {
            let buttons = if game.frame + 1 == 30 {
                button
            } else {
                Buttons::empty()
            };
            game.frame(buttons);
        }
        let actual = fnv1a(game.nes.frame().pixels());
        if actual != expected {
            let press = if button.is_empty() {
                String::new()
            } else {
                " --press start@30".to_owned()
            };
            failures.push(format!(
                "frame {frame}: hash {actual:#018x}, expected {expected:#018x}; see it with \
                 `nes screenshot tests/roms/games/shooterland/shooterland.nes -o frame.png \
                 --frames {frame}{press}`"
            ));
        }
    }
    assert!(failures.is_empty(), "{}", failures.join("\n"));
}

#[test]
#[ignore = "needs Shooterland's ROM: run scripts/build-games.sh"]
fn every_level_ticks_once_a_frame() {
    let first = Game::boot();
    let levels = first.level_count();
    let mut failures = Vec::new();
    for level in 0..levels {
        let save = first.every_level_open(level);
        let mut game = Game::boot_with(&save);
        game.enter_map();
        game.enter_play();
        // Sweep the cursor and fire, over and over.
        let pattern = [
            Buttons::A,
            Buttons::empty(),
            Buttons::LEFT,
            Buttons::empty(),
            Buttons::UP,
            Buttons::empty(),
        ];
        let mut ticks = game.number("ticks", 3);
        for i in 0..600 {
            game.frame(pattern[(i / 5) % pattern.len()]);
            if game.ram("status") != 0 {
                break;
            }
            let now = game.number("ticks", 3);
            if game.ram("loop_idle") == 0 || now != ticks + 1 {
                failures.push(format!("level {level}: tick {} ran late", ticks + 1));
                break;
            }
            ticks = now;
        }
    }
    assert!(failures.is_empty(), "{}", failures.join("\n"));
}

#[test]
#[ignore = "needs Shooterland's ROM: run scripts/build-games.sh"]
fn quitting_a_level_is_kept_as_a_loss() {
    let mut game = Game::boot();
    for _ in 0..5 {
        game.frame(Buttons::empty());
    }
    assert!(
        game.file_checksum_ok(0),
        "a new cartridge's files are set up"
    );
    game.enter_map();
    game.enter_play();

    // Six seconds in, pause and quit: after five seconds that is a loss.
    for _ in 0..360 {
        game.frame(Buttons::empty());
    }
    game.press(Buttons::START);
    game.press(Buttons::DOWN);
    game.press(Buttons::DOWN);
    game.press(Buttons::A);
    for _ in 0..10 {
        game.frame(Buttons::empty());
    }
    assert_eq!(game.ram("screen"), MAP);
    assert!(game.file_checksum_ok(0));
    let file = game.file_one();
    let losses = file + game.field("save_losses");
    let seconds = file + game.field("save_seconds");
    assert_eq!(game.save_ram()[losses], 1);
    assert!(game.save_ram()[seconds] >= 6, "the time played is kept");

    // The battery keeps it for the next session.
    let saved = game.save_ram().to_vec();
    let mut next = Game::boot_with(&saved);
    next.enter_map();
    assert!(next.file_checksum_ok(0));
    assert_eq!(next.number("save_losses", 3), 1);
}

#[test]
#[ignore = "needs Shooterland's ROM: run scripts/build-games.sh"]
fn rosco_empties_the_bank_of_a_player_who_does_nothing() {
    let mut game = Game::boot();
    game.enter_map();
    game.enter_play();
    // Level 1-1: Rosco leaves his stump after 30 seconds and takes $1 at
    // the bank 13 seconds later, from a bank holding nothing.
    for _ in 0..60 * 50 {
        if game.ram("screen") == RESULT {
            break;
        }
        game.frame(Buttons::empty());
    }
    assert_eq!(game.ram("screen"), RESULT);
    assert_eq!(game.ram("status"), LOST);
    assert_eq!(game.ram("rosco_emerged"), 1);
    assert_eq!(game.ram("result_won"), 0, "the result says so");
    assert_eq!(game.number("save_losses", 3), 1);
    assert_eq!(game.number("save_wins", 3), 0);
    assert!(game.file_checksum_ok(0));
}

#[test]
#[ignore = "needs Shooterland's ROM: run scripts/build-games.sh"]
fn a_damaged_file_starts_again_as_a_new_game() {
    let mut game = Game::boot();
    game.frame(Buttons::empty());
    let mut saved = game.every_level_open(40);
    let wins = game.file_one() + game.field("save_wins");
    saved[wins] = 7; // a win recorded, but the checksum not updated

    let mut next = Game::boot_with(&saved);
    for _ in 0..5 {
        next.frame(Buttons::empty());
    }
    assert!(next.file_checksum_ok(0));
    assert_eq!(next.save_ram()[wins], 0);
    let best = next.file_one() + next.field("save_best");
    assert_eq!(next.save_ram()[best], 0, "no level is cleared");
}
