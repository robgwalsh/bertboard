use std::num::NonZeroUsize;

use nes_core::Beam;

use crate::{AccessKind, BusEvent};

/// The [`Columns::rom_offsets`] entry of an event that was not a read of
/// program ROM.
pub const NOT_ROM: u32 = u32::MAX;

/// A fixed-capacity ring buffer of bus events that keeps the most recent ones.
///
/// Fields are stored as parallel arrays (struct of arrays) rather than one
/// array of [`BusEvent`]s, so each column can be handed to JavaScript as a
/// typed array without copying: see [`columns`](Self::columns).
#[derive(Debug, Clone)]
pub struct EventRing {
    cycles: Vec<u64>,
    scanlines: Vec<u16>,
    dots: Vec<u16>,
    rendering: Vec<bool>,
    addrs: Vec<u16>,
    data: Vec<u8>,
    kinds: Vec<AccessKind>,
    rom_offsets: Vec<u32>,
    capacity: NonZeroUsize,
    /// Slot the next event goes into once the ring is full.
    next: usize,
}

/// The ring's columns as stored, one slot per event in each.
///
/// Until the ring fills, slot 0 holds the oldest event. After that the slots
/// wrap: the oldest event is in slot [`oldest`](Self::oldest) and the newest
/// in the slot before it.
#[derive(Debug, Clone, Copy)]
pub struct Columns<'a> {
    /// [`BusEvent::cycle`] of each event.
    pub cycles: &'a [u64],
    /// The beam's scanline at each event.
    pub scanlines: &'a [u16],
    /// The beam's dot at each event.
    pub dots: &'a [u16],
    /// Whether rendering was enabled at each event.
    pub rendering: &'a [bool],
    /// [`BusEvent::addr`] of each event.
    pub addrs: &'a [u16],
    /// [`BusEvent::data`] of each event.
    pub data: &'a [u8],
    /// [`BusEvent::kind`] of each event.
    pub kinds: &'a [AccessKind],
    /// [`BusEvent::rom_offset`] of each event, or [`NOT_ROM`].
    pub rom_offsets: &'a [u32],
    /// The slot holding the oldest event.
    pub oldest: usize,
}

impl EventRing {
    /// Creates an empty ring that holds up to `capacity` events.
    #[must_use]
    pub fn with_capacity(capacity: NonZeroUsize) -> Self {
        let n = capacity.get();
        Self {
            cycles: Vec::with_capacity(n),
            scanlines: Vec::with_capacity(n),
            dots: Vec::with_capacity(n),
            rendering: Vec::with_capacity(n),
            addrs: Vec::with_capacity(n),
            data: Vec::with_capacity(n),
            kinds: Vec::with_capacity(n),
            rom_offsets: Vec::with_capacity(n),
            capacity,
            next: 0,
        }
    }

    /// Records an event, discarding the oldest one if the ring is full.
    pub fn push(&mut self, event: BusEvent) {
        if self.len() < self.capacity.get() {
            self.cycles.push(event.cycle);
            self.scanlines.push(event.beam.scanline);
            self.dots.push(event.beam.dot);
            self.rendering.push(event.beam.rendering);
            self.addrs.push(event.addr);
            self.data.push(event.data);
            self.kinds.push(event.kind);
            self.rom_offsets.push(event.rom_offset.unwrap_or(NOT_ROM));
        } else {
            let slot = self.next;
            self.cycles[slot] = event.cycle;
            self.scanlines[slot] = event.beam.scanline;
            self.dots[slot] = event.beam.dot;
            self.rendering[slot] = event.beam.rendering;
            self.addrs[slot] = event.addr;
            self.data[slot] = event.data;
            self.kinds[slot] = event.kind;
            self.rom_offsets[slot] = event.rom_offset.unwrap_or(NOT_ROM);
        }
        self.next = (self.next + 1) % self.capacity.get();
    }

    /// Number of events currently held.
    #[must_use]
    pub fn len(&self) -> usize {
        self.cycles.len()
    }

