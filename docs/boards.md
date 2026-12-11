# Cartridge boards

<!-- Written by `pnpm vitest -u src/boards` (in web/) from the Board Library's entries (web/src/boards/) and the boards the core runs. Do not edit it by hand. -->

An NES cartridge is a circuit board, not just a ROM. The console can only see 32 KiB of program and 8 KiB of graphics at once, so bigger games carry banking hardware that swaps pieces in and out: a few off-the-shelf logic chips, or a custom mapper chip that can also count scanlines, add RAM or make sound. An emulator has to model each board's hardware; ROM files name it by an iNES mapper number.

The emulator runs **22 of the 35 boards** listed here (iNES mappers 0, 1, 2, 3, 4, 7, 9, 10, 11, 13, 28, 34, 66, 69, 71, 78, 79, 118, 119, 180, 206). Each board links to its page on the NESdev wiki. How well each one is emulated is on the [conformance scoreboard](conformance.md), where Holy Mapperel checks every size and bank of most of them.

## By maker

| Made by | Boards | Emulated |
|---|--:|--:|
| Nintendo's discrete-logic boards | 8 | 8 |
| Nintendo's mapper chips | 8 | 6 |
| Famicom licensees' boards | 13 | 3 |
| Tengen | 1 | 0 |
| Unlicensed boards | 4 | 4 |
| Homebrew | 1 | 1 |

## Nintendo's discrete-logic boards

