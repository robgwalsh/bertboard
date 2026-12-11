//! Save states, caught while Holy Mapperel is switching banks, must carry on
//! exactly as the console they were saved from, on every board it tests that
//! the core runs.
//!
//! Needs test data: `scripts/fetch-test-data.sh roms`.

use std::fs;
use std::path::PathBuf;

use nes_conformance::catalogue::{HOLY_MAPPEREL, HOLY_MAPPEREL_DIR};
use nes_core::{Cartridge, Nes};

/// A console with the Holy Mapperel ROM `name` plugged in, if the core runs
/// its board.
fn console(name: &str) -> Option<Nes> {
    let path: PathBuf = [
        env!("CARGO_MANIFEST_DIR"),
        "..",
        "..",
        "tests",
        "roms",
        HOLY_MAPPEREL_DIR,
        &format!("{name}.nes"),
    ]
    .iter()
    .collect();
    let rom = fs::read(&path).unwrap_or_else(|err| panic!("{}: {err}", path.display()));
    let cartridge = Cartridge::from_ines(&rom).unwrap_or_else(|err| panic!("{name}: {err}"));
    Nes::new(cartridge).ok()
}

fn run(nes: &mut Nes, frames: u32) {
    for _ in 0..frames {
        nes.run_frame().expect("Holy Mapperel never jams");
    }
}

#[test]
#[ignore = "needs test data: run scripts/fetch-test-data.sh roms"]
fn save_states_carry_on_exactly() {
    let mut boards = 0;
    for &name in HOLY_MAPPEREL {
        let Some(mut nes) = console(name) else {
            continue;
        };
        boards += 1;
        // A few frames in, the test is stepping through banks.
        run(&mut nes, 20);
        let state = nes.save_state();
        run(&mut nes, 20);

        let mut restored = console(name).expect("it ran a moment ago");
        restored
            .load_state(&state)
            .unwrap_or_else(|err| panic!("{name}: {err}"));
        run(&mut restored, 20);
        assert!(
            restored.save_state() == nes.save_state(),
            "{name}: the restored console went its own way"
        );
    }
    assert!(boards > 0, "no Holy Mapperel ROM ran");
}
