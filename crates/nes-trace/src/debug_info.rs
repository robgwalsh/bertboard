//! Source-level debug information from the cc65 linker.
//!
//! `ld65 --dbgfile` writes a text file describing the program it linked:
//! source files, segments, the byte spans each segment holds, which source
//! line produced each span, and every symbol. [`DebugInfo::parse`] reads it,
//! and then answers the two questions a trace viewer asks of every byte the
//! CPU touches: which source line made it ([`DebugInfo::locate`]), and what is
//! it called ([`DebugInfo::label`]).
//!
//! Bytes are identified by [`Place`]. Program ROM is located by where a
//! segment sits in the output file (its `ooffs`, less the 16-byte iNES header
//! ld65 writes first), not by its CPU address, because bank-switched programs
//! run different banks at the same addresses. RAM is located by CPU address.
//!
//! The format is version 2.x, documented in the cc65 project's
//! `doc/dbgfmt.sgml` and `src/dbginfo/dbginfo.c`. Each line is a record kind,
//! a tab, then comma-separated `key=value` fields; values are numbers (decimal
//! or `0x` hex), quoted strings, or `+`-joined lists of ids.

use std::collections::{BTreeMap, HashMap};
use std::fmt;
use std::ops::Range;

use thiserror::Error;

use crate::Place;

/// Why a file could not be read as ld65 debug information.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum DebugInfoError {
    /// The file does not start with a `version` record.
    #[error("not ld65 debug information: it does not start with a version line")]
    NotDebugInfo,
    /// The file is in a format version this parser does not read.
    #[error("ld65 debug information version {major}.{minor} is not supported (only 2.x is)")]
    Version {
        /// Major version found.
        major: u32,
        /// Minor version found.
        minor: u32,
    },
    /// A record is malformed or refers to something that does not exist.
    #[error("line {line}: {reason}")]
    Malformed {
        /// Line number in the debug file, counted from 1.
        line: usize,
        /// What is wrong with it.
        reason: String,
    },
}

/// A source file the program was assembled from.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SourceFile {
    /// The name the assembler was given, usually relative to where it ran.
    pub name: String,
    /// Its size in bytes when it was assembled, to spot a stale copy.
    pub size: u32,
    /// Whether any line of the program comes from this file. Binary files
    /// pulled in with `.incbin`, such as CHR data, are listed without lines.
    pub has_lines: bool,
}

/// A line of source: an index into [`DebugInfo::files`] and a line number
/// counted from 1.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct SourceLine {
    /// Index of the file in [`DebugInfo::files`].
    pub file: usize,
    /// Line number, counted from 1.
    pub line: u32,
}

/// A symbolic name for an address: a label, plus how far past it the address
/// is, as in `nmi+17`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Label<'a> {
    /// The label's name. Cheap local labels (`@loop`) are prefixed with the
    /// label they belong to, as in `wait_frame@loop`.
    pub name: &'a str,
    /// Bytes past the label.
    pub offset: u16,
}

impl fmt::Display for Label<'_> {
    /// Writes the name, and the offset if there is one: `nmi`, `nmi+17`.
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self.offset {
            0 => f.write_str(self.name),
            offset => write!(f, "{}+{offset}", self.name),
        }
    }
}

/// ld65 debug information, indexed by [`Place`].
#[derive(Debug, Clone)]
pub struct DebugInfo {
    files: Vec<SourceFile>,
    /// Source lines as runs of consecutive bytes, keyed by their first place.
    lines: BTreeMap<Place, Run>,
    /// Labels sorted by place, preferred names first at equal places.
    labels: Vec<(Place, String)>,
    /// The places segments occupy. A label names the bytes after it only
    /// within its own segment.
    segments: Vec<Range<Place>>,
}

/// `len` consecutive bytes made by one source line.
#[derive(Debug, Clone, Copy)]
struct Run {
    len: u32,
    line: SourceLine,
}

/// Which of several source lines covering one address to show: lines the
/// programmer wrote beat the lines of a macro's body, and outer macro
/// expansions beat nested ones.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
struct Priority {
    macro_body: bool,
    depth: u32,
}

/// Line type 2 marks a line inside a macro's body.
const LINE_TYPE_MACRO: u32 = 2;
/// Bytes before program ROM in an iNES file: the header. ld65 configurations
/// for the NES write the header as the first segment and no trainer.
const INES_HEADER_LEN: u32 = 16;

