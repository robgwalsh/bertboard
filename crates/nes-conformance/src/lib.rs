//! The emulator's scoreboard: every test ROM that judges an emulator
//! automatically, run on the core and scored.
//!
//! [`catalogue`] lists the suites and the files they need; [`scoreboard`]
//! runs them and keeps the results, which the tests hold the core to, and
//! [`markdown`] writes them out as `docs/conformance.md`, the page the web
//! app links to. Each kind of suite has its runner: blargg's ROMs and
//! those written in his style ([`blargg`]), Holy Mapperel, AccuracyCoin,
//! nestest and SingleStepTests.

mod accuracy_coin;
pub mod blargg;
pub mod catalogue;
mod holy_mapperel;
pub mod markdown;
mod nestest;
pub mod scoreboard;
mod screen;
mod single_step;

use std::io;
use std::path::PathBuf;

use nes_core::{Board, Cartridge, Nes};
use serde::{Deserialize, Serialize};
use thiserror::Error;

/// Frames in a second of the NTSC console's time, near enough for limits.
const FRAMES_PER_SECOND: u32 = 60;

/// The most lines of a test's own report kept as the reason it failed.
const DETAIL_LINES: usize = 12;

/// What one test concluded.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "result", rename_all = "lowercase")]
pub enum Verdict {
    /// The emulator behaved as the console does.
    Pass,
    /// It did not, or the test never finished.
    Fail {
        /// What the test reported, or why it gave no result.
        detail: String,
    },
}

impl Verdict {
    fn fail(detail: impl Into<String>) -> Self {
        Self::Fail {
            detail: detail.into(),
        }
    }
}

/// What a test exercises, by part of the console.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Area {
    /// The 6502 core: instructions, timing, interrupts.
    Cpu,
    /// The picture processor.
    Ppu,
    /// The sound channels and the frame counter.
    Apu,
    /// Sprite and sample DMA, and what they do to other reads.
    Dma,
    /// Cartridge boards and their mapper chips.
    Cartridge,
}

impl Area {
    /// The part's name, as a heading.
    #[must_use]
    pub fn name(self) -> &'static str {
        match self {
            Self::Cpu => "CPU",
            Self::Ppu => "PPU",
            Self::Apu => "APU",
            Self::Dma => "DMA",
            Self::Cartridge => "Cartridge",
        }
    }
}

/// Test data that could not be read: fetch it first.
#[derive(Debug, Error)]
pub enum DataError {
    /// A file could not be read.
    #[error("{}: {source} (fetch the test data with scripts/fetch-test-data.sh)", path.display())]
    Read {
        /// The file.
        path: PathBuf,
        /// Why.
        #[source]
        source: io::Error,
    },
    /// A SingleStepTests file is not the JSON it should be.
    #[error("{}: {source}", path.display())]
    Json {
        /// The file.
        path: PathBuf,
        /// Why.
        #[source]
        source: serde_json::Error,
    },
}

/// A console with `rom` plugged in, or the verdict when it cannot run it.
fn power_on(rom: &[u8]) -> Result<Nes, Verdict> {
    let cartridge = Cartridge::from_ines(rom).map_err(|err| Verdict::fail(err.to_string()))?;
    Nes::new(cartridge).map_err(|err| Verdict::fail(err.to_string()))
}

/// The board alone, for nestest, which drives the CPU itself.
fn power_on_board(rom: &[u8]) -> Result<Board, Verdict> {
    let cartridge = Cartridge::from_ines(rom).map_err(|err| Verdict::fail(err.to_string()))?;
    Board::new(cartridge).map_err(|err| Verdict::fail(err.to_string()))
}

/// A test's own words, made fit to show: terminal colour codes removed
/// (Bisqwit's tests print them), blank lines dropped, at most
/// [`DETAIL_LINES`] lines.
fn summarise(text: &str) -> String {
    let mut plain = String::with_capacity(text.len());
    let mut chars = text.chars();
    while let Some(c) = chars.next() {
        if c == '\u{1b}' {
            // `ESC [`, parameters, then a letter ends the sequence.
            chars.by_ref().find(char::is_ascii_alphabetic);
        } else {
            plain.push(c);
        }
    }
    plain
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .take(DETAIL_LINES)
        .collect::<Vec<_>>()
        .join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn summaries_drop_colour_codes_and_blank_lines() {
        assert_eq!(
            summarise("\u{1b}[0;37mTEST: oam\n\n  \u{1b}[1;31mFailed #2\n"),
            "TEST: oam\nFailed #2"
        );
        let long = "line\n".repeat(DETAIL_LINES + 5);
        assert_eq!(summarise(&long).lines().count(), DETAIL_LINES);
    }
}
