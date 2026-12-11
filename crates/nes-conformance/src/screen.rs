//! Reading the text a test ROM prints on screen.

use nes_core::Nes;

const LETTER_A: u8 = 0x01;
const LETTER_Z: u8 = 0x1A;

/// The first nametable as text, one line per row of tiles, with the tiles
/// read as ASCII. blargg's font puts each character at its code; Damian
/// Yerrick's does too, except that capital letters are at `$01`–`$1A`, where
/// ASCII has control characters.
pub(crate) fn screen_text(nes: &Nes) -> String {
    let board = nes.board();
    (0..30u16)
        .map(|row| {
            (0..32u16)
                .map(|column| board.peek_video(0x2000 + row * 32 + column).unwrap_or(b' '))
                .map(|tile| match tile {
                    LETTER_A..=LETTER_Z => char::from(b'A' + (tile - LETTER_A)),
                    _ if tile.is_ascii_graphic() => char::from(tile),
                    _ => ' ',
                })
                .collect::<String>()
                .trim_end()
                .to_owned()
        })
        .filter(|line| !line.is_empty())
        .collect::<Vec<_>>()
        .join("\n")
}
