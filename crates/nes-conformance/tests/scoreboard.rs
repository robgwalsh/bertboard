//! The scoreboard must be what the core scores now, and its page must be
//! the scoreboard written out.
//!
//! Each suite runs again and must match `crates/nes-conformance/scoreboard.json`
//! test for test: a regression fails, and so does an improvement that was not
//! recorded. Record one with
//! `cargo run --release -p nes-cli -- conformance run --write`, which
//! writes `docs/conformance.md` too.
//!
//! The suites need test data: `scripts/fetch-test-data.sh roms` (and
//! `singlestep` for `single_step`). Run in release: SingleStepTests parses
//! ~600 MB of JSON.

use std::fs;
use std::path::PathBuf;

use nes_conformance::catalogue::SUITES;
use nes_conformance::markdown;
use nes_conformance::scoreboard::{self, Scoreboard};

fn workspace(path: &str) -> PathBuf {
    [env!("CARGO_MANIFEST_DIR"), "..", "..", path]
        .iter()
        .collect()
}

fn committed() -> Scoreboard {
    let path = workspace("crates/nes-conformance/scoreboard.json");
    let json = fs::read_to_string(&path).unwrap_or_else(|err| panic!("{}: {err}", path.display()));
    serde_json::from_str(&json).unwrap_or_else(|err| panic!("{}: {err}", path.display()))
}

/// Runs the suite `id` and compares it with the scoreboard.
fn check(id: &str) {
    let suite = SUITES
        .iter()
        .find(|suite| suite.id == id)
        .unwrap_or_else(|| panic!("no suite `{id}`"));
    let fresh =
        scoreboard::run(&workspace("tests/roms"), &[suite]).unwrap_or_else(|err| panic!("{err}"));
    let committed = committed();
    let recorded: Vec<_> = committed
        .suites
        .into_iter()
        .filter(|result| result.id == id)
        .collect();
    let changes = scoreboard::changes(&recorded, &fresh);
    assert!(
        recorded == fresh,
        "{id} differs from the scoreboard ({} changed tests):\n  {}\nIf it improved, record it: cargo run --release -p nes-cli -- conformance run --write",
        changes.len(),
        changes.join("\n  ")
    );
}

/// A test for each suite, named after it.
macro_rules! suites {
    ($($test:ident => $id:literal,)*) => {
        $(
            #[test]
            #[ignore = "needs test data: run scripts/fetch-test-data.sh all"]
            fn $test() {
                check($id);
            }
        )*

        const TESTED: &[&str] = &[$($id),*];
    };
}

suites! {
    accuracycoin => "accuracycoin",
    nestest => "nestest",
    single_step => "single-step",
    instr_test_v5 => "instr_test-v5",
    instr_misc => "instr_misc",
    instr_timing => "instr_timing",
    cpu_timing_test6 => "cpu_timing_test6",
    branch_timing_tests => "branch_timing_tests",
    cpu_dummy_reads => "cpu_dummy_reads",
    cpu_dummy_writes => "cpu_dummy_writes",
    cpu_exec_space => "cpu_exec_space",
    cpu_interrupts_v2 => "cpu_interrupts_v2",
    cpu_reset => "cpu_reset",
    blargg_ppu_tests => "blargg_ppu_tests",
    sprite_hit_tests => "sprite_hit_tests",
    ppu_vbl_nmi => "ppu_vbl_nmi",
    sprite_overflow_tests => "sprite_overflow_tests",
    oam_read => "oam_read",
    oam_stress => "oam_stress",
    ppu_open_bus => "ppu_open_bus",
    ppu_read_buffer => "ppu_read_buffer",
    apu_test => "apu_test",
    blargg_apu_2005 => "blargg_apu_2005",
    apu_reset => "apu_reset",
    dmc_dma_during_read4 => "dmc_dma_during_read4",
    sprdma_and_dmc_dma => "sprdma_and_dmc_dma",
    read_joy3 => "read_joy3",
    mmc3_test_2 => "mmc3_test_2",
    holy_mapperel => "holy-mapperel",
}

#[test]
fn every_suite_is_tested_and_on_the_scoreboard() {
    let catalogue: Vec<_> = SUITES.iter().map(|suite| suite.id).collect();
    assert_eq!(TESTED, catalogue.as_slice(), "a test per suite, in order");
    let committed: Vec<_> = committed()
        .suites
        .into_iter()
        .map(|suite| suite.id)
        .collect();
    assert_eq!(
        committed, catalogue,
        "the scoreboard has every suite: record it with conformance run --write"
    );
}

#[test]
fn the_page_is_the_scoreboard_written_out() {
    let path = workspace("docs/conformance.md");
    let page = fs::read_to_string(&path).unwrap_or_else(|err| panic!("{}: {err}", path.display()));
    assert!(
        page.replace("\r\n", "\n") == markdown::page(&committed()),
        "{} is not the scoreboard written out: write it with conformance run --write",
        path.display()
    );
}
