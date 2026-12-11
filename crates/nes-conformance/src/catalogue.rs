//! Every test the scoreboard runs: suites of test ROMs written to check
//! emulators against the console, each judged automatically; the tests that
//! conflict with others, which run but are not scored; and the ROMs of the
//! same collections left out, with why.
//!
//! This is the single list of test data: `scripts/fetch-test-data.sh` asks
//! `nes conformance files` what to download and which SHA-256 to expect.

use crate::Area;
use crate::blargg::Protocol;

/// The commit of Christopher Pow's collection of test ROMs that is fetched.
pub const NES_TEST_ROMS_COMMIT: &str = "95d8f621ae55cee0d09b91519a8989ae0e64753b";
/// The commit of AccuracyCoin that is fetched.
pub const ACCURACY_COIN_COMMIT: &str = "a4807f1cd4d0ef47e86a599b9acc04e5d09ab1b7";

/// The collection's address on GitHub, at [`NES_TEST_ROMS_COMMIT`].
macro_rules! collection {
    ($path:literal) => {
        concat!(
            "https://github.com/christopherpow/nes-test-roms/tree/95d8f621ae55cee0d09b91519a8989ae0e64753b/",
            $path
        )
    };
}

/// A suite of tests by one author, as published.
#[derive(Debug)]
pub struct Suite {
    /// A name unique among the suites.
    pub id: &'static str,
    /// The suite's name as its author gave it.
    pub title: &'static str,
    /// Who wrote it.
    pub author: &'static str,
    /// Where it is published.
    pub source: &'static str,
    /// What it checks, in a line.
    pub about: &'static str,
    /// What its tests exercise; AccuracyCoin's pages say for themselves.
    pub area: Area,
    pub(crate) kind: Kind,
}

/// How a suite's tests are run.
#[derive(Debug)]
pub(crate) enum Kind {
    /// One test per ROM, each run on the console until it reports.
    Roms(Protocol, &'static [Rom]),
    /// Holy Mapperel's ROMs, one per board and size, named by
    /// [`HOLY_MAPPEREL`].
    HolyMapperel,
    /// AccuracyCoin's 147 tests in one ROM.
    AccuracyCoin,
    /// nestest against its golden log.
    Nestest,
    /// SingleStepTests' cases, a test per opcode.
    SingleStep,
}

/// A test ROM in Christopher Pow's collection.
#[derive(Debug)]
pub struct Rom {
    /// Its path in the collection, which is also its path under `tests/roms/`.
    pub path: &'static str,
    /// The SHA-256 of the file as published.
    pub sha256: &'static str,
    /// How it reports, when not as the rest of its suite do.
    pub(crate) protocol: Option<Protocol>,
}

impl Rom {
    const fn new(path: &'static str, sha256: &'static str) -> Self {
        Self {
            path,
            sha256,
            protocol: None,
        }
    }

    const fn reporting(self, protocol: Protocol) -> Self {
        Self {
            protocol: Some(protocol),
            ..self
        }
    }

    /// The test's name: the file's name without its extension.
    pub(crate) fn name(&self) -> &'static str {
        let file = self.path.rsplit('/').next().unwrap_or(self.path);
        file.strip_suffix(".nes").unwrap_or(file)
    }
}

/// ROMs of the collections that are not scored, and why.
#[derive(Debug)]
pub struct Exclusion {
    /// Why they cannot be scored.
    pub reason: &'static str,
    /// Their folders or files in the collection.
    pub roms: &'static [&'static str],
}

/// A test that cannot pass together with another, which is therefore not
/// scored.
#[derive(Debug)]
pub struct Conflict {
    /// Its suite's id.
    pub suite: &'static str,
    /// Its name in its suite.
    pub test: &'static str,
    /// The test it conflicts with, as `suite › group › test`.
    pub with: &'static str,
    /// Why no emulator can pass both, in Markdown.
    pub reason: &'static str,
}

/// A file of test data to download.
#[derive(Debug, PartialEq, Eq)]
pub struct DataFile {
    /// Where it is published.
    pub url: String,
    /// Where it goes, under `tests/roms/`.
    pub path: String,
    /// Its SHA-256.
    pub sha256: &'static str,
}

/// nestest's ROM and golden log, from the collection's `other` folder.
pub(crate) const NESTEST_ROM: &str = "other/nestest.nes";
pub(crate) const NESTEST_LOG: &str = "other/nestest.log";
const NESTEST_ROM_SHA256: &str = "f67d55fd6b3cf0bad1cc85f1df0d739c65b53e79cecb7fea8f77ec0eadab0004";
const NESTEST_LOG_SHA256: &str = "442c4dd5539c7e88b3fd73c7b732a7eadbd22b47c2cd9e58397ef147f64f6f8f";

/// AccuracyCoin's ROM, under `tests/roms/`.
pub(crate) const ACCURACY_COIN_ROM: &str = "accuracycoin/AccuracyCoin.nes";
const ACCURACY_COIN_SHA256: &str =
    "76081aeafa8e0df857eb7cace90a826cb562282aabed3b42123d5b8bd9a9d622";

/// Where Holy Mapperel's ROMs are, under `tests/roms/`.
pub const HOLY_MAPPEREL_DIR: &str = "holy-mapperel/testroms";
/// Holy Mapperel's ROMs, named for the board and sizes each is built for.
pub const HOLY_MAPPEREL: &[&str] = &[
    "M0_P32K_C8K_V",
    "M0_P32K_CR32K_V",
    "M0_P32K_CR8K_V",
    "M1_P128K",
    "M1_P128K_C128K",
    "M1_P128K_C128K_S8K",
    "M1_P128K_C128K_W8K",
    "M1_P128K_C32K",
    "M1_P128K_C32K_S8K",
    "M1_P128K_C32K_W8K",
    "M1_P128K_CR8K",
    "M1_P512K_CR8K_S32K",
    "M1_P512K_CR8K_S8K",
    "M1_P512K_S32K",
    "M1_P512K_S8K",
    "M2_P128K_CR8K_V",
    "M2_P128K_V",
    "M3_P32K_C32K_H",
    "M4_P128K",
    "M4_P128K_CR32K",
    "M4_P128K_CR8K",
    "M4_P256K_C256K",
    "M7_P128K",
    "M7_P128K_CR8K",
    "M9_P128K_C64K",
    "M10_P128K_C64K_S8K",
    "M10_P128K_C64K_W8K",
    "M11_P64K_C64K_V",
    "M11_P64K_CR32K_V",
    "M28_P512K",
    "M28_P512K_CR32K",
    "M34_P128K_CR8K_H",
    "M34_P128K_H",
    "M66_P64K_C16K_V",
    "M69_P128K_C64K_S8K",
    "M69_P128K_C64K_W8K",
    "M78.3_P128K_C64K",
    "M118_P128K_C64K",
    "M180_P128K_CR8K_H",
    "M180_P128K_H",
];

