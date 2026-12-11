//! The scoreboard as a Markdown page, `docs/conformance.md`, for reading on
//! GitHub: the score, each part of the console's share of it, what fails and
//! why, the tests that conflict with others and why, the suites, every test,
//! the score's history and what is left out.
//!
//! `nes conformance run --write` writes it beside the scoreboard's JSON, and
//! a test holds the two together, so it is never edited by hand.

use std::fmt::{self, Display, Formatter};

use crate::scoreboard::{Conflicting, GroupResult, Scoreboard, SuiteResult, TestResult};
use crate::{Area, Verdict};

/// The parts of the console, in the order the page lists them.
const AREAS: [Area; 5] = [Area::Cpu, Area::Ppu, Area::Apu, Area::Dma, Area::Cartridge];

/// The mark of a test that conflicts with another, and is not scored.
const CONFLICTING: &str = "⚖️";

/// The scoreboard `board` as a Markdown page.
#[must_use]
pub fn page(board: &Scoreboard) -> String {
    Page(board).to_string()
}

/// A scoreboard, displayed as its page.
struct Page<'a>(&'a Scoreboard);

/// Tests passed out of tests scored, and how many more ran unscored.
#[derive(Clone, Copy, Default)]
struct Score {
    passed: usize,
    total: usize,
    conflicting: usize,
}

impl Score {
    fn of<'a>(groups: impl IntoIterator<Item = &'a GroupResult>) -> Self {
        groups
            .into_iter()
            .flat_map(|group| &group.tests)
            .fold(Self::default(), |score, test| {
                if test.scored() {
                    Self {
                        passed: score.passed + usize::from(test.verdict == Verdict::Pass),
                        total: score.total + 1,
                        ..score
                    }
                } else {
                    Self {
                        conflicting: score.conflicting + 1,
                        ..score
                    }
                }
            })
    }

    /// A tick when every scored test passes, else a cross.
    fn mark(self) -> &'static str {
        if self.passed == self.total {
            "✅"
        } else {
            "❌"
        }
    }

    /// The share passed, to a tenth of a percent, rounded down so that only
    /// a clean sweep reads 100%.
    fn share(self) -> String {
        match (self.passed * 1000).checked_div(self.total) {
            Some(tenths) => format!("{}.{}%", tenths / 10, tenths % 10),
            None => "–".to_owned(),
        }
    }
}

impl Display for Score {
    fn fmt(&self, f: &mut Formatter<'_>) -> fmt::Result {
        write!(f, "{} / {}", self.passed, self.total)
    }
}

/// `text` made safe in a table cell.
fn cell(text: &str) -> String {
    text.replace('|', "\\|")
}

/// A test's place as a heading: its suite, its group if it has one, and its
/// name.
fn heading(suite: &SuiteResult, group: &GroupResult, test: &TestResult) -> String {
    let place = [suite.title.as_str(), group.title.as_str()]
        .into_iter()
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join(" › ");
    format!("### {place}: `{}`", test.name)
}

/// A failing test's own report, as a block.
fn report(f: &mut Formatter<'_>, detail: &str) -> fmt::Result {
    writeln!(f, "```text")?;
    writeln!(f, "{detail}")?;
    writeln!(f, "```")
}