impl DebugInfo {
    /// Parses the text of an ld65 `--dbgfile`.
    ///
    /// # Errors
    ///
    /// Returns a [`DebugInfoError`] if the text is not version 2 debug
    /// information, or a record in it is malformed.
    pub fn parse(text: &str) -> Result<Self, DebugInfoError> {
        let mut records = text
            .lines()
            .enumerate()
            .filter(|(_, line)| !line.trim().is_empty())
            .map(|(index, line)| (index + 1, line));
        let (number, first) = records.next().ok_or(DebugInfoError::NotDebugInfo)?;
        let version = Record::parse(number, first)
            .ok()
            .filter(|record| record.kind == "version")
            .ok_or(DebugInfoError::NotDebugInfo)?;
        let major = version.number("major")?;
        let minor = version.number("minor")?;
        if major != 2 {
            return Err(DebugInfoError::Version { major, minor });
        }

        let mut tables = Tables::default();
        for (number, line) in records {
            tables.add(&Record::parse(number, line)?)?;
        }
        tables.build()
    }

    /// The source files, in the order [`SourceLine::file`] indexes them.
    #[must_use]
    pub fn files(&self) -> &[SourceFile] {
        &self.files
    }

    /// The source line that produced the byte at `place`.
    ///
    /// When a macro produced it, this is the line that used the macro, not
    /// the line inside the macro's body.
    #[must_use]
    pub fn locate(&self, place: Place) -> Option<SourceLine> {
        let (&start, run) = self.lines.range(..=place).next_back()?;
        (distance(start, place)? < run.len).then_some(run.line)
    }

    /// Every place whose byte `line` produced, in order.
    #[must_use]
    pub fn places_of(&self, line: SourceLine) -> Vec<Place> {
        self.lines
            .iter()
            .filter(|(_, run)| run.line == line)
            .flat_map(|(&start, run)| (0..run.len).filter_map(move |i| advance(start, i)))
            .collect()
    }

    /// The label at `place`, or the nearest one before it in the same
    /// segment.
    #[must_use]
    pub fn label(&self, place: Place) -> Option<Label<'_>> {
        let segment = self
            .segments
            .iter()
            .find(|segment| segment.contains(&place))?;
        let end = self.labels.partition_point(|&(at, _)| at <= place);
        let last = self.labels.get(end.checked_sub(1)?)?.0;
        if !segment.contains(&last) {
            return None;
        }
        let first = self.labels.partition_point(|&(at, _)| at < last);
        let (at, name) = &self.labels[first];
        Some(Label {
            name,
            offset: u16::try_from(distance(*at, place)?).ok()?,
        })
    }
}

/// The place `count` bytes after `place`, in the same space.
fn advance(place: Place, count: u32) -> Option<Place> {
    match place {
        Place::Rom(offset) => offset.checked_add(count).map(Place::Rom),
        Place::Cpu(addr) => {
            let count = u16::try_from(count).ok()?;
            addr.checked_add(count).map(Place::Cpu)
        }
    }
}

/// How many bytes `to` is after `from`, if both are in the same space and
/// `to` is not before `from`.
fn distance(from: Place, to: Place) -> Option<u32> {
    match (from, to) {
        (Place::Rom(from), Place::Rom(to)) => to.checked_sub(from),
        (Place::Cpu(from), Place::Cpu(to)) => to.checked_sub(from).map(u32::from),
        _ => None,
    }
}

/// One record of the file: its kind and its `key=value` fields.
struct Record<'a> {
    line: usize,
    kind: &'a str,
    fields: Vec<(&'a str, &'a str)>,
}

impl<'a> Record<'a> {
    fn parse(line: usize, text: &'a str) -> Result<Self, DebugInfoError> {
        let (kind, rest) = text
            .split_once('\t')
            .ok_or_else(|| malformed(line, "no tab after the record kind"))?;
        let mut fields = Vec::new();
        let mut rest = rest.trim_end();
        while !rest.is_empty() {
            let (key, after_key) = rest
                .split_once('=')
                .ok_or_else(|| malformed(line, format!("field without a value: {rest}")))?;
            let (value, after_value) = if let Some(quoted) = after_key.strip_prefix('"') {
                let close = quoted
                    .find('"')
                    .ok_or_else(|| malformed(line, "unterminated string"))?;
                (&quoted[..close], &quoted[close + 1..])
            } else {
                after_key.split_at(after_key.find(',').unwrap_or(after_key.len()))
            };
            fields.push((key, value));
            rest = after_value.strip_prefix(',').unwrap_or(after_value);
        }
        Ok(Self { line, kind, fields })
    }