const INSTR_TEST_V5: &[Rom] = &[
    Rom::new(
        "instr_test-v5/rom_singles/01-basics.nes",
        "4dd1cdd406bc3f747972e7da314ce8ca89321eb7a836c1ced569ee54ae44a384",
    ),
    Rom::new(
        "instr_test-v5/rom_singles/02-implied.nes",
        "1c4d4fa130cf6feebc072543a5cd3627ae71063b56b08642bf43e9a6c6f44996",
    ),
    Rom::new(
        "instr_test-v5/rom_singles/03-immediate.nes",
        "6f7ad8ff31c762c37deaee0f323df03eb94025cf1f3b0343ebe6fe567da0e943",
    ),
    Rom::new(
        "instr_test-v5/rom_singles/04-zero_page.nes",
        "7a8feada4bb4460250c8f05401e5d728878bbe71956756d0b11d488e57eb12fd",
    ),
    Rom::new(
        "instr_test-v5/rom_singles/05-zp_xy.nes",
        "767f422dc4e651e331456b207f7c6d60d19329fde0c0827e83591dbd91ae5e23",
    ),
    Rom::new(
        "instr_test-v5/rom_singles/06-absolute.nes",
        "98df36dc4fcc4f37d9eb0539c71283020776b1e5dc6a6ce58671739a8d6534af",
    ),
    Rom::new(
        "instr_test-v5/rom_singles/07-abs_xy.nes",
        "9ff58d77d8d384cc918fcd3ed877898c5e7330cd475ed2dafb11cbe80ff32eff",
    ),
    Rom::new(
        "instr_test-v5/rom_singles/08-ind_x.nes",
        "2ec6f5d4a8caee5d8295cebe563f203c26ea9bc05f1dbc967feb88f5dc4f261f",
    ),
    Rom::new(
        "instr_test-v5/rom_singles/09-ind_y.nes",
        "0fbc8b228d5daa83a4a083bf87ae3a61b5247ebdd91a6b91c8cf8c42784804ac",
    ),
    Rom::new(
        "instr_test-v5/rom_singles/10-branches.nes",
        "63ab768e88931db6f7dfcfafe43d5e29ebc3dcb80da8fc7fcda8c930f34aef54",
    ),
    Rom::new(
        "instr_test-v5/rom_singles/11-stack.nes",
        "c534191fe3ea4c8940944fda98dd58eb42710268d453f97e8e2c4ae7f15f9cdb",
    ),
    Rom::new(
        "instr_test-v5/rom_singles/12-jmp_jsr.nes",
        "f5b4652690fc04e6b573a2b3b54a29407ad0615d3c264e7cb618b6694b50de55",
    ),
    Rom::new(
        "instr_test-v5/rom_singles/13-rts.nes",
        "b711d25bc55585c252046a1304a0bc64c13cacce7c96a1bac5c8e91f9fc2597f",
    ),
    Rom::new(
        "instr_test-v5/rom_singles/14-rti.nes",
        "f084b00605be1840946b53935032581e68abe1bb24479942751cfe46ddfcb280",
    ),
    Rom::new(
        "instr_test-v5/rom_singles/15-brk.nes",
        "da7ae9a191c4483b540771e15b1f6f18df68f1d1ecd717b59ea8b1ee3596ec3e",
    ),
    Rom::new(
        "instr_test-v5/rom_singles/16-special.nes",
        "7d03410b61784e49920901e84b00a4f31a19078391f20005c6fac9036d2190f7",
    ),
];

const INSTR_MISC: &[Rom] = &[
    Rom::new(
        "instr_misc/rom_singles/01-abs_x_wrap.nes",
        "892e892b3b5d3526913b5491252f628d987baf44509dd28a7d109efc8a16bacc",
    ),
    Rom::new(
        "instr_misc/rom_singles/02-branch_wrap.nes",
        "2e535f572a16ab0e27bf6e076de6aaa2a9885c9ae1b02acda7853810529b24c5",
    ),
    Rom::new(
        "instr_misc/rom_singles/03-dummy_reads.nes",
        "9210b8a274c060e0abf9cf7a9f4a140598a8fa01ce852b0a9aef500c9728e822",
    ),
    Rom::new(
        "instr_misc/rom_singles/04-dummy_reads_apu.nes",
        "3e4e974a57b82247861576bc855b589fa6d00291ec159f79795c9e3f50c39fef",
    ),
];

const INSTR_TIMING: &[Rom] = &[
    Rom::new(
        "instr_timing/rom_singles/1-instr_timing.nes",
        "e260068839fe3d0402376e97e4ee15f5790ee77c701fd0700bba057527910222",
    ),
    Rom::new(
        "instr_timing/rom_singles/2-branch_timing.nes",
        "0afaa393f375844ab98834c1ecba7fa6d8c44880c8b6e738936d0f04a84c8538",
    ),
];

const CPU_TIMING_TEST6: &[Rom] = &[Rom::new(
    "cpu_timing_test6/cpu_timing_test.nes",
    "6ab4fe8af23b12ca0dfccfc030de3d4069bf2498e3ef20ddcf1ca75555065b85",
)];

const BRANCH_TIMING_TESTS: &[Rom] = &[
    Rom::new(
        "branch_timing_tests/1.Branch_Basics.nes",
        "7b69e3044eaeb86317147a900d1f4a467b666f59d375ec1ba6658233f23786cd",
    ),
    Rom::new(
        "branch_timing_tests/2.Backward_Branch.nes",
        "f7966e9b86b04b4adb987439a442e926e9cfe6bb71436dd5dd56f41f9eb029a4",
    ),
    Rom::new(
        "branch_timing_tests/3.Forward_Branch.nes",
        "d0fbc6b1899bc948172c45f37a981eb0dade212d7e807cc56efedae93d6f9c9b",
    ),
];