impl Page<'_> {
    /// Every test with where it is, in order.
    fn every_test(&self) -> impl Iterator<Item = (&SuiteResult, &GroupResult, &TestResult)> {
        self.0.suites.iter().flat_map(|suite| {
            suite
                .groups
                .iter()
                .flat_map(move |group| group.tests.iter().map(move |test| (suite, group, test)))
        })
    }

    fn summary(&self, f: &mut Formatter<'_>) -> fmt::Result {
        let board = self.0;
        let score = Score::of(board.suites.iter().flat_map(|suite| &suite.groups));
        writeln!(f, "# Conformance Scoreboard")?;
        writeln!(f)?;
        writeln!(
            f,
            "<!-- Written by `nes conformance run --write` from \
             crates/nes-conformance/scoreboard.json. Do not edit it by hand. -->"
        )?;
        writeln!(f)?;
        writeln!(
            f,
            "Every test ROM that judges an NES emulator by itself, run on this \
             emulator's core. A test passes or fails on what the ROM reports, \
             with no one looking at the picture or listening to the sound. \
             Which cartridge boards the emulator runs is on [Cartridge \
             boards](boards.md)."
        )?;
        writeln!(f)?;
        write!(
            f,
            "**{} of {} tests pass ({})** across {} suites",
            score.passed,
            score.total,
            score.share(),
            board.suites.len()
        )?;
        match board.history.last() {
            Some(entry) => writeln!(f, ", as of {}.", entry.date)?,
            None => writeln!(f, ".")?,
        }
        match score.conflicting {
            0 => Ok(()),
            1 => {
                writeln!(f)?;
                writeln!(
                    f,
                    "One more test runs but is not counted: it [conflicts with \
                     another](#conflicting-tests), so no emulator can pass both."
                )
            }
            more => {
                writeln!(f)?;
                writeln!(
                    f,
                    "{more} more tests run but are not counted: each [conflicts \
                     with another](#conflicting-tests), so no emulator can pass both."
                )
            }
        }
    }

    fn areas(&self, f: &mut Formatter<'_>) -> fmt::Result {
        writeln!(f, "| | Part | Passed | Share |")?;
        writeln!(f, "|---|---|--:|--:|")?;
        for area in AREAS {
            let groups = self
                .0
                .suites
                .iter()
                .flat_map(|suite| &suite.groups)
                .filter(|group| group.area == area);
            let score = Score::of(groups);
            if score.total > 0 {
                writeln!(
                    f,
                    "| {} | {} | {score} | {} |",
                    score.mark(),
                    area.name(),
                    score.share()
                )?;
            }
        }
        Ok(())
    }

    fn failures(&self, f: &mut Formatter<'_>) -> fmt::Result {
        writeln!(f, "## What fails")?;
        let mut any = false;
        for (suite, group, test) in self.every_test() {
            let Verdict::Fail { detail } = &test.verdict else {
                continue;
            };
            if test.scored() {
                any = true;
                writeln!(f)?;
                writeln!(f, "{}", heading(suite, group, test))?;
                writeln!(f)?;
                report(f, detail)?;
            }
        }
        if !any {
            writeln!(f)?;
            writeln!(f, "Nothing: every test counted passes.")?;
        }
        Ok(())
    }

    fn conflicts(&self, f: &mut Formatter<'_>) -> fmt::Result {
        writeln!(f, "## Conflicting tests")?;
        writeln!(f)?;
        writeln!(
            f,
            "Consoles differ: chips changed between revisions, and some behaviour \
             depends on the chip or even its temperature. Tests written on \
             different consoles can therefore contradict each other, so that \
             passing one means failing another. These tests still run and their \
             results are kept, but they are not counted in the score. Each is \
             listed with the test it contradicts and why both cannot pass."
        )?;
        let mut any = false;
        for (suite, group, test) in self.every_test() {
            let Some(Conflicting { with, reason }) = &test.conflict else {
                continue;
            };
            any = true;
            writeln!(f)?;
            writeln!(f, "{}", heading(suite, group, test))?;
            writeln!(f)?;
            writeln!(f, "Conflicts with **{with}**.")?;
            writeln!(f)?;
            writeln!(f, "{reason}")?;
            writeln!(f)?;
            match &test.verdict {
                Verdict::Pass => writeln!(f, "Here it passes.")?,
                Verdict::Fail { detail } => {
                    writeln!(f, "Here it fails:")?;
                    writeln!(f)?;
                    report(f, detail)?;
                }
            }
        }
        if !any {
            writeln!(f)?;
            writeln!(f, "None at present.")?;
        }
        Ok(())
    }

    fn suites(&self, f: &mut Formatter<'_>) -> fmt::Result {
        writeln!(f, "## Suites")?;
        writeln!(f)?;
        writeln!(f, "| | Suite | By | What it checks | Passed |")?;
        writeln!(f, "|---|---|---|---|--:|")?;
        for suite in &self.0.suites {
            let score = Score::of(&suite.groups);
            write!(
                f,
                "| {} | [{}]({}) | {} | {} | {score}",
                score.mark(),
                cell(&suite.title),
                suite.source,
                cell(&suite.author),
                cell(&suite.about),
            )?;
            match score.conflicting {
                0 => writeln!(f, " |")?,
                more => writeln!(f, " (and {more} {CONFLICTING}) |")?,
            }
        }
        Ok(())
    }

    fn tests(&self, f: &mut Formatter<'_>) -> fmt::Result {
        writeln!(f, "## Every test")?;
        writeln!(f)?;
        writeln!(
            f,
            "✅ passes, ❌ fails, {CONFLICTING} conflicts with another test and \
             is not counted."
        )?;
        for suite in &self.0.suites {
            let score = Score::of(&suite.groups);
            writeln!(f)?;
            writeln!(f, "<details>")?;
            writeln!(
                f,
                "<summary>{} {}: {score}</summary>",
                score.mark(),
                suite.title
            )?;
            for group in &suite.groups {
                writeln!(f)?;
                if !group.title.is_empty() {
                    writeln!(f, "**{}**", group.title)?;
                    writeln!(f)?;
                }
                for test in &group.tests {
                    let mark = match (&test.conflict, &test.verdict) {
                        (Some(_), _) => CONFLICTING,
                        (None, Verdict::Pass) => "✅",
                        (None, Verdict::Fail { .. }) => "❌",
                    };
                    writeln!(f, "- {mark} `{}`", test.name)?;
                }
            }
            writeln!(f)?;
            writeln!(f, "</details>")?;
        }
        Ok(())
    }

    fn history(&self, f: &mut Formatter<'_>) -> fmt::Result {
        writeln!(f, "## History")?;
        writeln!(f)?;
        writeln!(
            f,
            "The score on each day it changed. The total moves when tests are \
             added, or set aside as conflicting."
        )?;
        writeln!(f)?;
        writeln!(f, "| Date | Passed | Share |")?;
        writeln!(f, "|---|--:|--:|")?;
        for entry in &self.0.history {
            let score = Score {
                passed: entry.passed,
                total: entry.total,
                conflicting: 0,
            };
            writeln!(f, "| {} | {score} | {} |", entry.date, score.share())?;
        }
        Ok(())
    }

    fn left_out(&self, f: &mut Formatter<'_>) -> fmt::Result {
        writeln!(f, "## Left out")?;
        writeln!(f)?;
        writeln!(
            f,
            "Christopher Pow's collection holds more test ROMs than are run \
             here. These are left out:"
        )?;
        writeln!(f)?;
        for excluded in &self.0.excluded {
            let roms = excluded
                .roms
                .iter()
                .map(|rom| format!("`{rom}`"))
                .collect::<Vec<_>>()
                .join(", ");
            writeln!(f, "- **{}**: {roms}", excluded.reason)?;
        }
        Ok(())
    }
}

