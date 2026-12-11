//! Reads the debug file ld65 writes for the book's final chapter and checks
//! addresses resolve to the right lines of Tony Cruise's source.
//!
//! Needs the ROMs: `scripts/build-book-roms.sh` (requires cc65).

use std::fs;
use std::path::PathBuf;

use nes_trace::{DebugInfo, Place, SourceLine};

fn chapter_16(file: &str) -> String {
    let path: PathBuf = [
        env!("CARGO_MANIFEST_DIR"),
        "../../tests/roms/book/CH16",
        file,
    ]
    .iter()
    .collect();
    fs::read_to_string(&path).unwrap_or_else(|err| panic!("{}: {err}", path.display()))
}

/// The chapter's debug information and the source files it names, each
/// split into lines.
struct Chapter {
    info: DebugInfo,
    sources: Vec<Vec<String>>,
}

impl Chapter {
    fn load() -> Self {
        let info = DebugInfo::parse(&chapter_16("megablast.dbg")).unwrap();
        let sources = info
            .files()
            .iter()
            .map(|file| {
                if !file.has_lines {
                    return Vec::new();
                }
                let path = [env!("CARGO_MANIFEST_DIR"), "../../tests/roms/book/CH16"]
                    .iter()
                    .collect::<PathBuf>()
                    .join(&file.name);
                let text = fs::read_to_string(path).unwrap();
                assert_eq!(
                    text.len(),
                    usize::try_from(file.size).unwrap(),
                    "{} is stale",
                    file.name
                );
                text.lines().map(|line| line.trim().to_owned()).collect()
            })
            .collect();
        Self { info, sources }
    }

    fn text(&self, line: SourceLine) -> &str {
        &self.sources[line.file][usize::try_from(line.line - 1).unwrap()]
    }
}

/// The address of a top-level label, read from the label file ld65 wrote
/// alongside the debug file (`al 008EAB .nmi`).
fn label_address(name: &str) -> u16 {
    chapter_16("megablast.labels.txt")
        .lines()
        .find_map(|line| {
            let mut fields = line.split_whitespace();
            let (_, addr, label) = (fields.next()?, fields.next()?, fields.next()?);
            (label == format!(".{name}")).then(|| u16::from_str_radix(addr, 16).ok())?
        })
        .unwrap_or_else(|| panic!("no label {name}"))
}

/// Where the byte at `addr` is in program ROM: Mega Blast is 32 KiB of NROM,
/// so `$8000` is the start.
fn rom(addr: u16) -> Place {
    Place::Rom(u32::from(addr - 0x8000))
}

#[test]
#[ignore = "needs the book's ROMs: run scripts/build-book-roms.sh"]
fn chapter_16_addresses_resolve_to_its_source() {
    let chapter = Chapter::load();
    let info = &chapter.info;
    let nmi = label_address("nmi");

    let label = info.label(rom(nmi)).unwrap();
    assert_eq!((label.name, label.offset), ("nmi", 0));
    let first = info.locate(rom(nmi)).unwrap();
    assert_eq!(info.files()[first.file].name, "megablast.s");
    assert_eq!(chapter.text(first), "pha");

    // The NMI handler starts sprite DMA with `sta SPRITE_DMA`.
    let dma_line = (nmi..nmi + 0x40)
        .filter_map(|addr| info.locate(rom(addr)))
        .find(|&line| chapter.text(line) == "sta SPRITE_DMA")
        .expect("the NMI handler's sprite DMA");
    let places = info.places_of(dma_line);
    assert_eq!(places.len(), 3, "an absolute STA is 3 bytes");
    let label = info.label(places[0]).unwrap();
    assert_eq!(label.name, "nmi");
    assert!(label.offset > 0);
}

#[test]
#[ignore = "needs the book's ROMs: run scripts/build-book-roms.sh"]
fn chapter_16_macro_uses_resolve_to_the_call_site() {
    let chapter = Chapter::load();
    let info = &chapter.info;
    let uses: Vec<_> = (0x8000..=0xFFFF)
        .filter_map(|addr| info.locate(rom(addr)))
        .filter(|&line| chapter.text(line).starts_with("vram_set_address"))
        .collect();
    assert!(!uses.is_empty(), "megablast.s uses vram_set_address");
    assert!(
        uses.iter()
            .all(|line| info.files()[line.file].name == "megablast.s")
    );
}