const CPU_DUMMY_READS: &[Rom] = &[Rom::new(
    "cpu_dummy_reads/cpu_dummy_reads.nes",
    "db4f91b80c5fbc123e7dcb420fb7fea9b8a18613edf4de7f3d1e3ed95e3117c9",
)];

const CPU_DUMMY_WRITES: &[Rom] = &[
    Rom::new(
        "cpu_dummy_writes/cpu_dummy_writes_oam.nes",
        "7c1d71a38b2e873d0874add8b823ff39b99151bb29f50096d8021787020c566c",
    ),
    Rom::new(
        "cpu_dummy_writes/cpu_dummy_writes_ppumem.nes",
        "f59ac329f4872277ccbeff9dd595b901d861af8d53e8a43dcca93bb86752a6b3",
    ),
];

const CPU_EXEC_SPACE: &[Rom] = &[
    Rom::new(
        "cpu_exec_space/test_cpu_exec_space_apu.nes",
        "9036b3d64b7f4e0ac7d44ed85eafb4b2f93ffd2ca2ddecc19f1e0d2bec3574fe",
    ),
    Rom::new(
        "cpu_exec_space/test_cpu_exec_space_ppuio.nes",
        "9f7f24d420033e032f5da0e1eb721cce1d843e032b31973acddb0255ef479251",
    ),
];

const CPU_INTERRUPTS_V2: &[Rom] = &[
    Rom::new(
        "cpu_interrupts_v2/rom_singles/1-cli_latency.nes",
        "e402d36118f77dcbbe8ddca90c15fc76a46bcb30b25cb028c383e4a621de5fc0",
    ),
    Rom::new(
        "cpu_interrupts_v2/rom_singles/2-nmi_and_brk.nes",
        "6e6bf6205930afcfebdc213c583df53986a688a8b36f8856b805ef4c1853e6eb",
    ),
    Rom::new(
        "cpu_interrupts_v2/rom_singles/3-nmi_and_irq.nes",
        "3008a9524d174a8aca562ff0361eba81da53e38cf1ebb5125322fe151f14d945",
    ),
    Rom::new(
        "cpu_interrupts_v2/rom_singles/4-irq_and_dma.nes",
        "6d7b4c1947ada64679af56cf0c227286b2408afe1747dfaa4dc7363d57ff87f6",
    ),
    Rom::new(
        "cpu_interrupts_v2/rom_singles/5-branch_delays_irq.nes",
        "f9e10b4a24d8f3cd3e51fb7457c72858aab96a6467fdbbd806d0661c2d32fdc7",
    ),
];

const CPU_RESET: &[Rom] = &[
    Rom::new(
        "cpu_reset/ram_after_reset.nes",
        "f1802a5618aaaa0c4d592caa45b0b13c54082af93fc311bda0c27bceacbc7c7f",
    ),
    Rom::new(
        "cpu_reset/registers.nes",
        "a30f33fb6c9f56012fba38dc85ddc3dccc06bfc0b25fef7711b63f8207279715",
    ),
];

const BLARGG_PPU_TESTS_2005_09_15B: &[Rom] = &[
    Rom::new(
        "blargg_ppu_tests_2005.09.15b/palette_ram.nes",
        "11c1de16c67795b247169819a34b9d4dd46165478d6de19d7cd6e7311e906a80",
    ),
    Rom::new(
        "blargg_ppu_tests_2005.09.15b/sprite_ram.nes",
        "81275795ea64dfe22f05e35ef3316e6cf84eba40fc9538fc637a08bf263a3110",
    ),
    Rom::new(
        "blargg_ppu_tests_2005.09.15b/vbl_clear_time.nes",
        "1a1d3ae8062ce0d4f1f3eafa35bf3c3e5df94fe198e7630a09678a60b03b73a0",
    ),
    Rom::new(
        "blargg_ppu_tests_2005.09.15b/vram_access.nes",
        "a0cde2a3c98d9f62afcba62d4e8f4f4228574ff96ce96fbfdc777e1393c16ee6",
    ),
];

const SPRITE_HIT_TESTS_2005_10_05: &[Rom] = &[
    Rom::new(
        "sprite_hit_tests_2005.10.05/01.basics.nes",
        "51819e8e502bd88fe3b7244198a074dbeef2e848f66c587be04b04f1f0d4bb52",
    ),
    Rom::new(
        "sprite_hit_tests_2005.10.05/02.alignment.nes",
        "125bbb3ce1e67370f1f4559c2ad3221e52a3e98880b9789400292b5f3a8b39e6",
    ),
    Rom::new(
        "sprite_hit_tests_2005.10.05/03.corners.nes",
        "9dd57776bc6267fe6183c5521d67cbe3fccc6662ae545eb2c419949bf39644d3",
    ),
    Rom::new(
        "sprite_hit_tests_2005.10.05/04.flip.nes",
        "5f7142bddb51b7577f93fa22f9f668efebbeea00346d7255089e1863acb9d46a",
    ),
    Rom::new(
        "sprite_hit_tests_2005.10.05/05.left_clip.nes",
        "69b329658c17b953f149c2f0de77eb272089df22c815bd2fd3d6f43206791c13",
    ),
    Rom::new(
        "sprite_hit_tests_2005.10.05/06.right_edge.nes",
        "8e6653fcb869e06873e29e5e4423122ea72ba0bf38f3ba9e39f471420db759a4",
    ),
    Rom::new(
        "sprite_hit_tests_2005.10.05/07.screen_bottom.nes",
        "05849956f80267838c5b6556310266b794078a4300841cbb36339fd141905a0b",
    ),
    Rom::new(
        "sprite_hit_tests_2005.10.05/08.double_height.nes",
        "127fd966b6b32d6d88a53c5f59d7e938827783c9ad056091f119be1c4ab21c71",
    ),
    Rom::new(
        "sprite_hit_tests_2005.10.05/09.timing_basics.nes",
        "311698c717e50150edd0b5fd0016c41de686463205c20efb5630d6adb90859fd",
    ),
    Rom::new(
        "sprite_hit_tests_2005.10.05/10.timing_order.nes",
        "0f36bc07bfe51c416e3cc1a5231053572aa6b15aa60e6d2fd0568be49b6dc2e9",
    ),
    Rom::new(
        "sprite_hit_tests_2005.10.05/11.edge_timing.nes",
        "5a7c121f6e76617be88a0a7035c0e402293be5c685c95b97190a8d70835736ab",
    ),
];

