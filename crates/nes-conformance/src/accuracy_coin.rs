//! 100thCoin's AccuracyCoin: 147 tests of the CPU, the PPU, the APU and DMA
//! in one ROM, each reporting to its own byte of RAM.
//!
//! Pressing Start on the menu's page index runs every test, then shows a
//! table of results. Each test's byte holds bit 0 set for a pass (the rest
//! may name which of several right behaviours was seen), or bit 0 clear and
//! the error code shifted left by two. The page of power-on state only draws
//! what it found, as the console's power-on state varies, so it is not
//! scored.
//!
//! The pages and result addresses are those of the ROM at the commit
//! `scripts/fetch-test-data.sh` pins, from the `Suite_*` tables and
//! `result_*` labels in its `AccuracyCoin.asm`.

use nes_core::{Buttons, Nes, Port};

use crate::{Area, FRAMES_PER_SECOND, Verdict, power_on};

/// A page of tests as the ROM's menu shows it.
#[derive(Debug)]
pub(crate) struct Page {
    /// The page's heading.
    pub(crate) title: &'static str,
    /// What its tests exercise.
    pub(crate) area: Area,
    /// Each test's result address and name.
    pub(crate) tests: &'static [(u16, &'static str)],
}

/// `Debug_EC`: counts the start-up steps; this value means the menu is up.
const STARTUP_STEP: usize = 0xEC;
const MENU_UP: u8 = 0x0A;
/// `RunningAllTests`: set while Start's run of every test is under way. A
/// test that clears zero page clears it too for a while, so the run is over
/// only once it is clear and every result is in.
const RUNNING_ALL_TESTS: usize = 0x35;

/// Frames to wait for the menu.
const BOOT_LIMIT: u32 = 5 * FRAMES_PER_SECOND;
/// Frames between the menu appearing and pressing Start.
const MENU_SETTLE: u32 = 10;
/// Frames Start is held for.
const PRESS_FRAMES: u32 = 2;
/// Frames to wait for the run to begin once Start is released.
const START_LIMIT: u32 = FRAMES_PER_SECOND;
/// Frames to wait for every test to finish; they take about a minute.
const RUN_LIMIT: u32 = 5 * 60 * FRAMES_PER_SECOND;

