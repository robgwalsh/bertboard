//! Running the catalogue's suites and keeping their results.
//!
//! [`run`] runs suites on every core the machine has and returns each test's
//! verdict, grouped as the suites group them. A [`Scoreboard`] is what
//! `crates/nes-conformance/scoreboard.json` keeps, and what
//! [`markdown`](crate::markdown) writes out as a page: those results, what
//! was left out and why, and the score's history, one entry for each day it
//! changed.

use std::fmt;
use std::fs;
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Mutex, PoisonError};
use std::thread;

use nes_core::Instruction;
use serde::{Deserialize, Serialize};

use crate::catalogue::{
    ACCURACY_COIN_ROM, CONFLICTS, EXCLUDED, HOLY_MAPPEREL, HOLY_MAPPEREL_DIR, Kind, NESTEST_LOG,
    NESTEST_ROM, Suite,
};
use crate::{Area, DataError, Verdict, accuracy_coin, blargg, holy_mapperel, nestest, single_step};

/// Everything the scoreboard keeps, and its page shows.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Scoreboard {
    /// Each suite's results, in the catalogue's order.
    pub suites: Vec<SuiteResult>,
    /// The collection's ROMs that are not scored, and why.
    pub excluded: Vec<Excluded>,
    /// The score each day it changed, oldest first.
    pub history: Vec<Entry>,
}

/// A suite's results.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SuiteResult {
    /// The catalogue's name for it.
    pub id: String,
    /// Its name as its author gave it.
    pub title: String,
    /// Who wrote it.
    pub author: String,
    /// Where it is published.
    pub source: String,
    /// What it checks, in a line.
    pub about: String,
    /// Its tests, as it groups them; most suites have one group, untitled.
    pub groups: Vec<GroupResult>,
}

/// Tests a suite groups together.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GroupResult {
    /// The group's heading, empty for a suite's only group.
    pub title: String,
    /// What its tests exercise.
    pub area: Area,
    /// Its tests in order.
    pub tests: Vec<TestResult>,
}

/// One test's result.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TestResult {
    /// The test's name in its suite.
    pub name: String,
    /// What it concluded.
    #[serde(flatten)]
    pub verdict: Verdict,
    /// The test it conflicts with, and why, if it does: then it is not scored.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub conflict: Option<Conflicting>,
}

impl TestResult {
    /// Whether it counts towards the score: it conflicts with no other test.
    #[must_use]
    pub fn scored(&self) -> bool {
        self.conflict.is_none()
    }
}

/// Why a test is not scored: no emulator can pass it and another test both.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Conflicting {
    /// The other test, as `suite › group › test`.
    pub with: String,
    /// Why both cannot pass, in Markdown.
    pub reason: String,
}

/// ROMs left out of the score.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Excluded {
    /// Why.
    pub reason: String,
    /// Their folders or files in the collection.
    pub roms: Vec<String>,
}

/// The score on a day.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Entry {
    /// The day, as `YYYY-MM-DD`.
    pub date: String,
    /// Tests passed.
    pub passed: usize,
    /// Tests scored.
    pub total: usize,
}

impl Scoreboard {
    /// The scoreboard for `suites`, run on `today`. The history is
    /// `earlier`'s, with today's score added if it changed: an entry already
    /// made today is replaced.
    #[must_use]
    pub fn new(suites: Vec<SuiteResult>, earlier: Option<&Self>, today: Date) -> Self {
        let mut history = earlier
            .map(|board| board.history.clone())
            .unwrap_or_default();
        let entry = Entry {
            date: today.to_string(),
            passed: suites.iter().map(SuiteResult::passed).sum(),
            total: suites.iter().map(SuiteResult::total).sum(),
        };
        match history.last() {
            Some(last) if (last.passed, last.total) == (entry.passed, entry.total) => {}
            Some(last) if last.date == entry.date => {
                history.pop();
                history.push(entry);
            }
            _ => history.push(entry),
        }
        let excluded = EXCLUDED
            .iter()
            .map(|exclusion| Excluded {
                reason: exclusion.reason.to_owned(),
                roms: exclusion.roms.iter().map(|&rom| rom.to_owned()).collect(),
            })
            .collect();
        Self {
            suites,
            excluded,
            history,
        }
    }

    /// Tests passed.
    #[must_use]
    pub fn passed(&self) -> usize {
        self.suites.iter().map(SuiteResult::passed).sum()
    }

    /// Tests scored.
    #[must_use]
    pub fn total(&self) -> usize {
        self.suites.iter().map(SuiteResult::total).sum()
    }
}

