//! `nes conformance`: the scoreboard's test data, and running it.

use std::fs;
use std::io::{ErrorKind, Write};
use std::path::Path;
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use anyhow::{Context, Result, anyhow};
use nes_conformance::catalogue::{SUITES, Suite, data_files};
use nes_conformance::markdown;
use nes_conformance::scoreboard::{self, Date, Scoreboard, SuiteResult};

const SECONDS_PER_DAY: u64 = 24 * 60 * 60;

/// Lists every file to fetch as `SHA-256 URL PATH`, one to a line.
pub(crate) fn files(out: &mut impl Write) -> Result<()> {
    for file in data_files() {
        writeln!(out, "{} {} {}", file.sha256, file.url, file.path)?;
    }
    Ok(())
}

/// Runs the suites named by `ids` (every suite if none), prints each one's
/// score and what changed since the scoreboard at `path`, and with `write`
/// records the results there and writes the scoreboard's page to `page`.
pub(crate) fn run(
    data: &Path,
    path: &Path,
    page: &Path,
    ids: &[String],
    write: bool,
    out: &mut impl Write,
) -> Result<()> {
    let suites = selected(ids)?;
    let started = Instant::now();
    let results = scoreboard::run(data, &suites)?;
    for suite in &results {
        let (passed, total) = (suite.passed(), suite.total());
        write!(out, "{passed:>4} / {total:<4} {}", suite.title)?;
        match suite.conflicting() {
            0 => writeln!(out)?,
            conflicting => writeln!(out, " (and {conflicting} conflicting, not counted)")?,
        }
    }
    let passed: usize = results.iter().map(SuiteResult::passed).sum();
    let total: usize = results.iter().map(SuiteResult::total).sum();
    let conflicting: usize = results.iter().map(SuiteResult::conflicting).sum();
    writeln!(
        out,
        "{passed:>4} / {total:<4} in all ({conflicting} conflicting, not counted), in {:.1} s",
        started.elapsed().as_secs_f64()
    )?;

    let earlier = read(path)?;
    if let Some(earlier) = &earlier {
        let before: Vec<SuiteResult> = earlier
            .suites
            .iter()
            .filter(|suite| results.iter().any(|result| result.id == suite.id))
            .cloned()
            .collect();
        let changes = scoreboard::changes(&before, &results);
        if changes.is_empty() {
            writeln!(out, "No change from {}.", path.display())?;
        } else {
            writeln!(out, "Changed from {}:", path.display())?;
            for change in changes {
                writeln!(out, "  {change}")?;
            }
        }
    }
    if write {
        let board = Scoreboard::new(results, earlier.as_ref(), today()?);
        let json = serde_json::to_string_pretty(&board)? + "\n";
        fs::write(path, json).with_context(|| format!("writing {}", path.display()))?;
        fs::write(page, markdown::page(&board))
            .with_context(|| format!("writing {}", page.display()))?;
        writeln!(out, "Wrote {} and {}.", path.display(), page.display())?;
    }
    Ok(())
}

/// The suites `ids` names, or all of them.
fn selected(ids: &[String]) -> Result<Vec<&'static Suite>> {
    if ids.is_empty() {
        return Ok(SUITES.iter().collect());
    }
    ids.iter()
        .map(|id| {
            SUITES.iter().find(|suite| suite.id == id).ok_or_else(|| {
                let known: Vec<_> = SUITES.iter().map(|suite| suite.id).collect();
                anyhow!("unknown suite `{id}`; the suites are {}", known.join(", "))
            })
        })
        .collect()
}

/// The scoreboard at `path`, if there is one yet.
fn read(path: &Path) -> Result<Option<Scoreboard>> {
    match fs::read_to_string(path) {
        Ok(json) => serde_json::from_str(&json)
            .map(Some)
            .with_context(|| format!("reading {}", path.display())),
        Err(err) if err.kind() == ErrorKind::NotFound => Ok(None),
        Err(err) => Err(err).with_context(|| format!("reading {}", path.display())),
    }
}

/// Today, in UTC.
fn today() -> Result<Date> {
    let seconds = SystemTime::now().duration_since(UNIX_EPOCH)?.as_secs();
    Ok(Date::from_unix_days(i64::try_from(
        seconds / SECONDS_PER_DAY,
    )?))
}