pub(crate) const PAGES: &[Page] = &[
    Page {
        title: "CPU Behavior",
        area: Area::Cpu,
        tests: &[
            (0x0405, "ROM is not writable"),
            (0x0403, "RAM Mirroring"),
            (0x044D, "PC Wraparound"),
            (0x0474, "The Decimal Flag"),
            (0x0475, "The B Flag"),
            (0x0406, "Dummy read cycles"),
            (0x0407, "Dummy write cycles"),
            (0x0408, "Open Bus"),
            (0x047D, "All NOP instructions"),
        ],
    },
    Page {
        title: "Addressing mode wraparound",
        area: Area::Cpu,
        tests: &[
            (0x046E, "Absolute Indexed"),
            (0x046F, "Zero Page Indexed"),
            (0x0470, "Indirect"),
            (0x0471, "Indirect, X"),
            (0x0472, "Indirect, Y"),
            (0x0473, "Relative"),
        ],
    },
    Page {
        title: "Unofficial Instructions SLO",
        area: Area::Cpu,
        tests: &[
            (0x0409, "$03 SLO Indirect,X"),
            (0x040A, "$07 SLO Zero Page"),
            (0x040B, "$0F SLO Absolute"),
            (0x040C, "$13 SLO Indirect,Y"),
            (0x040D, "$17 SLO Zero Page,X"),
            (0x040E, "$1B SLO Absolute,Y"),
            (0x040F, "$1F SLO Absolute,X"),
        ],
    },
    Page {
        title: "Unofficial Instructions RLA",
        area: Area::Cpu,
        tests: &[
            (0x0419, "$23 RLA Indirect,X"),
            (0x041A, "$27 RLA Zero Page"),
            (0x041B, "$2F RLA Absolute"),
            (0x041C, "$33 RLA Indirect,Y"),
            (0x041D, "$37 RLA Zero Page,X"),
            (0x041E, "$3B RLA Absolute,Y"),
            (0x041F, "$3F RLA Absolute,X"),
        ],
    },
    Page {
        title: "Unofficial Instructions SRE",
        area: Area::Cpu,
        tests: &[
            (0x0420, "$43 SRE Indirect,X"),
            (0x047F, "$47 SRE Zero Page"),
            (0x0422, "$4F SRE Absolute"),
            (0x0423, "$53 SRE Indirect,Y"),
            (0x0424, "$57 SRE Zero Page,X"),
            (0x0425, "$5B SRE Absolute,Y"),
            (0x0426, "$5F SRE Absolute,X"),
        ],
    },
    Page {
        title: "Unofficial Instructions RRA",
        area: Area::Cpu,
        tests: &[
            (0x0427, "$63 RRA Indirect,X"),
            (0x0428, "$67 RRA Zero Page"),
            (0x0429, "$6F RRA Absolute"),
            (0x042A, "$73 RRA Indirect,Y"),
            (0x042B, "$77 RRA Zero Page,X"),
            (0x042C, "$7B RRA Absolute,Y"),
            (0x042D, "$7F RRA Absolute,X"),
        ],
    },
    Page {
        title: "Unofficial Instructions *AX",
        area: Area::Cpu,
        tests: &[
            (0x042E, "$83 SAX Indirect,X"),
            (0x042F, "$87 SAX Zero Page"),
            (0x0430, "$8F SAX Absolute"),
            (0x0431, "$97 SAX Zero Page,Y"),
            (0x0432, "$A3 LAX Indirect,X"),
            (0x0433, "$A7 LAX Zero Page"),
            (0x0434, "$AF LAX Absolute"),
            (0x0435, "$B3 LAX Indirect,Y"),
            (0x0436, "$B7 LAX Zero Page,Y"),
            (0x0437, "$BF LAX Absolute,Y"),
        ],
    },
    Page {
        title: "Unofficial Instructions DCP",
        area: Area::Cpu,
        tests: &[
            (0x0438, "$C3 DCP Indirect,X"),
            (0x0439, "$C7 DCP Zero Page"),
            (0x043A, "$CF DCP Absolute"),
            (0x043B, "$D3 DCP Indirect,Y"),
            (0x043C, "$D7 DCP Zero Page,X"),
            (0x043D, "$DB DCP Absolute,Y"),
            (0x043E, "$DF DCP Absolute,X"),
        ],
    },
    Page {
        title: "Unofficial Instructions ISC",
        area: Area::Cpu,
        tests: &[
            (0x043F, "$E3 ISC Indirect,X"),
            (0x0440, "$E7 ISC Zero Page"),
            (0x0441, "$EF ISC Absolute"),
            (0x0442, "$F3 ISC Indirect,Y"),
            (0x0443, "$F7 ISC Zero Page,X"),
            (0x0444, "$FB ISC Absolute,Y"),
            (0x0445, "$FF ISC Absolute,X"),
        ],
    },
    Page {
        title: "Unofficial Instructions SH*",
        area: Area::Cpu,
        tests: &[
            (0x0446, "$93 SHA Indirect,Y"),
            (0x0447, "$9F SHA Absolute,Y"),
            (0x0448, "$9B SHS Absolute,Y"),
            (0x0449, "$9C SHY Absolute,X"),
            (0x044A, "$9E SHX Absolute,Y"),
            (0x044B, "$BB LAE Absolute,Y"),
        ],
    },
    Page {
        title: "Unofficial Immediates",
        area: Area::Cpu,
        tests: &[
            (0x0410, "$0B ANC Immediate"),
            (0x0411, "$2B ANC Immediate"),
            (0x0412, "$4B ASR Immediate"),
            (0x0413, "$6B ARR Immediate"),
            (0x0414, "$8B ANE Immediate"),
            (0x0415, "$AB LXA Immediate"),
            (0x0416, "$CB AXS Immediate"),
            (0x0417, "$EB SBC Immediate"),
        ],
    },
    Page {
        title: "CPU Interrupts",
        area: Area::Cpu,
        tests: &[
            (0x0461, "Interrupt flag latency"),
            (0x0462, "NMI Overlap BRK"),
            (0x0463, "NMI Overlap IRQ"),
        ],
    },
    Page {
        title: "APU Registers and DMA tests",
        area: Area::Dma,
        tests: &[
            (0x046C, "DMA + Open Bus"),
            (0x0488, "DMA + $2002 Read"),
            (0x044C, "DMA + $2007 Read"),
            (0x044F, "DMA + $2007 Write"),
            (0x045D, "DMA + $4015 Read"),
            (0x045E, "DMA + $4016 Read"),
            (0x046B, "DMC DMA Bus Conflicts"),
            (0x0477, "DMC DMA + OAM DMA"),
            (0x0479, "Explicit DMA Abort"),
            (0x0478, "Implicit DMA Abort"),
        ],
    },
    Page {
        title: "APU Tests",
        area: Area::Apu,
        tests: &[
            (0x0465, "Length Counter"),
            (0x0466, "Length Table"),
            (0x0467, "Frame Counter IRQ"),
            (0x0468, "Frame Counter 4-step"),
            (0x0469, "Frame Counter 5-step"),
            (0x046A, "Delta Modulation Channel"),
            (0x045C, "APU Register Activation"),
            (0x045F, "Controller Strobing"),
            (0x047A, "Controller Clocking"),
        ],
    },
    Page {
        title: "CPU Behavior 2",
        area: Area::Cpu,
        tests: &[
            (0x0460, "Instruction Timing"),
            (0x046D, "Implied Dummy Reads"),
            (0x048B, "Branch Dummy Reads"),
            (0x047C, "JSR Edge Cases"),
            (0x0490, "Internal Data Bus"),
            (0x0496, "DMA Landing on Write"),
            (0x0497, "DMC Reload Timing"),
            (0x0498, "DMC Playback Rate"),
        ],
    },
    Page {
        title: "PPU Behavior",
        area: Area::Ppu,
        tests: &[
            (0x0485, "CHR ROM is not writable"),
            (0x0404, "PPU Register Mirroring"),
            (0x044E, "PPU Register Open Bus"),
            (0x0476, "PPU Read Buffer"),
            (0x047E, "Palette RAM Quirks"),
        ],
    },
    Page {
        title: "PPU VBlank Timing",
        area: Area::Ppu,
        tests: &[
            (0x0450, "VBlank beginning"),
            (0x0451, "VBlank end"),
            (0x0452, "NMI Control"),
            (0x0453, "NMI Timing"),
            (0x0454, "NMI Suppression"),
            (0x0455, "NMI at VBlank end"),
            (0x0456, "NMI disabled at VBlank"),
        ],
    },
    Page {
        title: "Sprite Evaluation",
        area: Area::Ppu,
        tests: &[
            (0x0459, "Sprite overflow behavior"),
            (0x0457, "Sprite 0 Hit behavior"),
            (0x048D, "$2002 flag timing"),
            (0x0489, "Suddenly Resize Sprite"),
            (0x0494, "Misaligned OAM DMA"),
            (0x0458, "Arbitrary Sprite zero"),
            (0x045A, "Misaligned OAM behavior"),
            (0x047B, "OAM Corruption"),
        ],
    },
    Page {
        title: "PPU Misc.",
        area: Area::Ppu,
        tests: &[
            (0x0482, "t Register Quirks"),
            (0x045B, "Address $2004 behavior"),
            (0x0480, "INC $4014"),
            (0x0486, "Rendering Flag Behavior"),
            (0x048A, "$2007 read w/ rendering"),
            (0x048C, "$2004 Stress Test"),
            (0x048E, "$2007 Stress Test"),
        ],
    },
    Page {
        title: "Advanced Background Evaluation",
        area: Area::Ppu,
        tests: &[
            (0x0481, "Attributes As Tiles"),
            (0x0483, "Stale BG Shift Registers"),
            (0x0487, "BG Serial In"),
            (0x0491, "ALE + Read"),
            (0x0492, "Hybrid Addresses"),
        ],
    },
    Page {
        title: "Advanced Sprite Evaluation",
        area: Area::Ppu,
        tests: &[
            (0x0484, "Sprites On Scanline 0"),
            (0x048F, "Stale Sprite Shift Regs"),
            (0x0493, "Frozen OAM2 Increment"),
            (0x0495, "Misaligned OAM2 Address"),
        ],
    },
];