const PPU_VBL_NMI: &[Rom] = &[
    Rom::new(
        "ppu_vbl_nmi/rom_singles/01-vbl_basics.nes",
        "06aea5af4edab4e3141c939cd5ac9936f8758203b25dcaf84ae1a09db49e024a",
    ),
    Rom::new(
        "ppu_vbl_nmi/rom_singles/02-vbl_set_time.nes",
        "dd98856130078844e3aa4bd95a9be8ab501ea84c089f1d8ad49a1b20af4b3a80",
    ),
    Rom::new(
        "ppu_vbl_nmi/rom_singles/03-vbl_clear_time.nes",
        "787fdaa4dd6c5b6df5f4308fb6d55b57e2c2f69bd5ecdf8ad5c69735db4fcc72",
    ),
    Rom::new(
        "ppu_vbl_nmi/rom_singles/04-nmi_control.nes",
        "84722c75b896c47c8642f83220230fe14f0a31e55e26ecb83c400e6a26d91b32",
    ),
    Rom::new(
        "ppu_vbl_nmi/rom_singles/05-nmi_timing.nes",
        "72e515d689d7404ae5779b8c9c4c7b3563a755a94bd44864516f1b03df044482",
    ),
    Rom::new(
        "ppu_vbl_nmi/rom_singles/06-suppression.nes",
        "811dd5997bbf48c2e5687ab06845f17ea76b2be472786596c334137582cc72aa",
    ),
    Rom::new(
        "ppu_vbl_nmi/rom_singles/07-nmi_on_timing.nes",
        "1ed154363660b5775b112ae63ce9bb4e400ebde2afef4d0ac12fc433efda3702",
    ),
    Rom::new(
        "ppu_vbl_nmi/rom_singles/08-nmi_off_timing.nes",
        "1d2a4093091c8e58a7f99d6a3531bbc6346b52cfc59bcb17ca04c1f2376cf2fc",
    ),
    Rom::new(
        "ppu_vbl_nmi/rom_singles/09-even_odd_frames.nes",
        "1ac04283021ddd9294cc74ee709c55e20a350dc4815c15a8a93b3654837e858d",
    ),
    Rom::new(
        "ppu_vbl_nmi/rom_singles/10-even_odd_timing.nes",
        "7217d2d172ce11ad45c4da40c2f22201cf0eb758bc2cd8dd39d2cf0a7d4ca83e",
    ),
];

const SPRITE_OVERFLOW_TESTS: &[Rom] = &[
    Rom::new(
        "sprite_overflow_tests/1.Basics.nes",
        "1a6782f63ccb3a3dd1aa6a24272036c9c3aa232c2d1ff0b21e872741a3ee4fe2",
    ),
    Rom::new(
        "sprite_overflow_tests/2.Details.nes",
        "6405a7ff1042fe7a50d9bfe521e43460a3251799425bd3e1863b29b67e7cd587",
    ),
    Rom::new(
        "sprite_overflow_tests/3.Timing.nes",
        "2252ec8fc35932b408f409ef9b6863edf084aa871fc10ad180b0ac4c2468ef8c",
    ),
    Rom::new(
        "sprite_overflow_tests/4.Obscure.nes",
        "aebf2199344321465ae0d8dcd81f6c528c7f661f31f1814711365b4e573a8263",
    ),
    Rom::new(
        "sprite_overflow_tests/5.Emulator.nes",
        "cf994454219696de82794f0b84f2bd63458444d12a1171c85bba8697ab94acb4",
    ),
];

const OAM_READ: &[Rom] = &[Rom::new(
    "oam_read/oam_read.nes",
    "f298973dabeb61ca35007445f7a615f77e87703c958c870986af83b1aabde926",
)];

const OAM_STRESS: &[Rom] = &[Rom::new(
    "oam_stress/oam_stress.nes",
    "95882d72a7acabe928fd277e3b3e0372f21ef3d41e36d7d8fb17fc017a356f70",
)];

const PPU_OPEN_BUS: &[Rom] = &[Rom::new(
    "ppu_open_bus/ppu_open_bus.nes",
    "d4208a3ff6340532dd0fced7f9d408d5b6585853a0ddc9c1f64ee1722ef08e67",
)];

const PPU_READ_BUFFER: &[Rom] = &[Rom::new(
    "ppu_read_buffer/test_ppu_read_buffer.nes",
    "230a52fc557c098eba163801d1b6bbf9f57fe8c5ff79a3f968c804dedb1290ba",
)];

const APU_TEST: &[Rom] = &[
    Rom::new(
        "apu_test/rom_singles/1-len_ctr.nes",
        "aacf86c1d773badd11392e54506a43a06a3dd0b67a4c255909d1daf770a4a1e2",
    ),
    Rom::new(
        "apu_test/rom_singles/2-len_table.nes",
        "c002ff1483b4dfb36a6eb004d49739cd58a2dff16e0bac167d5a7c12235caeeb",
    ),
    Rom::new(
        "apu_test/rom_singles/3-irq_flag.nes",
        "dd888551665937391a2d691b1f96d1858316dbfce4951306146e9e396367f079",
    ),
    Rom::new(
        "apu_test/rom_singles/4-jitter.nes",
        "bff573d72d0f134fe307f0bb8b968b8d2ffdb85e8aadad9c152839068d6db32a",
    ),
    Rom::new(
        "apu_test/rom_singles/5-len_timing.nes",
        "4d88f8cc0b21303dc151af4d0f4169d79284634a73082d7ea1ae5cfafedd1e46",
    ),
    Rom::new(
        "apu_test/rom_singles/6-irq_flag_timing.nes",
        "fc1daff82dd1a49c7c1242392ffbf1c6f44fb70156868582117f2a844cc4dffd",
    ),
    Rom::new(
        "apu_test/rom_singles/7-dmc_basics.nes",
        "547324867ee0ba2aa11401001d8d1288530aa4e0ecaaac1667ce79980a388ec1",
    ),
    Rom::new(
        "apu_test/rom_singles/8-dmc_rates.nes",
        "5d9a79a505b37fa277cacc95a362f7e2a56e59ace7a698213d78432cc06a8867",
    ),
];