    fn get(&self, key: &str) -> Option<&'a str> {
        self.fields
            .iter()
            .find_map(|&(k, value)| (k == key).then_some(value))
    }

    fn string(&self, key: &str) -> Result<&'a str, DebugInfoError> {
        self.get(key)
            .ok_or_else(|| malformed(self.line, format!("{} record has no {key}", self.kind)))
    }

    fn number(&self, key: &str) -> Result<u32, DebugInfoError> {
        parse_number(self.string(key)?)
            .ok_or_else(|| malformed(self.line, format!("{key} is not a number")))
    }

    fn optional_number(&self, key: &str) -> Result<Option<u32>, DebugInfoError> {
        self.get(key).map(|_| self.number(key)).transpose()
    }

    fn list(&self, key: &str) -> Result<Vec<u32>, DebugInfoError> {
        let Some(list) = self.get(key) else {
            return Ok(Vec::new());
        };
        list.split('+')
            .map(parse_number)
            .collect::<Option<_>>()
            .ok_or_else(|| malformed(self.line, format!("{key} is not a list of ids")))
    }
}

fn parse_number(text: &str) -> Option<u32> {
    match text.strip_prefix("0x") {
        Some(hex) => u32::from_str_radix(hex, 16).ok(),
        None => text.parse().ok(),
    }
}

fn malformed(line: usize, reason: impl Into<String>) -> DebugInfoError {
    DebugInfoError::Malformed {
        line,
        reason: reason.into(),
    }
}

/// The records that matter, by id, as read before cross-references are
/// resolved.
#[derive(Default)]
struct Tables {
    files: HashMap<u32, (SourceFile, usize)>,
    segments: HashMap<u32, Segment>,
    spans: HashMap<u32, Span>,
    lines: Vec<LineRecord>,
    symbols: HashMap<u32, Symbol>,
}

struct Segment {
    /// The CPU addresses the segment runs at.
    range: Range<u32>,
    read_only: bool,
    /// Where the segment starts in the output file, if it is written to one.
    file_offset: Option<u32>,
}

impl Segment {
    /// Where byte `offset` of the segment is while the program runs: in
    /// program ROM for read-only segments that run at `$8000`–`$FFFF`, by CPU
    /// address for writable ones in work RAM or PRG RAM. That leaves out the
    /// iNES header and CHR data, which ld65 places at address 0.
    fn place(&self, offset: u32) -> Option<Place> {
        let Range { start, end } = self.range;
        if self.read_only {
            if start < 0x8000 || end > 0x1_0000 {
                return None;
            }
            let rom_start = self.file_offset?.checked_sub(INES_HEADER_LEN)?;
            Some(Place::Rom(rom_start + offset))
        } else if end <= 0x0800 || (start >= 0x6000 && end <= 0x8000) {
            Some(Place::Cpu(u16::try_from(start + offset).ok()?))
        } else {
            None
        }
    }

    /// The places the segment occupies while the program runs.
    fn places(&self) -> Option<Range<Place>> {
        let len = self.range.len();
        Some(self.place(0)?..self.place(u32::try_from(len).ok()?)?)
    }
}

struct Span {
    segment: u32,
    range: Range<u32>,
}

struct LineRecord {
    record_line: usize,
    file: u32,
    line: u32,
    spans: Vec<u32>,
    priority: Priority,
}

struct Symbol {
    name: String,
    value: Option<u32>,
    segment: Option<u32>,
    parent: Option<u32>,
}