impl Display for Page<'_> {
    fn fmt(&self, f: &mut Formatter<'_>) -> fmt::Result {
        self.summary(f)?;
        writeln!(f)?;
        self.areas(f)?;
        writeln!(f)?;
        self.failures(f)?;
        writeln!(f)?;
        self.conflicts(f)?;
        writeln!(f)?;
        self.suites(f)?;
        writeln!(f)?;
        self.tests(f)?;
        writeln!(f)?;
        self.history(f)?;
        writeln!(f)?;
        self.left_out(f)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scoreboard::{Entry, Excluded};

    fn board() -> Scoreboard {
        let test = |name: &str, verdict| TestResult {
            name: name.to_owned(),
            verdict,
            conflict: None,
        };
        let conflicting = TestResult {
            conflict: Some(Conflicting {
                with: "Other › Test".to_owned(),
                reason: "Consoles disagree.".to_owned(),
            }),
            ..test("four", Verdict::fail("failed #4"))
        };
        Scoreboard {
            suites: vec![SuiteResult {
                id: "s".to_owned(),
                title: "Suite".to_owned(),
                author: "A | B".to_owned(),
                source: "https://example.org/suite".to_owned(),
                about: "Checks things.".to_owned(),
                groups: vec![GroupResult {
                    title: "Group".to_owned(),
                    area: Area::Ppu,
                    tests: vec![
                        test("one", Verdict::Pass),
                        test("two", Verdict::fail("failed #2")),
                        test("three", Verdict::Pass),
                        conflicting,
                    ],
                }],
            }],
            excluded: vec![Excluded {
                reason: "Demos".to_owned(),
                roms: vec!["a".to_owned(), "b".to_owned()],
            }],
            history: vec![Entry {
                date: "2026-12-10".to_owned(),
                passed: 2,
                total: 3,
            }],
        }
    }

    #[test]
    fn the_page_gives_the_score_and_what_fails() {
        let page = page(&board());
        for line in [
            "**2 of 3 tests pass (66.6%)** across 1 suites, as of 2026-12-10.",
            "| ❌ | PPU | 2 / 3 | 66.6% |",
            "## What fails\n\n### Suite › Group: `two`\n\n```text\nfailed #2\n```\n\n## Conflicting",
            "| ❌ | [Suite](https://example.org/suite) | A \\| B | Checks things. | 2 / 3 (and 1 ⚖️) |",
            "<summary>❌ Suite: 2 / 3</summary>",
            "- ✅ `one`\n- ❌ `two`\n- ✅ `three`\n- ⚖️ `four`",
            "| 2026-12-10 | 2 / 3 | 66.6% |",
            "- **Demos**: `a`, `b`",
        ] {
            assert!(page.contains(line), "{line}\nnot in\n{page}");
        }
        assert!(
            !page.contains("| CPU |"),
            "parts with no tests are left out"
        );
    }

    #[test]
    fn conflicting_tests_are_explained_and_not_counted() {
        let page = page(&board());
        for line in [
            "One more test runs but is not counted",
            "### Suite › Group: `four`\n\nConflicts with **Other › Test**.\n\n\
             Consoles disagree.\n\nHere it fails:\n\n```text\nfailed #4\n```",
        ] {
            assert!(page.contains(line), "{line}\nnot in\n{page}");
        }
    }

    #[test]
    fn only_a_clean_sweep_reads_a_hundred_percent() {
        let share = |passed, total| {
            Score {
                passed,
                total,
                conflicting: 0,
            }
            .share()
        };
        assert_eq!(share(541, 542), "99.8%");
        assert_eq!(share(542, 542), "100.0%");
        assert_eq!(share(0, 0), "–");
    }
}