const BLARGG_APU_2005_07_30: &[Rom] = &[
    Rom::new(
        "blargg_apu_2005.07.30/01.len_ctr.nes",
        "e1e3a29ab5369ab84a6f5f2f426c64bde86b9a1d26a906739d43fbf624bb8829",
    ),
    Rom::new(
        "blargg_apu_2005.07.30/02.len_table.nes",
        "63cc6a57fae3da5e30df9520d02b723c5b93789e8a6eef6793f876345b245b51",
    ),
    Rom::new(
        "blargg_apu_2005.07.30/03.irq_flag.nes",
        "6f71c7e3de4b6c00da92c20a86c1c2095196a55dc201ee3286004ecf33a08c2f",
    ),
    Rom::new(
        "blargg_apu_2005.07.30/04.clock_jitter.nes",
        "46fa69b26fe8c24dc1d0b5908f90ab0141972eeb607bd563d28f53d6f4543fe6",
    ),
    Rom::new(
        "blargg_apu_2005.07.30/05.len_timing_mode0.nes",
        "606802d6849ccfcf74e907a8512c03a50d443752d1f616e62a242a1fa7eca0ff",
    ),
    Rom::new(
        "blargg_apu_2005.07.30/06.len_timing_mode1.nes",
        "0f34e26d56ad235d8d6d63565ed4728fbd0b9b8590a4fd4048eaf64283b429d4",
    ),
    Rom::new(
        "blargg_apu_2005.07.30/07.irq_flag_timing.nes",
        "851c9698941d51da34b4bfbc9644aa08ee41b39c6c814cc9b8412c204ea68085",
    ),
    Rom::new(
        "blargg_apu_2005.07.30/08.irq_timing.nes",
        "0a20a2b9ca9a8e78d65b500b161294c889399f0ff048edd104b07b15255946ca",
    ),
    Rom::new(
        "blargg_apu_2005.07.30/09.reset_timing.nes",
        "bb04f8328a51abb2d17e6e5362b8375f3cbfbf0641733d068b22f23e7dc588e6",
    ),
    Rom::new(
        "blargg_apu_2005.07.30/10.len_halt_timing.nes",
        "cbdaa9a5cf9c19ba2360d3349a47922eec25a3e610374d963c422f2b67c57ac9",
    ),
    Rom::new(
        "blargg_apu_2005.07.30/11.len_reload_timing.nes",
        "40e633285a4a8710780bfd80d346dee62406f4be161eb75615f469cd9e84e132",
    ),
];

const APU_RESET: &[Rom] = &[
    Rom::new(
        "apu_reset/4015_cleared.nes",
        "ef83bc2831f0ddb9e563ac5cbcfa21b129f092911ef42adabae7d47b3e990d95",
    ),
    Rom::new(
        "apu_reset/4017_timing.nes",
        "0e6072c6dcee98fb73dc7f3af2e48face78be300e8510515ed48dc75d15c1f13",
    ),
    Rom::new(
        "apu_reset/4017_written.nes",
        "022bd3b45a733179d9a0a9bf0311d09ca81419d7e7434e6f559e42650b39616b",
    ),
    Rom::new(
        "apu_reset/irq_flag_cleared.nes",
        "e2435b213bf21065b7c9c645359500c1c860a7395d12d051232ab14dad1b0bb5",
    ),
    Rom::new(
        "apu_reset/len_ctrs_enabled.nes",
        "e05546cbfaa1414d9193b0212084b324ea6b13130af5f171a34c9e574f5ac373",
    ),
    Rom::new(
        "apu_reset/works_immediately.nes",
        "c750113762ee375319b1bfbf65c457875dbb194649d7e7b3594fba38eb8eefa1",
    ),
];

const DMC_DMA_DURING_READ4: &[Rom] = &[
    Rom::new("dmc_dma_during_read4/dma_2007_read.nes", "a2e0fa3f6f155cbe0b8c9517b2f6a57f1fd68f13711c11d6d2fe5676c522d7b2")
        // Two or three extra reads, depending on how the CPU and PPU powered up.
        .reporting(Protocol::ScreenCrc(&["159A7A8F", "5E3DF9C4"])),
    Rom::new(
        "dmc_dma_during_read4/dma_2007_write.nes",
        "54c75d491c685fb4cfff281bcf3e199a41e95f6c523e2b0607d67ba039f19f84",
    ),
    Rom::new(
        "dmc_dma_during_read4/dma_4016_read.nes",
        "c6af72e11c197b449129921a9992db2351d9121bb593b3d0ab71895b646b0ebe",
    ),
    Rom::new("dmc_dma_during_read4/double_2007_read.nes", "779e6e7db863a7405a3dda8723b8517a23d271e78ce4802970fb0a7d3039ce6b")
        // Its readme lists the outputs each CPU-PPU alignment gives.
        .reporting(Protocol::ScreenCrc(&["85CFD627", "F018C287", "440EF923", "E52F41A5"])),
    Rom::new(
        "dmc_dma_during_read4/read_write_2007.nes",
        "bc5281ca3f12a6d0ac9fe1a5e727ecc3cac5fc6a47f45ac130d644f0dbd522cf",
    ),
];

const SPRDMA_AND_DMC_DMA: &[Rom] = &[
    Rom::new(
        "sprdma_and_dmc_dma/sprdma_and_dmc_dma.nes",
        "db3199bc1b0bdc07a316b3ab999d8fd8bb361456d2154e364c132cb06a26a10f",
    ),
    Rom::new(
        "sprdma_and_dmc_dma/sprdma_and_dmc_dma_512.nes",
        "3789f5134b0561b4344e3f4ce08b4d2a416f67435e083917a80d87fdb9d3583c",
    ),
];