    /// Whether no events are held.
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.cycles.is_empty()
    }

    /// Maximum number of events held.
    #[must_use]
    pub fn capacity(&self) -> NonZeroUsize {
        self.capacity
    }

    /// Discards all events.
    pub fn clear(&mut self) {
        self.cycles.clear();
        self.scanlines.clear();
        self.dots.clear();
        self.rendering.clear();
        self.addrs.clear();
        self.data.clear();
        self.kinds.clear();
        self.rom_offsets.clear();
        self.next = 0;
    }

    /// The columns as stored, without copying.
    #[must_use]
    pub fn columns(&self) -> Columns<'_> {
        Columns {
            cycles: &self.cycles,
            scanlines: &self.scanlines,
            dots: &self.dots,
            rendering: &self.rendering,
            addrs: &self.addrs,
            data: &self.data,
            kinds: &self.kinds,
            rom_offsets: &self.rom_offsets,
            oldest: self.oldest(),
        }
    }

    /// The held events, oldest first.
    pub fn iter(&self) -> impl ExactSizeIterator<Item = BusEvent> + '_ {
        let oldest = self.oldest();
        (0..self.len()).map(move |i| {
            let slot = (oldest + i) % self.len();
            BusEvent {
                cycle: self.cycles[slot],
                beam: Beam {
                    scanline: self.scanlines[slot],
                    dot: self.dots[slot],
                    rendering: self.rendering[slot],
                },
                addr: self.addrs[slot],
                data: self.data[slot],
                kind: self.kinds[slot],
                rom_offset: Some(self.rom_offsets[slot]).filter(|&offset| offset != NOT_ROM),
            }
        })
    }

    fn oldest(&self) -> usize {
        if self.len() < self.capacity.get() {
            0
        } else {
            self.next
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn event(cycle: u64) -> BusEvent {
        BusEvent {
            cycle,
            beam: Beam::default(),
            addr: 0,
            data: 0,
            kind: AccessKind::Read,
            rom_offset: None,
        }
    }

    fn cycles(ring: &EventRing) -> Vec<u64> {
        ring.iter().map(|e| e.cycle).collect()
    }

    fn ring(capacity: usize) -> EventRing {
        EventRing::with_capacity(NonZeroUsize::new(capacity).unwrap())
    }

    #[test]
    fn keeps_events_in_order_until_full() {
        let mut ring = ring(3);
        assert!(ring.is_empty());
        ring.push(event(1));
        ring.push(event(2));
        assert_eq!(cycles(&ring), [1, 2]);
        assert_eq!(ring.columns().oldest, 0);
    }

    #[test]
    fn overwrites_oldest_when_full() {
        let mut ring = ring(3);
        for cycle in 1..=5 {
            ring.push(event(cycle));
        }
        assert_eq!(ring.len(), 3);
        assert_eq!(cycles(&ring), [3, 4, 5]);
    }

    #[test]
    fn columns_show_where_the_ring_wrapped() {
        let mut ring = ring(3);
        for cycle in 1..=4 {
            ring.push(BusEvent {
                beam: Beam {
                    scanline: 241,
                    dot: u16::try_from(cycle).unwrap(),
                    rendering: cycle % 2 == 0,
                },
                rom_offset: (cycle != 3).then(|| u32::try_from(cycle).unwrap()),
                ..event(cycle)
            });
        }
        let columns = ring.columns();
        assert_eq!(columns.cycles, [4, 2, 3]);
        assert_eq!(columns.rom_offsets, [4, 2, NOT_ROM]);
        assert_eq!(
            ring.iter()
                .map(|event| event.rom_offset)
                .collect::<Vec<_>>(),
            [Some(2), None, Some(4)]
        );
        assert_eq!(columns.dots, [4, 2, 3]);
        assert_eq!(columns.rendering, [true, true, false]);
        assert_eq!(columns.oldest, 1);
    }

    #[test]
    fn clear_empties_and_restarts() {
        let mut ring = ring(2);
        for cycle in 1..=3 {
            ring.push(event(cycle));
        }
        ring.clear();
        ring.push(event(9));
        assert_eq!(cycles(&ring), [9]);
    }
}