/// Runs every test and returns their verdicts in [`PAGES`] order.
pub(crate) fn run(rom: &[u8]) -> Vec<Verdict> {
    let all =
        |verdict: &Verdict| vec![verdict.clone(); PAGES.iter().map(|page| page.tests.len()).sum()];
    let mut nes = match power_on(rom) {
        Ok(nes) => nes,
        Err(verdict) => return all(&verdict),
    };
    if let Err(reason) = run_all_tests(&mut nes) {
        // Tests that finished before it stopped keep their results.
        let ram = nes.board().ram();
        return addresses()
            .map(|addr| match ram[usize::from(addr)] {
                NOT_RUN | CLEARED => Verdict::fail(reason.clone()),
                value => verdict(value),
            })
            .collect();
    }
    let ram = nes.board().ram();
    addresses()
        .map(|addr| verdict(ram[usize::from(addr)]))
        .collect()
}

fn addresses() -> impl Iterator<Item = u16> {
    PAGES
        .iter()
        .flat_map(|page| page.tests.iter().map(|&(addr, _)| addr))
}

/// Waits for the menu, presses Start and waits for every test to finish.
fn run_all_tests(nes: &mut Nes) -> Result<(), String> {
    let ram = |nes: &Nes, addr: usize| nes.board().ram()[addr];
    frames_until(nes, BOOT_LIMIT, |nes| ram(nes, STARTUP_STEP) == MENU_UP).map_err(|err| {
        format!(
            "{err} before the menu came up (start-up step ${:02X})",
            ram(nes, STARTUP_STEP)
        )
    })?;
    frames(nes, MENU_SETTLE)?;
    nes.board_mut().set_buttons(Port::One, Buttons::START);
    frames(nes, PRESS_FRAMES)?;
    nes.board_mut().set_buttons(Port::One, Buttons::empty());
    frames_until(nes, START_LIMIT, |nes| ram(nes, RUNNING_ALL_TESTS) != 0)
        .map_err(|err| format!("{err} before the tests started"))?;
    frames_until(nes, RUN_LIMIT, |nes| {
        ram(nes, RUNNING_ALL_TESTS) == 0
            && addresses().all(|addr| !matches!(ram(nes, usize::from(addr)), CLEARED | NOT_RUN))
    })
    .map_err(|err| format!("{err} before every test finished"))
}