const READ_JOY3: &[Rom] = &[Rom::new(
    "read_joy3/thorough_test.nes",
    "e59de3d542043acd1dbca1e499ea9987b581f8be168ba88603e6e90826f87cf9",
)];

const MMC3_TEST_2: &[Rom] = &[
    Rom::new(
        "mmc3_test_2/rom_singles/1-clocking.nes",
        "b06d8a97f0ca672be92c841d6af7d1e650696e86e9cc0cf6eeb90d67a6ab499b",
    ),
    Rom::new(
        "mmc3_test_2/rom_singles/2-details.nes",
        "e7af16c764b119e60effb7b1cfeec3dd8e2e657041283693cdbbeedb4081f1e3",
    ),
    Rom::new(
        "mmc3_test_2/rom_singles/3-A12_clocking.nes",
        "b375f15b9f9d372c8084b9c50928be9e41a3ac48be831ce82d203c18891433ad",
    ),
    Rom::new(
        "mmc3_test_2/rom_singles/4-scanline_timing.nes",
        "14a220b9d1272acc7a820ab38e9762a7cdf2d54c65e753be87f23dfcaf1bb845",
    ),
    Rom::new(
        "mmc3_test_2/rom_singles/5-MMC3.nes",
        "e0824123d60b83868dac1189b28250f8e10376a01be468a5a74aa59937cb32ca",
    ),
];