impl Tables {
    fn add(&mut self, record: &Record<'_>) -> Result<(), DebugInfoError> {
        match record.kind {
            "file" => {
                let file = SourceFile {
                    name: record.string("name")?.to_owned(),
                    size: record.number("size")?,
                    has_lines: false,
                };
                let index = self.files.len();
                self.files.insert(record.number("id")?, (file, index));
            }
            "seg" => {
                let start = record.number("start")?;
                let segment = Segment {
                    range: start..start + record.number("size")?,
                    read_only: record.get("type") == Some("ro"),
                    file_offset: record.optional_number("ooffs")?,
                };
                self.segments.insert(record.number("id")?, segment);
            }
            "span" => {
                let start = record.number("start")?;
                let span = Span {
                    segment: record.number("seg")?,
                    range: start..start + record.number("size")?,
                };
                self.spans.insert(record.number("id")?, span);
            }
            "line" => self.lines.push(LineRecord {
                record_line: record.line,
                file: record.number("file")?,
                line: record.number("line")?,
                spans: record.list("span")?,
                priority: Priority {
                    macro_body: record.optional_number("type")? == Some(LINE_TYPE_MACRO),
                    depth: record.optional_number("count")?.unwrap_or(0),
                },
            }),
            "sym" if matches!(record.get("type"), Some("lab" | "equ")) => {
                let symbol = Symbol {
                    name: record.string("name")?.to_owned(),
                    value: record.optional_number("val")?,
                    segment: record.optional_number("seg")?,
                    parent: record.optional_number("parent")?,
                };
                self.symbols.insert(record.number("id")?, symbol);
            }
            _ => {}
        }
        Ok(())
    }

    fn build(mut self) -> Result<DebugInfo, DebugInfoError> {
        let mut bytes: HashMap<Place, (SourceLine, Priority)> = HashMap::new();
        for record in &self.lines {
            let (file, index) = self
                .files
                .get_mut(&record.file)
                .ok_or_else(|| malformed(record.record_line, format!("no file {}", record.file)))?;
            file.has_lines = true;
            let source = SourceLine {
                file: *index,
                line: record.line,
            };
            for id in &record.spans {
                let span = self
                    .spans
                    .get(id)
                    .ok_or_else(|| malformed(record.record_line, format!("no span {id}")))?;
                let Some(segment) = self.segments.get(&span.segment) else {
                    continue;
                };
                for offset in span.range.clone() {
                    let Some(place) = segment.place(offset) else {
                        break;
                    };
                    let held = bytes.get(&place).map(|&(_, priority)| priority);
                    if held.is_none_or(|held| record.priority < held) {
                        bytes.insert(place, (source, record.priority));
                    }
                }
            }
        }

        let labels = self.labels();
        let segments = self.segments.values().filter_map(Segment::places).collect();
        let mut files: Vec<_> = self.files.into_values().collect();
        files.sort_by_key(|&(_, index)| index);
        Ok(DebugInfo {
            files: files.into_iter().map(|(file, _)| file).collect(),
            lines: runs(bytes),
            labels,
            segments,
        })
    }

    /// Labels for places the program runs from: symbols defined in a segment
    /// that has places. Constants (`equ` symbols outside any segment) are
    /// left out; they include register addresses but also plain numbers.
    fn labels(&self) -> Vec<(Place, String)> {
        let mut labels: Vec<_> = self
            .symbols
            .iter()
            .filter_map(|(&id, symbol)| {
                let segment = self.segments.get(&symbol.segment?)?;
                let place = segment.place(symbol.value?.checked_sub(segment.range.start)?)?;
                Some((place, id, self.full_name(symbol)))
            })
            .collect();
        // At one place, prefer a label that is not a cheap local, then the
        // one defined first.
        labels.sort_by_key(|(place, id, name)| (*place, name.contains('@'), *id));
        labels
            .into_iter()
            .map(|(place, _, name)| (place, name))
            .collect()
    }

    fn full_name(&self, symbol: &Symbol) -> String {
        match symbol.parent.and_then(|id| self.symbols.get(&id)) {
            Some(parent) => format!("{}{}", parent.name, symbol.name),
            None => symbol.name.clone(),
        }
    }
}

