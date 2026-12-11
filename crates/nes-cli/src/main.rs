//! Command-line tools for the nes emulator.

use std::fs::{self, File};
use std::io::{self, BufReader, BufWriter, Write};
use std::num::NonZeroU32;
use std::path::{Path, PathBuf};

use anyhow::{Context, Result, anyhow, bail, ensure};
use clap::{Parser, Subcommand};
use nes_core::ppu::{HEIGHT, WIDTH};
use nes_core::{Buttons, Cartridge, Frame, Instruction, Nes, Port, Resampler, palette};

mod chr;
mod conformance;
mod trace;
mod wav;

#[derive(Debug, Parser)]
#[command(version, about)]
struct Cli {
    #[command(subcommand)]
    command: Command,
}

#[derive(Debug, Subcommand)]
enum Command {
    /// Run a ROM and print every bus cycle.
    ///
    /// Each line shows the cycle, where the PPU's beam was, the access, and a
    /// name for the address. With --dbg, opcode fetches also show the source
    /// line they came from.
    Trace {
        /// An iNES image.
        rom: PathBuf,
        /// How many cycles to run.
        #[arg(long, default_value_t = 100, value_parser = clap::value_parser!(u64).range(1..))]
        cycles: u64,
        /// Start here instead of running the reset sequence (e.g. C000 for nestest).
        #[arg(long, value_parser = parse_address)]
        pc: Option<u16>,
        /// ld65's debug file for the ROM (--dbgfile). Source files it names
        /// are read from the same directory.
        #[arg(long)]
        dbg: Option<PathBuf>,
    },
    /// Run a ROM for some frames and save the last one as a PNG.
    ///
    /// The PNG is indexed: its palette is the NES palette, so each pixel holds
    /// the PPU's colour index unchanged.
    Screenshot {
        /// An iNES image.
        rom: PathBuf,
        /// Where to write the PNG.
        #[arg(long, short)]
        out: PathBuf,
        /// How many frames to run.
        #[arg(long, default_value_t = 60, value_parser = clap::value_parser!(u64).range(1..))]
        frames: u64,
        /// Hold buttons on controller 1 during one frame, as BUTTONS@FRAME,
        /// e.g. `start@90` or `a+right@120`. Frames count from 1. Repeatable.
        #[arg(long, value_parser = parse_press)]
        press: Vec<Press>,
    },
    /// Run a ROM for some frames and save its sound as a WAV file.
    Audio {
        /// An iNES image.
        rom: PathBuf,
        /// Where to write the WAV file.
        #[arg(long, short)]
        out: PathBuf,
        /// How many frames to run.
        #[arg(long, default_value_t = 600, value_parser = clap::value_parser!(u64).range(1..))]
        frames: u64,
        /// Hold buttons on controller 1 during one frame, as BUTTONS@FRAME,
        /// e.g. `start@90` or `a+right@120`. Frames count from 1. Repeatable.
        #[arg(long, value_parser = parse_press)]
        press: Vec<Press>,
        /// Samples per second.
        #[arg(long, default_value = "48000")]
        rate: NonZeroU32,
    },
    /// Compare two screenshots from `nes screenshot` pixel by pixel, by NES
    /// colour index. Exits with an error if any pixel differs.
    Compare {
        /// The first screenshot.
        a: PathBuf,
        /// The second screenshot.
        b: PathBuf,
    },
    /// Convert an indexed PNG into NES tiles (CHR).
    ///
    /// Palette entries 0 to 3 are colour numbers 0 to 3. Tiles are written
    /// left to right, then top to bottom, 16 bytes each. With --map, each
    /// distinct tile is written once, and the map file gets the picture's
    /// width and height in tiles, then a tile number for every cell.
    Chr {
        /// The indexed PNG; both sides must be multiples of 8.
        png: PathBuf,
        /// Where to write the tiles.
        #[arg(long, short)]
        out: PathBuf,
        /// Deduplicate the tiles and write the picture's map here.
        #[arg(long)]
        map: Option<PathBuf>,
        /// The tile number of the first tile written, for the map.
        #[arg(long, default_value_t = 0, requires = "map")]
        base: u8,
    },
    /// List the opcodes that run (all but the twelve that jam) in lowercase hex, one per line.
    Opcodes,
    /// The scoreboard: every test ROM that judges an emulator automatically.
    Conformance {
        #[command(subcommand)]
        command: ConformanceCommand,
    },
}