| Emulated | Board | Also called | Mapper | Made by | Year | Region | Banking | On the board |
|:-:|---|---|---|---|--:|---|---|---|
| ✅ | [NROM](https://www.nesdev.org/wiki/NROM) | NROM-128, NROM-256, HROM, RROM, RTROM, SROM, STROM | 0 | Nintendo | 1983 | Worldwide | none | fixed mirroring |
| ✅ | [UxROM](https://www.nesdev.org/wiki/UxROM) | UNROM, UOROM, HVC-UNROM, NES-UNROM, NES-UOROM | 2 | Nintendo | 1986 | Worldwide | 74HC161 + 74HC32 | CHR RAM, fixed mirroring |
| ✅ | [UNROM with 74HC08 (Crazy Climber)](https://www.nesdev.org/wiki/INES_Mapper_180) | UNROM-180, iNES mapper 180 | 180 | Nichibutsu | 1986 | Japan | 74HC161 + 74HC08 | CHR RAM, fixed mirroring |
| ✅ | [CNROM](https://www.nesdev.org/wiki/CNROM) | NES-CNROM, HVC-CNROM | 3 | Nintendo, Bandai, Konami and others | 1985 | Worldwide | 74HC161 | fixed mirroring |
| ✅ | [AxROM](https://www.nesdev.org/wiki/AxROM) | ANROM, AN1ROM, AMROM, AOROM, NES-ANROM, NES-AOROM | 7 | Nintendo | 1987 | Worldwide | 74HC161 | CHR RAM, single screen |
| ✅ | [GxROM](https://www.nesdev.org/wiki/GxROM) | GNROM, MHROM, NES-GNROM, NES-MHROM | 66 | Nintendo | 1986 | Worldwide | 74HC161 | fixed mirroring |
| ✅ | [BNROM](https://www.nesdev.org/wiki/BNROM) | NES-BNROM, Irem I-IM, BxROM | 34 | Irem and Nintendo | 1986 | Worldwide | 74HC161 | CHR RAM, fixed mirroring |
| ✅ | [CPROM](https://www.nesdev.org/wiki/CPROM) | NES-CPROM | 13 | Nintendo | 1991 | North America | 74HC161 | CHR RAM, fixed mirroring |

## Nintendo's mapper chips

| Emulated | Board | Also called | Mapper | Made by | Year | Region | Banking | On the board |
|:-:|---|---|---|---|--:|---|---|---|
| ✅ | [MMC1 (SxROM)](https://www.nesdev.org/wiki/MMC1) | SxROM, SNROM, SLROM, SKROM, SGROM, SEROM, SOROM, SUROM, SXROM, SZROM, MMC1A, MMC1B | 1, 155 | Nintendo | 1987 | Worldwide | MMC1 | battery-backed RAM, CHR RAM, switchable mirroring |
| ✅ | [MMC2 (PxROM)](https://www.nesdev.org/wiki/MMC2) | PxROM, PNROM, PEEOROM, MMC2-L | 9 | Nintendo | 1987 | Worldwide | MMC2 | switchable mirroring |
| ✅ | [MMC3 (TxROM)](https://www.nesdev.org/wiki/MMC3) | TxROM, TLROM, TKROM, TSROM, TGROM, TNROM, TEROM, TFROM, TBROM, TR1ROM, TVROM, MMC3A, MMC3B, MMC3C | 4 | Nintendo | 1988 | Worldwide | MMC3 | battery-backed RAM, IRQ, switchable mirroring |
| ✅ | [TxSROM (TLSROM, TKSROM)](https://www.nesdev.org/wiki/INES_Mapper_118) | TLSROM, TKSROM | 118 | Nintendo |  | Worldwide | MMC3 | IRQ, mirroring per 1 KiB |
| ✅ | [TQROM](https://www.nesdev.org/wiki/INES_Mapper_119) | NES-TQROM | 119 | Nintendo | 1990 | North America | MMC3 | CHR RAM, IRQ, switchable mirroring |
| ✅ | [MMC4 (FxROM)](https://www.nesdev.org/wiki/MMC4) | FxROM, FJROM, FKROM | 10 | Nintendo | 1988 | Japan | MMC4 | battery-backed RAM, switchable mirroring |
|  | [MMC5 (ExROM)](https://www.nesdev.org/wiki/MMC5) | ExROM, EKROM, ELROM, ETROM, EWROM, MMC5A | 5 | Nintendo | 1990 | Worldwide | MMC5 | battery-backed RAM, IRQ, extra sound, switchable mirroring |
|  | [MMC6 (HKROM)](https://www.nesdev.org/wiki/MMC6) | HKROM, NES-HKROM, MMC6B | 4 | Nintendo | 1990 | North America | MMC6 | IRQ, switchable mirroring |

## Famicom licensees' boards

| Emulated | Board | Also called | Mapper | Made by | Year | Region | Banking | On the board |
|:-:|---|---|---|---|--:|---|---|---|
| ✅ | [Mapper 78 (Holy Diver and Cosmo Carrier)](https://www.nesdev.org/wiki/INES_Mapper_078) | iNES mapper 78, submapper 1 (Cosmo Carrier), submapper 3 (Holy Diver) | 78 | Jaleco (Cosmo Carrier) and Irem (Holy Diver) | 1987 | Japan | 2 × 74HC161 + 74HC32 | switchable mirroring |
|  | [Irem G-101](https://www.nesdev.org/wiki/INES_Mapper_032) | G-101, iNES mapper 32 | 32 | Irem |  | Japan | Irem G-101 | switchable mirroring |
| ✅ | [Namco 108 (DxROM)](https://www.nesdev.org/wiki/INES_Mapper_206) | DxROM, DEROM, DE1ROM, DRROM, Namco 109, Namco 118, Namco 119, Tengen MIMIC-1, Namcot 34xx | 206, 76, 88, 95, 154 | Namco |  | Worldwide | Namco 108 | fixed mirroring |
|  | [Namco 163](https://www.nesdev.org/wiki/INES_Mapper_019) | Namco 129, Namco 160, Namcot 163, Namco 106 (old misnomer) | 19 | Namco |  | Japan | Namco 163 | battery-backed RAM, IRQ, extra sound, mirroring per 1 KiB |
| ✅ | [Sunsoft FME-7 / 5A / 5B](https://www.nesdev.org/wiki/Sunsoft_FME-7) | FME-7, Sunsoft 5A, Sunsoft 5B, JLROM, JSROM, NES-BTR | 69 | Sunsoft |  | Worldwide | FME-7 / 5A / 5B | battery-backed RAM, IRQ, extra sound, switchable mirroring |
|  | [Sunsoft-4](https://www.nesdev.org/wiki/INES_Mapper_068) | Sunsoft 4 | 68 | Sunsoft |  | Japan | Sunsoft-4 | work RAM, switchable mirroring |
|  | [Konami VRC1](https://www.nesdev.org/wiki/VRC1) | VRC-1, JF-20, JF-22, 302114A, 350459, 4036 | 75 | Konami |  | Japan | VRC1 | switchable mirroring |
|  | [Konami VRC2 and VRC4](https://www.nesdev.org/wiki/VRC2_and_VRC4) | VRC2, VRC4, VRC2a, VRC2b, VRC2c, VRC4a, VRC4b, VRC4c, VRC4d, VRC4e | 21, 22, 23, 25 | Konami |  | Japan | VRC2 / VRC4 | work RAM, IRQ, switchable mirroring |
|  | [Konami VRC6](https://www.nesdev.org/wiki/VRC6) | VRC VI, VRC6a, VRC6b, 053328, 053329, 053330, 351951, 351949A | 24, 26 | Konami | 1989 | Japan | VRC6 | work RAM, IRQ, extra sound, switchable mirroring |
|  | [Konami VRC7](https://www.nesdev.org/wiki/VRC7) | VRC VII, 053982, VRC7a, VRC7b, 352402, 353429 | 85 | Konami |  | Japan | VRC7 | work RAM, IRQ, extra sound, switchable mirroring |
|  | [Bandai FCG](https://www.nesdev.org/wiki/Bandai_FCG_board) | FCG-1, FCG-2, LZ93D50, BA-JUMP2, Datach Joint ROM System | 16, 153, 157, 159 | Bandai |  | Japan | FCG-1 / FCG-2 / LZ93D50 | work RAM, IRQ, switchable mirroring |
|  | [Jaleco SS88006](https://www.nesdev.org/wiki/INES_Mapper_018) | SS 88006, JF-23, JF-24, JF-25, JF-27, JF-29, JF-37, JF-40 | 18 | Jaleco |  | Japan | SS 88006 | work RAM, IRQ, extra sound, switchable mirroring |
|  | [Taito TC0190 / TC0690](https://www.nesdev.org/wiki/INES_Mapper_033) | TC0190FMC, TC0350FMR, TC0690FMI, TC0190FMC+PAL16R4 | 33, 48 | Taito | 1988 | Japan | TC0190 | IRQ, switchable mirroring |

## Tengen

| Emulated | Board | Also called | Mapper | Made by | Year | Region | Banking | On the board |
|:-:|---|---|---|---|--:|---|---|---|
|  | [Tengen RAMBO-1](https://www.nesdev.org/wiki/RAMBO-1) | 800032, 337006, TENGEN-800032 | 64, 158 | Tengen (Atari Games) | 1989 | North America | RAMBO-1 | IRQ, switchable mirroring |

## Unlicensed boards

| Emulated | Board | Also called | Mapper | Made by | Year | Region | Banking | On the board |
|:-:|---|---|---|---|--:|---|---|---|
| ✅ | [Color Dreams](https://www.nesdev.org/wiki/Color_Dreams) | COLORDREAMS, COLORDREAMS-74*377 | 11 | Color Dreams | 1989 | North America | 74LS377 | fixed mirroring |
| ✅ | [Camerica BF909x](https://www.nesdev.org/wiki/INES_Mapper_071) | BF9093, BF9096, BF9097, CAMERICA-BF9093 | 71, 232 | Camerica / Codemasters |  | North America | BF9093 | CHR RAM, fixed mirroring |
| ✅ | [NINA-001](https://www.nesdev.org/wiki/INES_Mapper_034) | NINA-002, AVE-NINA-01 | 34 | American Video Entertainment |  | North America | 74HCT173 / 74LS74 | work RAM, fixed mirroring |
| ✅ | [NINA-03 / NINA-06](https://www.nesdev.org/wiki/NINA-003-006) | NINA-003-006, AVE-NINA-03, AVE-NINA-06 | 79 | American Video Entertainment | 1990 | North America | none | fixed mirroring |

## Homebrew

| Emulated | Board | Also called | Mapper | Made by | Year | Region | Banking | On the board |
|:-:|---|---|---|---|--:|---|---|---|
| ✅ | [Action 53](https://www.nesdev.org/wiki/Action_53_mapper) | Action 53 mapper | 28 | Damian Yerrick (design), Infinite NES Lives (boards) | 2013 | Worldwide | CPLD | CHR RAM, switchable mirroring |

## The boards the core runs

Some boards come in variants the core tells apart by ROM size or NES 2.0 submapper, and some mapper numbers cover more than one board: mapper 78 is both Holy Diver's board and Cosmo Carrier's, wired differently.

| Mapper | The core's name | Banking chip | Board |
|--:|---|---|---|
| 0 | NROM | none | [NROM](https://www.nesdev.org/wiki/NROM) |
| 1 | SxROM | MMC1 | [MMC1 (SxROM)](https://www.nesdev.org/wiki/MMC1) |
| 2 | UxROM | 74HC161 | [UxROM](https://www.nesdev.org/wiki/UxROM) |
| 3 | CNROM | 74HC161 | [CNROM](https://www.nesdev.org/wiki/CNROM) |
| 4 | TxROM | MMC3 | [MMC3 (TxROM)](https://www.nesdev.org/wiki/MMC3) |
| 7 | AxROM | 74HC161 | [AxROM](https://www.nesdev.org/wiki/AxROM) |
| 9 | PxROM | MMC2 | [MMC2 (PxROM)](https://www.nesdev.org/wiki/MMC2) |
| 10 | FxROM | MMC4 | [MMC4 (FxROM)](https://www.nesdev.org/wiki/MMC4) |
| 11 | Color Dreams | 74LS377 | [Color Dreams](https://www.nesdev.org/wiki/Color_Dreams) |
| 13 | CPROM | 74HC161 | [CPROM](https://www.nesdev.org/wiki/CPROM) |
| 28 | Action 53 | CPLD | [Action 53](https://www.nesdev.org/wiki/Action_53_mapper) |
| 34 | BNROM | 74HC161 | [BNROM](https://www.nesdev.org/wiki/BNROM) |
| 34 | NINA-001 | 74HCT173 | [NINA-001](https://www.nesdev.org/wiki/INES_Mapper_034) |
| 66 | GxROM | 74HC161 | [GxROM](https://www.nesdev.org/wiki/GxROM) |
| 69 | FME-7 | FME-7 | [Sunsoft FME-7 / 5A / 5B](https://www.nesdev.org/wiki/Sunsoft_FME-7) |
| 71 | Camerica | BF9093 | [Camerica BF909x](https://www.nesdev.org/wiki/INES_Mapper_071) |
| 78 | Cosmo Carrier | 74HC161 | [Mapper 78 (Holy Diver and Cosmo Carrier)](https://www.nesdev.org/wiki/INES_Mapper_078) |
| 78 | Holy Diver | 74HC161 | [Mapper 78 (Holy Diver and Cosmo Carrier)](https://www.nesdev.org/wiki/INES_Mapper_078) |
| 79 | NINA-03/06 | discrete latch | [NINA-03 / NINA-06](https://www.nesdev.org/wiki/NINA-003-006) |
| 118 | TxSROM | MMC3 | [TxSROM (TLSROM, TKSROM)](https://www.nesdev.org/wiki/INES_Mapper_118) |
| 119 | TQROM | MMC3 | [TQROM](https://www.nesdev.org/wiki/INES_Mapper_119) |
| 180 | UNROM-180 | 74HC161 | [UNROM with 74HC08 (Crazy Climber)](https://www.nesdev.org/wiki/INES_Mapper_180) |
| 206 | DxROM | Namco 108 | [Namco 108 (DxROM)](https://www.nesdev.org/wiki/INES_Mapper_206) |