/// Joins the source line of each byte into runs of consecutive bytes from
/// one line.
fn runs(bytes: HashMap<Place, (SourceLine, Priority)>) -> BTreeMap<Place, Run> {
    let mut sorted: Vec<_> = bytes
        .into_iter()
        .map(|(place, (line, _))| (place, line))
        .collect();
    sorted.sort_unstable_by_key(|&(place, _)| place);
    let mut runs: BTreeMap<Place, Run> = BTreeMap::new();
    let mut current: Option<(Place, Run)> = None;
    for (place, line) in sorted {
        match &mut current {
            Some((start, run)) if run.line == line && distance(*start, place) == Some(run.len) => {
                run.len += 1;
            }
            _ => {
                runs.extend(current.take());
                current = Some((place, Run { len: 1, line }));
            }
        }
    }
    runs.extend(current);
    runs
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A small program: a header, `reset` at `$8000` with a cheap local
    /// `@loop`, a macro expanded at `$8003`, and one zero-page variable.
    const PROGRAM: &str = "\
version\tmajor=2,minor=0
info\tcsym=0,file=2,lib=0,line=5,mod=1,scope=1,seg=3,span=5,sym=5,type=1
file\tid=0,name=\"main.s\",size=400,mtime=0x6B122129,mod=0
file\tid=1,name=\"macros.s\",size=120,mtime=0x6B122129,mod=0
file\tid=2,name=\"tiles.chr\",size=8192,mtime=0x6B122129,mod=0
seg\tid=0,name=\"CODE\",start=0x008000,size=0x0010,addrsize=absolute,type=ro,oname=\"game.nes\",ooffs=16
seg\tid=1,name=\"ZEROPAGE\",start=0x000000,size=0x0002,addrsize=zeropage,type=rw
seg\tid=2,name=\"HEADER\",start=0x000000,size=0x0010,addrsize=absolute,type=ro,oname=\"game.nes\",ooffs=0
span\tid=0,seg=0,start=0,size=3,type=0
span\tid=1,seg=0,start=3,size=2
span\tid=2,seg=1,start=0,size=1
span\tid=3,seg=2,start=0,size=16
span\tid=4,seg=0,start=5,size=1
line\tid=0,file=0,line=10,span=0
line\tid=1,file=0,line=12,span=1+4
line\tid=2,file=1,line=4,type=2,count=1,span=1
line\tid=3,file=0,line=3,span=2
line\tid=4,file=0,line=1,span=3
sym\tid=0,name=\"reset\",addrsize=absolute,scope=0,def=0,val=0x8000,seg=0,type=lab
sym\tid=1,name=\"@loop\",addrsize=absolute,parent=0,def=1,val=0x8003,seg=0,type=lab
sym\tid=2,name=\"counter\",addrsize=zeropage,scope=0,def=3,val=0x00,seg=1,type=lab
sym\tid=3,name=\"PPU_STATUS\",addrsize=absolute,scope=0,def=4,val=0x2002,type=equ
sym\tid=4,name=\"start\",addrsize=absolute,scope=0,def=0,val=0x8000,seg=0,type=lab
";

    fn program() -> DebugInfo {
        DebugInfo::parse(PROGRAM).unwrap()
    }

    fn line(file: usize, line: u32) -> SourceLine {
        SourceLine { file, line }
    }

    /// The byte of `CODE` that runs at `addr`: CODE is the first thing in
    /// program ROM.
    fn code(addr: u16) -> Place {
        Place::Rom(u32::from(addr - 0x8000))
    }

    #[test]
    fn lists_files_in_id_order() {
        let files: Vec<_> = program()
            .files()
            .iter()
            .map(|f| (f.name.clone(), f.has_lines))
            .collect();
        assert_eq!(
            files,
            [
                ("main.s".to_owned(), true),
                ("macros.s".to_owned(), true),
                ("tiles.chr".to_owned(), false)
            ]
        );
        assert_eq!(program().files()[0].size, 400);
    }

    #[test]
    fn locates_code_and_variables() {
        let info = program();
        assert_eq!(info.locate(code(0x8000)), Some(line(0, 10)));
        assert_eq!(info.locate(code(0x8002)), Some(line(0, 10)));
        assert_eq!(info.locate(Place::Cpu(0x0000)), Some(line(0, 3)));
        assert_eq!(info.locate(code(0x8006)), None);
        assert_eq!(
            info.locate(Place::Cpu(0x8000)),
            None,
            "program ROM is located by ROM offset, not CPU address"
        );
    }

    #[test]
    fn macro_use_wins_over_the_macro_body() {
        assert_eq!(program().locate(code(0x8003)), Some(line(0, 12)));
    }

    #[test]
    fn ignores_segments_outside_cpu_memory() {
        // The header's line covers file offsets 0-15, which are not CPU
        // addresses: $0001 is not the header.
        assert_eq!(program().locate(Place::Cpu(0x0001)), None);
    }

    #[test]
    fn finds_every_place_of_a_line() {
        assert_eq!(
            program().places_of(line(0, 12)),
            [code(0x8003), code(0x8004), code(0x8005)]
        );
    }

    #[test]
    fn labels_places_with_offsets() {
        let info = program();
        let label = |place| info.label(place).map(|l| (l.name.to_owned(), l.offset));
        assert_eq!(label(code(0x8000)), Some(("reset".to_owned(), 0)));
        assert_eq!(label(code(0x8002)), Some(("reset".to_owned(), 2)));
        assert_eq!(label(code(0x8004)), Some(("reset@loop".to_owned(), 1)));
        assert_eq!(label(Place::Cpu(0x0001)), Some(("counter".to_owned(), 1)));
    }

    #[test]
    fn labels_display_with_their_offset() {
        let info = program();
        assert_eq!(info.label(code(0x8000)).unwrap().to_string(), "reset");
        assert_eq!(
            info.label(code(0x8004)).unwrap().to_string(),
            "reset@loop+1"
        );
    }

    #[test]
    fn leaves_registers_and_unmapped_places_unlabelled() {
        let info = program();
        assert_eq!(
            info.label(Place::Cpu(0x2002)),
            None,
            "constants are not labels"
        );
        assert_eq!(info.label(code(0x8010)), None, "past the end of CODE");
        assert_eq!(info.label(Place::Cpu(0x0300)), None);
    }

    #[test]
    fn tells_banks_at_the_same_address_apart() {
        // Two 16 KiB banks that both run at $8000.
        let info = DebugInfo::parse(
            "version\tmajor=2,minor=0
file\tid=0,name=\"banks.s\",size=100,mtime=0x6B122129,mod=0
seg\tid=0,name=\"BANK0\",start=0x008000,size=0x4000,type=ro,oname=\"a.nes\",ooffs=16
seg\tid=1,name=\"BANK1\",start=0x008000,size=0x4000,type=ro,oname=\"a.nes\",ooffs=16400
span\tid=0,seg=0,start=0,size=1
span\tid=1,seg=1,start=0,size=1
line\tid=0,file=0,line=1,span=0
line\tid=1,file=0,line=2,span=1
sym\tid=0,name=\"zero\",val=0x8000,seg=0,type=lab
sym\tid=1,name=\"one\",val=0x8000,seg=1,type=lab
",
        )
        .unwrap();
        assert_eq!(info.locate(Place::Rom(0)), Some(line(0, 1)));
        assert_eq!(info.locate(Place::Rom(0x4000)), Some(line(0, 2)));
        assert_eq!(info.label(Place::Rom(0x4001)).unwrap().to_string(), "one+1");
        assert_eq!(info.places_of(line(0, 2)), [Place::Rom(0x4000)]);
    }

    #[test]
    fn rejects_other_formats_and_versions() {
        assert_eq!(
            DebugInfo::parse("al 008000 .reset\n").unwrap_err(),
            DebugInfoError::NotDebugInfo,
            "a VICE label file"
        );
        assert_eq!(
            DebugInfo::parse("file\tid=0\n").unwrap_err(),
            DebugInfoError::NotDebugInfo
        );
        assert_eq!(
            DebugInfo::parse("version\tmajor=1,minor=2\n").unwrap_err(),
            DebugInfoError::Version { major: 1, minor: 2 }
        );
    }

    #[test]
    fn reports_malformed_records() {
        assert_eq!(
            DebugInfo::parse(
                "version	major=2,minor=0
seg	id=0,start=zz
"
            )
            .unwrap_err(),
            DebugInfoError::Malformed {
                line: 2,
                reason: "start is not a number".to_owned()
            }
        );
    }

    #[test]
    fn reports_dangling_references() {
        let text = "version\tmajor=2,minor=0\nfile\tid=0,name=\"a.s\",size=1\nline\tid=0,file=0,line=1,span=7\n";
        assert_eq!(
            DebugInfo::parse(text).unwrap_err(),
            DebugInfoError::Malformed {
                line: 3,
                reason: "no span 7".to_owned()
            }
        );
    }
}
