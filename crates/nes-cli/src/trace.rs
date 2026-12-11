//! `nes trace`: every bus cycle of a run, optionally tied to the source code
//! that caused it.

use std::fs;
use std::io::Write;
use std::num::NonZeroUsize;
use std::path::Path;

use anyhow::{Context, Result};
use nes_core::{Board, Cartridge, Cpu, Instruction};
use nes_trace::{AccessKind, BusEvent, DebugInfo, SourceLine, TracingBus, place_name};

/// Cycles of the longest step the CPU can take: a sprite DMA (up to 514
/// cycles) followed by the 7-cycle `BRK` or interrupt entry it delayed.
const LONGEST_STEP: u64 = 514 + 7;

/// Runs `cartridge` for `cycles` cycles and prints one line per cycle.
pub(crate) fn run(
    cartridge: Cartridge,
    cycles: u64,
    pc: Option<u16>,
    source: Option<&Source>,
    out: &mut impl Write,
) -> Result<()> {
    let board = Board::new(cartridge)?;

    // The last step can run past the requested count; keep its cycles too so
    // the ring never drops the start of the trace.
    let capacity = NonZeroUsize::try_from(usize::try_from(cycles + LONGEST_STEP)?)?;
    let mut bus = TracingBus::new(board, capacity);
    let mut cpu = Cpu::new();
    match pc {
        Some(pc) => cpu.regs.pc = pc,
        None => cpu.reset(&mut bus),
    }

    let mut result = Ok(());
    while cpu.cycles() < cycles && result.is_ok() {
        result = cpu.step(&mut bus);
    }

    for event in bus.events().iter().take(usize::try_from(cycles)?) {
        writeln!(out, "{}", describe(&event, source))?;
    }
    Ok(result?)
}

/// A program's source: ld65's debug information and the source files it
/// names, as lines.
pub(crate) struct Source {
    info: DebugInfo,
    /// Lines of each file in `info.files()`, when the file could be read.
    files: Vec<Option<Vec<String>>>,
}

impl Source {
    /// Reads the debug file at `path`, and the source files it names from
    /// the same directory. Missing source files only lose their text.
    pub(crate) fn load(path: &Path) -> Result<Self> {
        let text =
            fs::read_to_string(path).with_context(|| format!("reading {}", path.display()))?;
        let info =
            DebugInfo::parse(&text).with_context(|| format!("parsing {}", path.display()))?;
        let dir = path.parent().unwrap_or(Path::new("."));
        let files = info
            .files()
            .iter()
            .map(|file| {
                let text = fs::read_to_string(dir.join(&file.name)).ok()?;
                Some(text.lines().map(|line| line.trim().to_owned()).collect())
            })
            .collect();
        Ok(Self { info, files })
    }

    /// `file:line`, and the line's text if the file was read.
    fn line(&self, line: SourceLine) -> String {
        let name = &self.info.files()[line.file].name;
        let text = self.files[line.file]
            .as_ref()
            .and_then(|lines| lines.get(usize::try_from(line.line).ok()?.checked_sub(1)?));
        match text {
            Some(text) => format!("{name}:{}  {text}", line.line),
            None => format!("{name}:{}", line.line),
        }
    }
}

/// One trace line: the event, a name for its place, and on opcode fetches
/// the instruction and the source line it came from.
fn describe(event: &BusEvent, source: Option<&Source>) -> String {
    let place = event.place();
    let name = place_name(place, source.map(|source| &source.info)).unwrap_or_default();
    let fetch = event.kind == AccessKind::OpcodeFetch;
    let instruction = if fetch {
        Instruction::decode(event.data).to_string()
    } else {
        String::new()
    };
    let location = source
        .filter(|_| fetch)
        .and_then(|source| Some(source.line(source.info.locate(place)?)))
        .unwrap_or_default();
    let line = format!("{event}  {name:<16}  {instruction:<12}  {location}");
    line.trim_end().to_owned()
}

#[cfg(test)]
mod tests {
    use nes_core::Beam;

    use super::*;

    fn source() -> Source {
        let text = "version\tmajor=2,minor=0
file\tid=0,name=\"main.s\",size=40
seg\tid=0,name=\"CODE\",start=0x008000,size=0x0010,type=ro,ooffs=16
span\tid=0,seg=0,start=0,size=3
line\tid=0,file=0,line=2,span=0
sym\tid=0,name=\"reset\",val=0x8000,seg=0,type=lab
";
        Source {
            info: DebugInfo::parse(text).unwrap(),
            files: vec![Some(vec![".proc reset".to_owned(), "sta $2000".to_owned()])],
        }
    }

    fn event(addr: u16, data: u8, kind: AccessKind) -> BusEvent {
        BusEvent {
            cycle: 7,
            beam: Beam {
                scanline: 0,
                dot: 21,
                rendering: false,
            },
            addr,
            data,
            kind,
            // Program ROM is 32 KiB at $8000.
            rom_offset: (addr >= 0x8000).then(|| u32::from(addr - 0x8000)),
        }
    }

    #[test]
    fn describes_fetches_with_their_source_line() {
        let fetch = event(0x8000, 0x8D, AccessKind::OpcodeFetch);
        assert_eq!(
            describe(&fetch, Some(&source())),
            "         7    0:21   fetch      $8000  $8D  reset             STA abs       main.s:2  sta $2000"
        );
    }

    #[test]
    fn names_registers_and_labels_operands() {
        let operand = event(0x8001, 0x00, AccessKind::Read);
        assert!(describe(&operand, Some(&source())).ends_with("$00  reset+1"));
        let write = event(0x2000, 0x80, AccessKind::Write);
        assert!(describe(&write, None).ends_with("$80  PPUCTRL"));
    }

    #[test]
    fn describes_without_debug_information() {
        let fetch = event(0x8000, 0xEA, AccessKind::OpcodeFetch);
        assert!(describe(&fetch, None).ends_with("$EA                    NOP"));
    }
}