fn frames(nes: &mut Nes, count: u32) -> Result<(), String> {
    (0..count).try_for_each(|_| nes.run_frame().map_err(|err| err.to_string()))
}

/// Runs frames until `done`, at most `limit` of them.
fn frames_until(nes: &mut Nes, limit: u32, done: impl Fn(&Nes) -> bool) -> Result<(), String> {
    for _ in 0..limit {
        frames(nes, 1)?;
        if done(nes) {
            return Ok(());
        }
    }
    Err(format!("{} seconds passed", limit / FRAMES_PER_SECOND))
}

/// A result byte that was never written: what RAM holds before the run, or
/// the mark of a skipped test.
const CLEARED: u8 = 0x00;
const NOT_RUN: u8 = 0xFF;

fn verdict(value: u8) -> Verdict {
    match value {
        CLEARED | NOT_RUN => Verdict::fail("not run"),
        _ if value & 1 == 1 => Verdict::Pass,
        _ => Verdict::fail(format!("error code {}", value >> 2)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn result_bytes_decode() {
        assert_eq!(verdict(0x01), Verdict::Pass);
        // A pass that names which right behaviour it saw.
        assert_eq!(verdict(0x05), Verdict::Pass);
        assert_eq!(verdict(0x0A), Verdict::fail("error code 2"));
        assert_eq!(verdict(0x56), Verdict::fail("error code 21"));
        assert_eq!(verdict(0xFF), Verdict::fail("not run"));
    }

    #[test]
    fn every_scored_test_has_its_own_byte() {
        let mut addresses: Vec<u16> = addresses().collect();
        assert_eq!(addresses.len(), 147);
        addresses.sort_unstable();
        addresses.dedup();
        assert_eq!(addresses.len(), 147);
        assert!(addresses.iter().all(|addr| (0x400..0x500).contains(addr)));
    }
}
