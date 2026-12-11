//! Damian Yerrick's Holy Mapperel: a test program for cartridge boards. It
//! works out which board it is on from how it mirrors nametables, measures
//! its ROM and RAM, steps through every bank of every window, checks the IRQ,
//! and prints a report. Each ROM's file name gives its board and sizes, so
//! the report it should print follows from the name.

use nes_core::Nes;

use crate::screen::screen_text;
use crate::{FRAMES_PER_SECOND, Verdict, power_on};

/// Longer than any board's test takes, with a wide margin.
const FRAME_LIMIT: u32 = 60 * 60;
/// Frames the report must stay the same for: the program beeps the result
/// after printing it, and could still be changing it.
const SETTLED_FRAMES: u32 = 60;
/// The report's last line, once the test has finished.
const LAST_LINE: &str = "DETAILED TEST RESULT";

/// Runs the Holy Mapperel ROM `rom`, named `name`, and checks its report.
pub(crate) fn run(name: &str, rom: &[u8]) -> Verdict {
    let mut nes = match power_on(rom) {
        Ok(nes) => nes,
        Err(verdict) => return verdict,
    };
    let Some(report) = report(&mut nes) else {
        return Verdict::fail(format!(
            "no report after {} seconds",
            FRAME_LIMIT / FRAMES_PER_SECOND
        ));
    };
    let report: Vec<&str> = report.lines().take(5).map(str::trim).collect();
    let expected = expected_report(name);
    // The first line names the board after the mapper number.
    let matches = report.len() == expected.len()
        && report[0].starts_with(&expected[0])
        && report[1..] == expected[1..];
    if matches {
        Verdict::Pass
    } else {
        Verdict::fail(format!(
            "reported:\n{}\nexpected:\n{}",
            report.join("\n"),
            expected.join("\n")
        ))
    }
}

/// Runs `nes` until its report stops changing.
fn report(nes: &mut Nes) -> Option<String> {
    let mut last = String::new();
    let mut unchanged = 0;
    for _ in 0..FRAME_LIMIT {
        nes.run_frame().ok()?;
        let text = screen_text(nes);
        unchanged = if text == last { unchanged + 1 } else { 0 };
        last = text;
        if unchanged == SETTLED_FRAMES && last.contains(LAST_LINE) {
            return Some(last);
        }
    }
    None
}

/// The first five lines of the report a ROM named `name` should print, from
/// Holy Mapperel's naming: `M<mapper>_P<PRG ROM>K`, then `_C<CHR ROM>K` or
/// `_CR<CHR RAM>K` (8 KiB of CHR RAM if neither), then `_S<RAM>K` or
/// `_W<RAM>K` for PRG RAM with or without a battery, then the mirroring.
fn expected_report(name: &str) -> Vec<String> {
    let mut mapper = 0u16;
    let mut prg_rom_size = 0u16;
    let mut chr = (8u16, "RAM");
    let mut work_ram_size = None;
    for part in name.split('_') {
        let size = |prefix: &str| part.strip_prefix(prefix)?.strip_suffix('K')?.parse().ok();
        if let Some(number) = part.strip_prefix('M') {
            // A submapper may follow the number, as in `M78.3`.
            let number = number.split_once('.').map_or(number, |(number, _)| number);
            mapper = number.parse().unwrap_or_default();
        } else if let Some(kib) = size("P") {
            prg_rom_size = kib;
        } else if let Some(kib) = size("CR") {
            chr = (kib, "RAM");
        } else if let Some(kib) = size("C") {
            chr = (kib, "ROM");
        } else if let Some(kib) = size("S").or_else(|| size("W")) {
            work_ram_size = Some(kib);
        }
    }
    // Boards without CHR banking reach only the first 8 KiB of a larger RAM.
    if chr.1 == "RAM" && [0, 2, 3, 7, 34, 180].contains(&mapper) {
        chr.0 = 8;
    }
    vec![
        format!("{mapper:03} "),
        format!("{prg_rom_size}K PRG ROM"),
        work_ram_size.map_or_else(
            || "PRG RAM MISSING".to_owned(),
            |kib| format!("{kib}K PRG RAM OK"),
        ),
        format!("{}K CHR {} OK", chr.0, chr.1),
        format!("{LAST_LINE}: 0000"),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_name_gives_the_report() {
        assert_eq!(
            expected_report("M1_P128K_C32K_S8K"),
            [
                "001 ",
                "128K PRG ROM",
                "8K PRG RAM OK",
                "32K CHR ROM OK",
                "DETAILED TEST RESULT: 0000"
            ]
        );
        assert_eq!(
            expected_report("M78.3_P128K_C64K")[..3],
            ["078 ", "128K PRG ROM", "PRG RAM MISSING"]
        );
        // NROM with 32 KiB of CHR RAM reaches only 8 KiB of it.
        assert_eq!(expected_report("M0_P32K_CR32K_V")[3], "8K CHR RAM OK");
    }
}
