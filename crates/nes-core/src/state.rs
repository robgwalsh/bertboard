//! Save states: the whole machine, frozen as bytes and brought back.
//!
//! A state holds everything that changes as the console runs: the CPU's
//! registers and interrupt latches, work RAM, the PPU (with its picture), the
//! APU and its channels, the nametables, the controllers, and the cartridge's
//! RAM and bank registers. It leaves out what the cartridge brings, its ROM,
//! and names the cartridge by a fingerprint instead, so a state is around
//! 100 KiB and only loads into the game it came from.
//!
//! The bytes are a small header (a magic number, the format's version and the
//! cartridge's fingerprint) and then the state in `postcard`'s compact serde
//! format. The version goes up whenever the layout of any part changes.

use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::board::Board;
use crate::cpu::Cpu;

const MAGIC: [u8; 4] = *b"NESs";
/// The layout of the state: raise it whenever a saved type changes.
const VERSION: u16 = 3;

/// Why a save state could not be loaded.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum StateError {
    /// The bytes do not start like a save state.
    #[error("not a save state")]
    NotAState,
    /// The state was saved by a version of the emulator with another layout.
    #[error("the save state is format version {found}, but this emulator reads version {VERSION}")]
    Version {
        /// The version the state was saved with.
        found: u16,
    },
    /// The state is of another game.
    #[error("the save state belongs to another game")]
    OtherCartridge,
    /// The state is damaged.
    #[error("the save state is damaged: {reason}")]
    Malformed {
        /// What the decoder found wrong.
        reason: String,
    },
}

#[derive(Serialize, Deserialize)]
struct Header {
    magic: [u8; 4],
    version: u16,
    cartridge: u64,
}

/// Freezes `cpu` and `board` as bytes.
pub(crate) fn save(cpu: &Cpu, board: &Board) -> Vec<u8> {
    let header = Header {
        magic: MAGIC,
        version: VERSION,
        cartridge: board.cartridge_fingerprint(),
    };
    // Tuples encode as their parts one after another, so `load` can read the
    // header on its own first.
    postcard::to_allocvec(&(header, cpu, board)).unwrap_or_else(|error| {
        unreachable!(
            "postcard fails only on maps and sequences of unknown length, which no state type has: {error}"
        )
    })
}

/// Reads a state saved by [`save`] for the cartridge with fingerprint
/// `cartridge`. The board it returns has no ROM: [`Board::restore`] takes it
/// from the board it replaces.
pub(crate) fn load(bytes: &[u8], cartridge: u64) -> Result<(Cpu, Board), StateError> {
    let (header, rest) =
        postcard::take_from_bytes::<Header>(bytes).map_err(|_| StateError::NotAState)?;
    if header.magic != MAGIC {
        return Err(StateError::NotAState);
    }
    if header.version != VERSION {
        return Err(StateError::Version {
            found: header.version,
        });
    }
    if header.cartridge != cartridge {
        return Err(StateError::OtherCartridge);
    }
    postcard::from_bytes(rest).map_err(|error| StateError::Malformed {
        reason: error.to_string(),
    })
}

/// A 64-bit FNV-1a hash of `parts`, in order: enough to tell games apart.
pub(crate) fn fingerprint<'a>(parts: impl IntoIterator<Item = &'a [u8]>) -> u64 {
    const OFFSET: u64 = 0xCBF2_9CE4_8422_2325;
    const PRIME: u64 = 0x0000_0100_0000_01B3;
    parts.into_iter().flatten().fold(OFFSET, |hash, &byte| {
        (hash ^ u64::from(byte)).wrapping_mul(PRIME)
    })
}

/// Serde for byte arrays longer than the 32 elements serde handles itself,
/// such as work RAM: `#[serde(with = "crate::state::byte_array")]`.
pub(crate) mod byte_array {
    use std::fmt;

    use serde::de::{self, SeqAccess, Visitor};
    use serde::{Deserializer, Serializer};

    pub(crate) fn serialize<S: Serializer, const N: usize>(
        bytes: &[u8; N],
        serializer: S,
    ) -> Result<S::Ok, S::Error> {
        serializer.serialize_bytes(bytes)
    }

    pub(crate) fn deserialize<'de, D: Deserializer<'de>, const N: usize>(
        deserializer: D,
    ) -> Result<[u8; N], D::Error> {
        deserializer.deserialize_bytes(ArrayVisitor::<N>)
    }

    struct ArrayVisitor<const N: usize>;

    impl<'de, const N: usize> Visitor<'de> for ArrayVisitor<N> {
        type Value = [u8; N];

        fn expecting(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
            write!(formatter, "{N} bytes")
        }

        fn visit_bytes<E: de::Error>(self, bytes: &[u8]) -> Result<Self::Value, E> {
            bytes
                .try_into()
                .map_err(|_| E::invalid_length(bytes.len(), &self))
        }

        fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
            let mut array = [0; N];
            for (index, slot) in array.iter_mut().enumerate() {
                *slot = seq
                    .next_element()?
                    .ok_or_else(|| de::Error::invalid_length(index, &self))?;
            }
            Ok(array)
        }
    }
}