#[derive(Debug, Subcommand)]
enum ConformanceCommand {
    /// List the test data to fetch, as `SHA-256 URL PATH` lines, the path
    /// under tests/roms/.
    Files,
    /// Run the suites, print their scores and what changed since the
    /// scoreboard file.
    Run {
        /// Where the test data is.
        #[arg(long, default_value = "tests/roms")]
        data: PathBuf,
        /// The scoreboard file, which keeps the results and the score's history.
        #[arg(long, default_value = "crates/nes-conformance/scoreboard.json")]
        scoreboard: PathBuf,
        /// The page the scoreboard is written out as, which the web app links to.
        #[arg(long, default_value = "docs/conformance.md")]
        page: PathBuf,
        /// Run only this suite, by id. Repeatable.
        #[arg(long)]
        suite: Vec<String>,
        /// Write the results to the scoreboard file, with today's score in
        /// its history if it changed, and write its page out again.
        #[arg(long, conflicts_with = "suite")]
        write: bool,
    },
}

/// Buttons held during one frame.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Press {
    buttons: Buttons,
    frame: u64,
}

fn main() -> Result<()> {
    let mut out = BufWriter::new(io::stdout().lock());
    match Cli::parse().command {
        Command::Trace {
            rom,
            cycles,
            pc,
            dbg,
        } => {
            let source = dbg.as_deref().map(trace::Source::load).transpose()?;
            trace::run(load(&rom)?, cycles, pc, source.as_ref(), &mut out)?;
        }
        Command::Screenshot {
            rom,
            out: path,
            frames,
            press,
        } => screenshot(&rom, &path, frames, &press)?,
        Command::Audio {
            rom,
            out: path,
            frames,
            press,
            rate,
        } => record_audio(&rom, &path, frames, &press, rate)?,
        Command::Compare { a, b } => compare(&a, &b, &mut out)?,
        Command::Chr {
            png,
            out: path,
            map,
            base,
        } => convert_art(&png, &path, map.as_deref(), base)?,
        Command::Opcodes => {
            for opcode in (0..=u8::MAX).filter(|&op| !Instruction::decode(op).jams()) {
                writeln!(out, "{opcode:02x}")?;
            }
        }
        Command::Conformance { command } => match command {
            ConformanceCommand::Files => conformance::files(&mut out)?,
            ConformanceCommand::Run {
                data,
                scoreboard,
                page,
                suite,
                write,
            } => conformance::run(&data, &scoreboard, &page, &suite, write, &mut out)?,
        },
    }
    out.flush()?;
    Ok(())
}

fn load(rom: &Path) -> Result<Cartridge> {
    let bytes = fs::read(rom).with_context(|| format!("reading {}", rom.display()))?;
    Cartridge::from_ines(&bytes).with_context(|| format!("parsing {}", rom.display()))
}

/// Runs `nes` for `frames` frames, holding the buttons of `presses` on
/// controller 1 during the frames they name.
fn play(nes: &mut Nes, frames: u64, presses: &[Press]) -> Result<()> {
    for frame in 1..=frames {
        let buttons = presses
            .iter()
            .filter(|press| press.frame == frame)
            .fold(Buttons::empty(), |held, press| held | press.buttons);
        nes.board_mut().set_buttons(Port::One, buttons);
        nes.run_frame()
            .with_context(|| format!("running frame {frame}"))?;
    }
    Ok(())
}

fn screenshot(rom: &Path, path: &Path, frames: u64, presses: &[Press]) -> Result<()> {
    let mut nes = Nes::new(load(rom)?)?;
    play(&mut nes, frames, presses)?;
    write_png(path, nes.frame()).with_context(|| format!("writing {}", path.display()))
}

fn record_audio(
    rom: &Path,
    path: &Path,
    frames: u64,
    presses: &[Press],
    rate: NonZeroU32,
) -> Result<()> {
    let mut nes = Nes::new(load(rom)?)?;
    nes.board_mut().set_audio(Some(Resampler::new(rate)));
    play(&mut nes, frames, presses)?;
    let samples = nes.board().audio().map_or(&[][..], Resampler::samples);
    let file = BufWriter::new(File::create(path)?);
    wav::write(file, rate.get(), samples).with_context(|| format!("writing {}", path.display()))
}

fn write_png(path: &Path, frame: &Frame) -> Result<()> {
    let mut encoder = png::Encoder::new(
        BufWriter::new(File::create(path)?),
        u32::try_from(WIDTH)?,
        u32::try_from(HEIGHT)?,
    );
    encoder.set_color(png::ColorType::Indexed);
    encoder.set_depth(png::BitDepth::Eight);
    encoder.set_palette(palette::ntsc().as_flattened().to_vec());
    let mut writer = encoder.write_header()?;
    writer.write_image_data(frame.pixels())?;
    writer.finish()?;
    Ok(())
}