impl SuiteResult {
    fn tests(&self) -> impl Iterator<Item = &TestResult> {
        self.groups.iter().flat_map(|group| &group.tests)
    }

    /// Tests scored and passed.
    #[must_use]
    pub fn passed(&self) -> usize {
        self.tests()
            .filter(|test| test.scored() && test.verdict == Verdict::Pass)
            .count()
    }

    /// Tests scored.
    #[must_use]
    pub fn total(&self) -> usize {
        self.tests().filter(|test| test.scored()).count()
    }

    /// Tests run but not scored, as they conflict with others.
    #[must_use]
    pub fn conflicting(&self) -> usize {
        self.tests().filter(|test| !test.scored()).count()
    }
}

/// The tests whose result differs between `before` and `after`, as lines
/// such as `+ instr_test v5 / 03-immediate` (now passes), `- …` (now
/// fails), `new …` and `gone …`.
#[must_use]
pub fn changes(before: &[SuiteResult], after: &[SuiteResult]) -> Vec<String> {
    let verdicts = |suites: &[SuiteResult]| -> Vec<(String, bool)> {
        suites
            .iter()
            .flat_map(|suite| {
                suite.groups.iter().flat_map(move |group| {
                    group.tests.iter().map(move |test| {
                        let place = [suite.title.as_str(), group.title.as_str(), &test.name]
                            .into_iter()
                            .filter(|part| !part.is_empty())
                            .collect::<Vec<_>>()
                            .join(" / ");
                        (place, test.verdict == Verdict::Pass)
                    })
                })
            })
            .collect()
    };
    let (before, after) = (verdicts(before), verdicts(after));
    let find = |list: &[(String, bool)], place: &str| {
        list.iter()
            .find(|(other, _)| other == place)
            .map(|&(_, passed)| passed)
    };
    let mut lines: Vec<String> = after
        .iter()
        .filter_map(|(place, passed)| match (find(&before, place), passed) {
            (None, _) => Some(format!("new {place}")),
            (Some(false), true) => Some(format!("+ {place}")),
            (Some(true), false) => Some(format!("- {place}")),
            _ => None,
        })
        .collect();
    lines.extend(
        before
            .iter()
            .filter(|(place, _)| find(&after, place).is_none())
            .map(|(place, _)| format!("gone {place}")),
    );
    lines
}

/// A calendar day.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Date {
    year: i64,
    month: i64,
    day: i64,
}

impl Date {
    /// The day `days` days after 1970-01-01, by Howard Hinnant's
    /// `civil_from_days`.
    #[must_use]
    pub fn from_unix_days(days: i64) -> Self {
        let z = days + 719_468;
        let era = z.div_euclid(146_097);
        let day_of_era = z.rem_euclid(146_097);
        let year_of_era =
            (day_of_era - day_of_era / 1460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
        let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
        // Months counted from March, so February's leap day comes last.
        let month_from_march = (5 * day_of_year + 2) / 153;
        let day = day_of_year - (153 * month_from_march + 2) / 5 + 1;
        let month = if month_from_march < 10 {
            month_from_march + 3
        } else {
            month_from_march - 9
        };
        let year = year_of_era + era * 400 + i64::from(month <= 2);
        Self { year, month, day }
    }
}

impl fmt::Display for Date {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{:04}-{:02}-{:02}", self.year, self.month, self.day)
    }
}

/// One test's verdict, with the group it belongs in.
struct Tagged {
    group: &'static str,
    area: Area,
    name: String,
    verdict: Verdict,
}

/// A piece of a suite's work, run on whichever thread is free.
type Job<'a> = Box<dyn Fn() -> Result<Vec<Tagged>, DataError> + Send + Sync + 'a>;