/// Every suite, in the order the scoreboard lists them.
pub const SUITES: &[Suite] = &[
    Suite {
        id: "accuracycoin",
        title: "AccuracyCoin",
        author: "100thCoin (Chris Siebert)",
        source: "https://github.com/100thCoin/AccuracyCoin",
        about: "147 tests of the CPU, PPU, APU and DMA in one ROM, from bus quirks to sprite evaluation's corners.",
        area: Area::Cpu,
        kind: Kind::AccuracyCoin,
    },
    Suite {
        id: "nestest",
        title: "nestest",
        author: "kevtris",
        source: collection!("other"),
        about: "Every opcode, official then unofficial, checked against a golden log after each instruction.",
        area: Area::Cpu,
        kind: Kind::Nestest,
    },
    Suite {
        id: "single-step",
        title: "SingleStepTests nes6502",
        author: "Tom Harte and contributors",
        source: "https://github.com/SingleStepTests/65x02/tree/main/nes6502",
        about: "10,000 random cases per opcode, each checking every bus cycle, the registers and memory.",
        area: Area::Cpu,
        kind: Kind::SingleStep,
    },
    Suite {
        id: "instr_test-v5",
        title: "instr_test v5",
        author: "blargg (Shay Green)",
        source: collection!("instr_test-v5"),
        about: "Every instruction's results and flags, by addressing mode.",
        area: Area::Cpu,
        kind: Kind::Roms(Protocol::Status6000, INSTR_TEST_V5),
    },
    Suite {
        id: "instr_misc",
        title: "instr_misc",
        author: "blargg (Shay Green)",
        source: collection!("instr_misc"),
        about: "Address wrapping and the dummy reads instructions make.",
        area: Area::Cpu,
        kind: Kind::Roms(Protocol::Status6000, INSTR_MISC),
    },
    Suite {
        id: "instr_timing",
        title: "instr_timing",
        author: "blargg (Shay Green)",
        source: collection!("instr_timing"),
        about: "How many cycles each instruction and branch takes.",
        area: Area::Cpu,
        kind: Kind::Roms(Protocol::Status6000, INSTR_TIMING),
    },
    Suite {
        id: "cpu_timing_test6",
        title: "cpu_timing_test6",
        author: "blargg (Shay Green)",
        source: collection!("cpu_timing_test6"),
        about: "Instruction timing, page crossings included, timed against the PPU.",
        area: Area::Cpu,
        kind: Kind::Roms(Protocol::Screen, CPU_TIMING_TEST6),
    },
    Suite {
        id: "branch_timing_tests",
        title: "branch_timing_tests",
        author: "blargg (Shay Green)",
        source: collection!("branch_timing_tests"),
        about: "Branch timing, taken and not, across pages.",
        area: Area::Cpu,
        kind: Kind::Roms(Protocol::ZeroPage(0xF8), BRANCH_TIMING_TESTS),
    },
    Suite {
        id: "cpu_dummy_reads",
        title: "cpu_dummy_reads",
        author: "blargg (Shay Green)",
        source: collection!("cpu_dummy_reads"),
        about: "The extra reads indexed instructions make, seen through PPU registers.",
        area: Area::Cpu,
        kind: Kind::Roms(Protocol::Screen, CPU_DUMMY_READS),
    },
    Suite {
        id: "cpu_dummy_writes",
        title: "cpu_dummy_writes",
        author: "Joel Yliluoma (Bisqwit)",
        source: collection!("cpu_dummy_writes"),
        about: "The extra writes read-modify-write instructions make.",
        area: Area::Cpu,
        kind: Kind::Roms(Protocol::Status6000, CPU_DUMMY_WRITES),
    },
    Suite {
        id: "cpu_exec_space",
        title: "cpu_exec_space",
        author: "Joel Yliluoma (Bisqwit)",
        source: collection!("cpu_exec_space"),
        about: "Running code from anywhere the CPU can address, I/O registers included.",
        area: Area::Cpu,
        kind: Kind::Roms(Protocol::Status6000, CPU_EXEC_SPACE),
    },
    Suite {
        id: "cpu_interrupts_v2",
        title: "cpu_interrupts_v2",
        author: "blargg (Shay Green)",
        source: collection!("cpu_interrupts_v2"),
        about: "Interrupt latency, and NMI and IRQ arriving during BRK, other interrupts and DMA.",
        area: Area::Cpu,
        kind: Kind::Roms(Protocol::Status6000, CPU_INTERRUPTS_V2),
    },
    Suite {
        id: "cpu_reset",
        title: "cpu_reset",
        author: "blargg (Shay Green)",
        source: collection!("cpu_reset"),
        about: "What the reset button does to RAM and the registers.",
        area: Area::Cpu,
        kind: Kind::Roms(Protocol::Status6000, CPU_RESET),
    },
    Suite {
        id: "blargg_ppu_tests",
        title: "blargg_ppu_tests",
        author: "blargg (Shay Green)",
        source: collection!("blargg_ppu_tests_2005.09.15b"),
        about: "Palette RAM, sprite RAM, VRAM access and when vblank clears.",
        area: Area::Ppu,
        kind: Kind::Roms(Protocol::ZeroPage(0xF0), BLARGG_PPU_TESTS_2005_09_15B),
    },
    Suite {
        id: "sprite_hit_tests",
        title: "sprite_hit_tests",
        author: "blargg (Shay Green)",
        source: collection!("sprite_hit_tests_2005.10.05"),
        about: "Sprite 0 hit: where it happens, flipping, clipping and its timing to the dot.",
        area: Area::Ppu,
        kind: Kind::Roms(Protocol::ZeroPage(0xF8), SPRITE_HIT_TESTS_2005_10_05),
    },
    Suite {
        id: "ppu_vbl_nmi",
        title: "ppu_vbl_nmi",
        author: "blargg (Shay Green)",
        source: collection!("ppu_vbl_nmi"),
        about: "The vblank flag and NMI to the PPU dot, and the odd frame's skipped dot.",
        area: Area::Ppu,
        kind: Kind::Roms(Protocol::Status6000, PPU_VBL_NMI),
    },
    Suite {
        id: "sprite_overflow_tests",
        title: "sprite_overflow_tests",
        author: "blargg (Shay Green)",
        source: collection!("sprite_overflow_tests"),
        about: "The sprite overflow flag, its timing and the hardware bug in how it is found.",
        area: Area::Ppu,
        kind: Kind::Roms(Protocol::ZeroPage(0xF8), SPRITE_OVERFLOW_TESTS),
    },
    Suite {
        id: "oam_read",
        title: "oam_read",
        author: "blargg (Shay Green)",
        source: collection!("oam_read"),
        about: "Reading sprite memory back through $2004.",
        area: Area::Ppu,
        kind: Kind::Roms(Protocol::Status6000, OAM_READ),
    },
    Suite {
        id: "oam_stress",
        title: "oam_stress",
        author: "blargg (Shay Green)",
        source: collection!("oam_stress"),
        about: "Sprite memory under random reads and writes.",
        area: Area::Ppu,
        kind: Kind::Roms(Protocol::Status6000, OAM_STRESS),
    },
    Suite {
        id: "ppu_open_bus",
        title: "ppu_open_bus",
        author: "blargg (Shay Green)",
        source: collection!("ppu_open_bus"),
        about: "What the PPU's registers return for bits they do not drive, and how it fades.",
        area: Area::Ppu,
        kind: Kind::Roms(Protocol::Status6000, PPU_OPEN_BUS),
    },
    Suite {
        id: "ppu_read_buffer",
        title: "test_ppu_read_buffer",
        author: "Joel Yliluoma (Bisqwit)",
        source: collection!("ppu_read_buffer"),
        about: "The $2007 read buffer, through every way of reaching it.",
        area: Area::Ppu,
        kind: Kind::Roms(Protocol::Status6000, PPU_READ_BUFFER),
    },
    Suite {
        id: "apu_test",
        title: "apu_test",
        author: "blargg (Shay Green)",
        source: collection!("apu_test"),
        about: "Length counters, the frame counter's interrupt and the DMC.",
        area: Area::Apu,
        kind: Kind::Roms(Protocol::Status6000, APU_TEST),
    },
    Suite {
        id: "blargg_apu_2005",
        title: "blargg_apu_2005",
        author: "blargg (Shay Green)",
        source: collection!("blargg_apu_2005.07.30"),
        about: "The frame counter timed to the cycle, and its state at power-up.",
        area: Area::Apu,
        kind: Kind::Roms(Protocol::ZeroPage(0xF0), BLARGG_APU_2005_07_30),
    },
    Suite {
        id: "apu_reset",
        title: "apu_reset",
        author: "blargg (Shay Green)",
        source: collection!("apu_reset"),
        about: "What the reset button does to the APU.",
        area: Area::Apu,
        kind: Kind::Roms(Protocol::Status6000, APU_RESET),
    },
    Suite {
        id: "dmc_dma_during_read4",
        title: "dmc_dma_during_read4",
        author: "blargg (Shay Green)",
        source: collection!("dmc_dma_during_read4"),
        about: "Sample DMA landing on register reads and writes.",
        area: Area::Dma,
        kind: Kind::Roms(Protocol::Screen, DMC_DMA_DURING_READ4),
    },
    Suite {
        id: "sprdma_and_dmc_dma",
        title: "sprdma_and_dmc_dma",
        author: "blargg (Shay Green)",
        source: collection!("sprdma_and_dmc_dma"),
        about: "Sample DMA during sprite DMA.",
        area: Area::Dma,
        kind: Kind::Roms(Protocol::Screen, SPRDMA_AND_DMC_DMA),
    },
    Suite {
        id: "read_joy3",
        title: "read_joy3",
        author: "blargg (Shay Green)",
        source: collection!("read_joy3"),
        about: "Reading the controller while sample DMA can corrupt a read, at every timing.",
        area: Area::Dma,
        kind: Kind::Roms(Protocol::Screen, READ_JOY3),
    },
    Suite {
        id: "mmc3_test_2",
        title: "mmc3_test_2",
        author: "blargg (Shay Green)",
        source: collection!("mmc3_test_2"),
        about: "The MMC3's scanline counter and IRQ, down to the PPU dot.",
        area: Area::Cartridge,
        kind: Kind::Roms(Protocol::Status6000, MMC3_TEST_2),
    },
    Suite {
        id: "holy-mapperel",
        title: "Holy Mapperel",
        author: "Damian Yerrick",
        source: "https://github.com/pinobatch/holy-mapperel",
        about: "Each board's mirroring, ROM and RAM sizes, every bank of every window and its IRQ.",
        area: Area::Cartridge,
        kind: Kind::HolyMapperel,
    },
];