fn convert_art(png: &Path, out: &Path, map: Option<&Path>, base: u8) -> Result<()> {
    let image = chr::Image::from_png(&fs::read(png)?)
        .with_context(|| format!("reading {}", png.display()))?;
    let tiles = match map {
        None => image.tiles(),
        Some(map_path) => {
            let mapped =
                chr::map(&image, base).with_context(|| format!("mapping {}", png.display()))?;
            fs::write(map_path, &mapped.map)
                .with_context(|| format!("writing {}", map_path.display()))?;
            mapped.tiles
        }
    };
    fs::write(out, tiles.as_flattened()).with_context(|| format!("writing {}", out.display()))
}

/// How many differing pixels `compare` lists.
const LISTED_DIFFERENCES: usize = 5;

fn compare(a: &Path, b: &Path, out: &mut impl Write) -> Result<()> {
    let read =
        |path: &Path| colour_indices(path).with_context(|| format!("reading {}", path.display()));
    let (a_pixels, b_pixels) = (read(a)?, read(b)?);
    let differences: Vec<_> = a_pixels
        .iter()
        .zip(&b_pixels)
        .enumerate()
        .filter(|(_, (x, y))| x != y)
        .collect();
    if differences.is_empty() {
        writeln!(out, "identical")?;
        return Ok(());
    }
    for &(index, (left, right)) in differences.iter().take(LISTED_DIFFERENCES) {
        let (x, y) = (index % WIDTH, index / WIDTH);
        writeln!(out, "({x:3}, {y:3}): ${left:02X} vs ${right:02X}")?;
    }
    bail!("{} pixels differ", differences.len())
}

/// Reads a 256×240 indexed screenshot's NES colour indices.
fn colour_indices(path: &Path) -> Result<Vec<u8>> {
    let mut decoder = png::Decoder::new(BufReader::new(File::open(path)?));
    decoder.set_transformations(png::Transformations::IDENTITY);
    let mut reader = decoder.read_info()?;
    let mut buffer = vec![0; reader.output_buffer_size().context("image too large")?];
    let info = reader.next_frame(&mut buffer)?;
    ensure!(
        (usize::try_from(info.width)?, usize::try_from(info.height)?) == (WIDTH, HEIGHT),
        "expected a {WIDTH}x{HEIGHT} image, found {}x{}",
        info.width,
        info.height
    );
    ensure!(
        info.bit_depth == png::BitDepth::Eight,
        "expected 8 bits per channel"
    );
    ensure!(
        info.color_type == png::ColorType::Indexed,
        "expected an indexed image, as `nes screenshot` writes, found {:?}",
        info.color_type
    );
    Ok(buffer[..info.buffer_size()].to_vec())
}

/// Parses `BUTTONS@FRAME`, where BUTTONS is button names joined by `+`.
fn parse_press(text: &str) -> Result<Press> {
    let (names, frame) = text
        .split_once('@')
        .ok_or_else(|| anyhow!("expected BUTTONS@FRAME, such as start@90"))?;
    let buttons = names.split('+').try_fold(Buttons::empty(), |held, name| {
        Buttons::from_name(&name.to_ascii_uppercase())
            .map(|button| held | button)
            .ok_or_else(|| anyhow!("unknown button `{name}`; buttons are a, b, select, start, up, down, left, right"))
    })?;
    let frame = frame
        .parse()
        .with_context(|| format!("`{frame}` is not a frame number"))?;
    Ok(Press { buttons, frame })
}

/// Parses a hex address such as `C000`, `$C000` or `0xC000`.
fn parse_address(text: &str) -> Result<u16, String> {
    let digits = text
        .strip_prefix('$')
        .or_else(|| text.strip_prefix("0x"))
        .unwrap_or(text);
    u16::from_str_radix(digits, 16).map_err(|err| format!("`{text}` is not a hex address: {err}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_address_forms() {
        assert_eq!(parse_address("C000"), Ok(0xC000));
        assert_eq!(parse_address("$c000"), Ok(0xC000));
        assert_eq!(parse_address("0xC000"), Ok(0xC000));
        assert!(parse_address("10000").is_err());
        assert!(parse_address("zz").is_err());
    }

    #[test]
    fn parses_presses() {
        let press = parse_press("a+Start@90").unwrap();
        assert_eq!(press.buttons, Buttons::A | Buttons::START);
        assert_eq!(press.frame, 90);
        assert!(parse_press("start").is_err());
        assert!(parse_press("turbo@1").is_err());
        assert!(parse_press("a@x").is_err());
    }

    #[test]
    fn cli_definition_is_valid() {
        use clap::CommandFactory;
        Cli::command().debug_assert();
    }
}