/// Runs `suites` with the test data under `data`, on every core.
///
/// # Errors
///
/// When test data is missing or unreadable.
pub fn run(data: &Path, suites: &[&Suite]) -> Result<Vec<SuiteResult>, DataError> {
    let jobs: Vec<(usize, Job<'_>)> = suites
        .iter()
        .enumerate()
        .flat_map(|(index, suite)| jobs(suite, data).into_iter().map(move |job| (index, job)))
        .collect();
    let outcomes = in_parallel(&jobs, |(_, job)| job());
    let mut tagged: Vec<Vec<Tagged>> = suites.iter().map(|_| Vec::new()).collect();
    for ((suite, _), outcome) in jobs.iter().zip(outcomes) {
        tagged[*suite].extend(outcome?);
    }
    Ok(suites
        .iter()
        .zip(tagged)
        .map(|(suite, tests)| result(suite, tests))
        .collect())
}

/// Runs `work` on every item, as many at once as there are cores, and
/// returns the outcomes in the items' order.
fn in_parallel<I: Sync, T: Send>(items: &[I], work: impl Fn(&I) -> T + Sync) -> Vec<T> {
    let next = AtomicUsize::new(0);
    let outcomes = Mutex::new(Vec::with_capacity(items.len()));
    let threads = thread::available_parallelism().map_or(1, usize::from);
    thread::scope(|scope| {
        for _ in 0..threads.min(items.len()) {
            scope.spawn(|| {
                loop {
                    let index = next.fetch_add(1, Ordering::Relaxed);
                    let Some(item) = items.get(index) else { break };
                    let outcome = work(item);
                    outcomes
                        .lock()
                        .unwrap_or_else(PoisonError::into_inner)
                        .push((index, outcome));
                }
            });
        }
    });
    let mut outcomes = outcomes
        .into_inner()
        .unwrap_or_else(PoisonError::into_inner);
    outcomes.sort_by_key(|&(index, _)| index);
    outcomes.into_iter().map(|(_, outcome)| outcome).collect()
}

/// A suite's results from its tests' verdicts, grouped in the order the
/// groups first appear.
fn result(suite: &Suite, tests: Vec<Tagged>) -> SuiteResult {
    let mut groups: Vec<GroupResult> = Vec::new();
    for test in tests {
        let conflict = CONFLICTS
            .iter()
            .find(|conflict| conflict.suite == suite.id && conflict.test == test.name)
            .map(|conflict| Conflicting {
                with: conflict.with.to_owned(),
                reason: conflict.reason.to_owned(),
            });
        let result = TestResult {
            name: test.name,
            verdict: test.verdict,
            conflict,
        };
        match groups
            .iter_mut()
            .find(|group| group.title == test.group && group.area == test.area)
        {
            Some(group) => group.tests.push(result),
            None => groups.push(GroupResult {
                title: test.group.to_owned(),
                area: test.area,
                tests: vec![result],
            }),
        }
    }
    SuiteResult {
        id: suite.id.to_owned(),
        title: suite.title.to_owned(),
        author: suite.author.to_owned(),
        source: suite.source.to_owned(),
        about: suite.about.to_owned(),
        groups,
    }
}

fn read(data: &Path, path: &str) -> Result<Vec<u8>, DataError> {
    let path = data.join(path);
    fs::read(&path).map_err(|source| DataError::Read { path, source })
}

/// The jobs that run `suite`'s tests.
fn jobs<'a>(suite: &'a Suite, data: &'a Path) -> Vec<Job<'a>> {
    let single = move |name: String, verdict| {
        vec![Tagged {
            group: "",
            area: suite.area,
            name,
            verdict,
        }]
    };
    match suite.kind {
        Kind::Roms(protocol, roms) => roms
            .iter()
            .map(|rom| -> Job<'a> {
                Box::new(move || {
                    let bytes = read(data, rom.path)?;
                    let verdict = blargg::run(&bytes, rom.protocol.unwrap_or(protocol));
                    Ok(single(rom.name().to_owned(), verdict))
                })
            })
            .collect(),
        Kind::HolyMapperel => HOLY_MAPPEREL
            .iter()
            .map(|&name| -> Job<'a> {
                Box::new(move || {
                    let bytes = read(data, &format!("{HOLY_MAPPEREL_DIR}/{name}.nes"))?;
                    Ok(single(name.to_owned(), holy_mapperel::run(name, &bytes)))
                })
            })
            .collect(),
        Kind::Nestest => vec![Box::new(move || {
            let rom = read(data, NESTEST_ROM)?;
            let log = read(data, NESTEST_LOG)?;
            let verdict = nestest::run(&rom, &String::from_utf8_lossy(&log));
            Ok(single("golden log".to_owned(), verdict))
        })],
        Kind::AccuracyCoin => vec![Box::new(move || {
            let rom = read(data, ACCURACY_COIN_ROM)?;
            let verdicts = accuracy_coin::run(&rom);
            let tests = accuracy_coin::PAGES
                .iter()
                .flat_map(|page| page.tests.iter().map(move |&(_, name)| (page, name)));
            Ok(tests
                .zip(verdicts)
                .map(|((page, name), verdict)| Tagged {
                    group: page.title,
                    area: page.area,
                    name: name.to_owned(),
                    verdict,
                })
                .collect())
        })],
        Kind::SingleStep => (0..=u8::MAX)
            .filter(|&opcode| !Instruction::decode(opcode).jams())
            .map(|opcode| -> Job<'a> {
                Box::new(move || {
                    let path = data.join(format!("nes6502/{opcode:02x}.json"));
                    let json = fs::read(&path).map_err(|source| DataError::Read {
                        path: path.clone(),
                        source,
                    })?;
                    let cases: Vec<single_step::Case> = serde_json::from_slice(&json)
                        .map_err(|source| DataError::Json { path, source })?;
                    let instruction = Instruction::decode(opcode);
                    let group = if instruction.official {
                        "Official opcodes"
                    } else {
                        "Unofficial opcodes"
                    };
                    Ok(vec![Tagged {
                        group,
                        area: Area::Cpu,
                        name: format!("${opcode:02X} {instruction}"),
                        verdict: single_step::run(&cases),
                    }])
                })
            })
            .collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::catalogue::SUITES;

    #[test]
    fn days_become_dates() {
        assert_eq!(Date::from_unix_days(0).to_string(), "1970-01-01");
        assert_eq!(Date::from_unix_days(11_016).to_string(), "2000-02-29");
        assert_eq!(Date::from_unix_days(20_796).to_string(), "2026-12-09");
        assert_eq!(Date::from_unix_days(-1).to_string(), "1969-12-31");
    }

    fn suite(verdicts: &[Verdict]) -> SuiteResult {
        SuiteResult {
            id: "s".to_owned(),
            title: "Suite".to_owned(),
            author: String::new(),
            source: String::new(),
            about: String::new(),
            groups: vec![GroupResult {
                title: String::new(),
                area: Area::Cpu,
                tests: verdicts
                    .iter()
                    .enumerate()
                    .map(|(index, verdict)| TestResult {
                        name: format!("t{index}"),
                        verdict: verdict.clone(),
                        conflict: None,
                    })
                    .collect(),
            }],
        }
    }

    #[test]
    fn history_gains_an_entry_when_the_score_changes() {
        let day = |days| Date::from_unix_days(days);
        let first = Scoreboard::new(
            vec![suite(&[Verdict::Pass, Verdict::fail("x")])],
            None,
            day(0),
        );
        assert_eq!(first.history.len(), 1);
        assert_eq!((first.passed(), first.total()), (1, 2));

        // The same score another day leaves the history alone.
        let same = Scoreboard::new(first.suites.clone(), Some(&first), day(1));
        assert_eq!(same.history, first.history);

        // A new score the same day replaces that day's entry.
        let better = vec![suite(&[Verdict::Pass, Verdict::Pass])];
        let today = Scoreboard::new(better.clone(), Some(&first), day(0));
        assert_eq!(today.history.len(), 1);
        assert_eq!(today.history[0].passed, 2);

        let later = Scoreboard::new(better, Some(&first), day(3));
        assert_eq!(later.history.len(), 2);
        assert_eq!(later.history[1].date, "1970-01-04");
    }

    #[test]
    fn changes_list_what_turned() {
        let before = [suite(&[Verdict::Pass, Verdict::fail("x")])];
        let after = [suite(&[Verdict::fail("y"), Verdict::Pass, Verdict::Pass])];
        assert_eq!(
            changes(&before, &after),
            ["- Suite / t0", "+ Suite / t1", "new Suite / t2"]
        );
        assert_eq!(
            changes(&after, &before),
            ["+ Suite / t0", "- Suite / t1", "gone Suite / t2"]
        );
    }

    #[test]
    fn verdicts_serialise_flat() {
        let test = TestResult {
            name: "t".to_owned(),
            verdict: Verdict::fail("why"),
            conflict: None,
        };
        assert_eq!(
            serde_json::to_string(&test).ok().as_deref(),
            Some(r#"{"name":"t","result":"fail","detail":"why"}"#)
        );
    }

    #[test]
    fn conflicting_tests_are_not_scored() {
        let mut board = suite(&[Verdict::Pass, Verdict::fail("x"), Verdict::fail("y")]);
        if let Some(test) = board.groups[0].tests.get_mut(1) {
            test.conflict = Some(Conflicting {
                with: "Other › t".to_owned(),
                reason: "They disagree.".to_owned(),
            });
        }
        assert_eq!(
            (board.passed(), board.total(), board.conflicting()),
            (1, 2, 1)
        );
    }

    #[test]
    fn every_conflict_is_a_test_in_the_catalogue() {
        for conflict in CONFLICTS {
            let suite = SUITES
                .iter()
                .find(|suite| suite.id == conflict.suite)
                .unwrap_or_else(|| panic!("no suite `{}`", conflict.suite));
            let Kind::Roms(_, roms) = suite.kind else {
                panic!("{}: teach this test where its tests' names are", suite.id);
            };
            assert!(
                roms.iter().any(|rom| rom.name() == conflict.test),
                "{} has no test `{}`",
                conflict.suite,
                conflict.test
            );
        }
    }
}