/// Tests that no emulator can pass without failing another: the consoles the
/// two were written on behave differently. They still run and their results
/// are kept, but they are not scored.
pub const CONFLICTS: &[Conflict] = &[
    Conflict {
        suite: "instr_test-v5",
        test: "03-immediate",
        with: "SingleStepTests nes6502 › $AB *LAX #imm",
        reason: "`ATX #n` (opcode `$AB`, also called `LAX #imm` or `LXA`) ORs A with a \
                 \"magic\" constant before ANDing it with the operand, and that constant \
                 differs from one CPU to another, even with its temperature. \
                 SingleStepTests recorded `$EE` from a real console, in 10,000 cases, and \
                 the core uses it; this test was written on a CPU whose constant was \
                 different. No one constant passes both.",
    },
    Conflict {
        suite: "sprite_overflow_tests",
        test: "5.Emulator",
        with: "AccuracyCoin › Sprite Evaluation › OAM Corruption",
        reason: "Switching rendering off in the middle of a line and on again corrupts a \
                 row of sprite memory on the PPUs that AccuracyCoin and NESdev's errata \
                 describe, and AccuracyCoin checks it. Check #3 of this test switches \
                 rendering off at line 126, dot 17, which on those PPUs overwrites sprites \
                 16 and 17, two of the sprites it then waits on to overflow. NESdev says \
                 the corruption depends on the PPU's revision and on how the CPU and PPU \
                 line up at power-on, so the console this test was written on in 2005 \
                 evidently did not show it.",
    },
];

/// The collection's ROMs that are not scored.
pub const EXCLUDED: &[Exclusion] = &[
    Exclusion {
        reason: "Demos and visual tests: a person has to look at the picture",
        roms: &[
            "other",
            "240pee",
            "MMC1_A12",
            "blargg_litewall",
            "full_palette",
            "m22chrbankingtest",
            "nes15-1.0.0",
            "nmi_sync",
            "nrom368",
            "ny2011",
            "scanline",
            "scanline-a1",
            "scrolltest",
            "spritecans-2011",
            "stars_se",
            "stomper",
            "stress",
            "tutor",
            "tvpassfail",
            "window5",
            "dpcmletterbox",
            "read_joy3/count_errors.nes",
            "read_joy3/count_errors_fast.nes",
        ],
    },
    Exclusion {
        reason: "Sound tests: a person has to listen",
        roms: &["apu_mixer", "volume_tests", "soundtest", "dmc_tests"],
    },
    Exclusion {
        reason: "A person has to hold the controller, the paddle or the Zapper",
        roms: &["read_joy3/test_buttons.nes", "PaddleTest3", "vaus-test"],
    },
    Exclusion {
        reason: "For PAL consoles; this one is NTSC",
        roms: &["pal_apu_tests"],
    },
    Exclusion {
        reason: "Chips that differ between consoles, or variants not modelled here",
        roms: &[
            "blargg_ppu_tests_2005.09.15b/power_up_palette.nes",
            "mmc3_test_2/rom_singles/6-MMC3_alt.nes",
        ],
    },
    Exclusion {
        reason: "For boards not emulated yet, and with no result a program can read",
        roms: &["mmc5test", "mmc5test_v2", "exram"],
    },
    Exclusion {
        reason: "Earlier versions, or all-in-one builds, of tests scored here",
        roms: &[
            "instr_test-v3",
            "nes_instr_test",
            "blargg_nes_cpu_test5",
            "mmc3_test",
            "mmc3_irq_tests",
            "vbl_nmi_timing",
            "instr_test-v5/all_instrs.nes",
            "instr_test-v5/official_only.nes",
            "instr_misc/instr_misc.nes",
            "instr_timing/instr_timing.nes",
            "cpu_interrupts_v2/cpu_interrupts.nes",
            "ppu_vbl_nmi/ppu_vbl_nmi.nes",
            "apu_test/apu_test.nes",
        ],
    },
];

/// Every file the suites read that is fetched file by file: the
/// collection's ROMs, nestest and AccuracyCoin. Holy Mapperel comes as one
/// archive, and SingleStepTests as a file per opcode that runs.
#[must_use]
pub fn data_files() -> Vec<DataFile> {
    let collection = |path: &str, sha256| DataFile {
        url: format!(
            "https://raw.githubusercontent.com/christopherpow/nes-test-roms/{NES_TEST_ROMS_COMMIT}/{path}"
        ),
        path: path.to_owned(),
        sha256,
    };
    let roms = SUITES.iter().flat_map(|suite| match suite.kind {
        Kind::Roms(_, roms) => roms,
        _ => &[],
    });
    roms.map(|rom| collection(rom.path, rom.sha256))
        .chain([
            collection(NESTEST_ROM, NESTEST_ROM_SHA256),
            collection(NESTEST_LOG, NESTEST_LOG_SHA256),
            DataFile {
                url: format!(
                    "https://raw.githubusercontent.com/100thCoin/AccuracyCoin/{ACCURACY_COIN_COMMIT}/AccuracyCoin.nes"
                ),
                path: ACCURACY_COIN_ROM.to_owned(),
                sha256: ACCURACY_COIN_SHA256,
            },
        ])
        .collect()
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;

    use super::*;

    #[test]
    fn suite_ids_are_unique() {
        let ids: HashSet<_> = SUITES.iter().map(|suite| suite.id).collect();
        assert_eq!(ids.len(), SUITES.len());
    }

    #[test]
    fn every_file_is_fetched_once_with_a_hash() {
        let files = data_files();
        let paths: HashSet<_> = files.iter().map(|file| &file.path).collect();
        assert_eq!(paths.len(), files.len());
        assert!(files.iter().all(|file| {
            file.sha256.len() == 64 && file.sha256.bytes().all(|byte| byte.is_ascii_hexdigit())
        }));
    }

    #[test]
    fn no_scored_rom_is_also_excluded() {
        let excluded: Vec<_> = EXCLUDED
            .iter()
            .flat_map(|exclusion| exclusion.roms)
            .collect();
        // nestest is scored from `other`, whose other ROMs are demos.
        let scored = data_files()
            .into_iter()
            .filter(|file| ![NESTEST_ROM, NESTEST_LOG].contains(&file.path.as_str()));
        for file in scored {
            assert!(
                !excluded
                    .iter()
                    .any(|&&rom| file.path == rom || file.path.starts_with(&format!("{rom}/"))),
                "{} is both scored and excluded",
                file.path
            );
        }
    }

    #[test]
    fn roms_are_named_by_file() {
        assert_eq!(INSTR_TEST_V5[0].name(), "01-basics");
    }
}
