/**
 * Tricks commercial games used to get past the console's limits. Each was
 * researched from the pages in its `references`: the NESdev wiki and its
 * forum's archive, Wikipedia, Nintendo's Iwata Asks interviews, and Mark
 * Moxon's annotated disassembly of Elite. Add facts only with a source.
 */

import { NESDEV } from "../boards/sources";
import type { Reference } from "../boards/types";
import type { Trick } from "./types";

const REF_TRICKY: Reference = {
  label: "NESdev Wiki: Tricky-to-emulate games",
  url: `${NESDEV}Tricky-to-emulate_games`,
};

const REF_REGISTERS: Reference = {
  label: "NESdev Wiki: PPU registers",
  url: `${NESDEV}PPU_registers`,
};

const REF_SPRITE_SIZE: Reference = {
  label: "NESdev Wiki: Sprite size",
  url: `${NESDEV}Sprite_size`,
};

/** The archive of the NESdev forum. */
const FORUM = "https://nesdev.nes.science/";

export const LEGENDS: readonly Trick[] = [
  {
    id: "sprite-zero-split",
    title: "Sprite 0 hit: a status bar that stays put",
    limit: "The console has no timer that says where on the screen the PPU is.",
    games: [{ title: "Super Mario Bros.", credit: "Nintendo, 1985" }],
    how: [
      "The PPU sets a flag in its status register when an opaque pixel of sprite 0 is drawn over an opaque pixel of the background. Many games put sprite 0 at a fixed place and poll the flag until it is set, which tells the CPU roughly where the PPU has got to, so that it can time writes in the middle of the screen.",
      "The usual use is changing the scroll part-way down, for a HUD made of background tiles, as in Super Mario Bros. The flag is not cleared until the pre-render line, so a game can mistake the last frame's hit for this frame's; and a game that waits for a hit that never comes often crashes.",
    ],
    references: [
      REF_REGISTERS,
      {
        label: "Wikipedia: Super Mario Bros.",
        url: "https://en.wikipedia.org/wiki/Super_Mario_Bros.",
      },
    ],
  },
  {
    id: "mmc3-scanline-irq",
    title: "The MMC3's scanline counter",
    limit: "Polling for sprite 0 keeps the CPU waiting, and gives one split a frame.",
    games: [{ title: "Super Mario Bros. 3", credit: "Nintendo, 1988" }, { title: "Crystalis" }],
    how: [
      "The MMC3 counts rising edges of the PPU's address line A12. With the background's tiles in the pattern table at $0000 and the sprites' in the one at $1000, A12 stays low through the background fetches and high through the sprite fetches, so it rises exactly once a scanline. When the counter reaches zero the cartridge interrupts the CPU.",
      "Super Mario Bros. 3 splits its tall playfield from a status bar this way: the IRQ comes near the bottom of the screen, and its handler points the PPU's address at the top of the status bar. Crystalis uses the counter for a moving split that wraps its playfield around the status bar; an emulator with the timing wrong shows a seam that moves as the player walks.",
    ],
    references: [
      { label: "NESdev Wiki: MMC3", url: `${NESDEV}MMC3` },
      REF_TRICKY,
      { label: "NESdev forum archive: Status Bar (SMB3)", url: `${FORUM}f2/t3666.xhtml` },
      {
        label: "Wikipedia: Super Mario Bros. 3",
        url: "https://en.wikipedia.org/wiki/Super_Mario_Bros._3",
      },
    ],
  },
  {
    id: "dmc-irq-timer",
    title: "The sample channel as a raster timer",
    limit: "Without a mapper like the MMC3, the only interrupts are vertical blank and the APU's.",
    games: [
      { title: "Fire Hawk" },
      { title: "Mig 29 Soviet Fighter" },
      { title: "Time Lord", credit: "Rare, published by Milton Bradley, 1990" },
    ],
    how: [
      "The APU's sample channel (DMC) can interrupt the CPU when it has loaded the last byte of a sample, and a sample can be shorter than a video frame. So a sample of the right length is a timer that fires part-way down the screen, for the splits that otherwise need sprite 0, the sprite overflow flag or a mapper's IRQ.",
      "The interrupt arrives after a delay that varies, which the NESdev wiki's method measures and cancels out. Each IRQ gives one split, and the shortest is 3.8 scanlines. Fire Hawk, Mig 29 Soviet Fighter and Time Lord split the screen this way, so they need the channel's timing emulated exactly.",
    ],
    references: [
      { label: "NESdev Wiki: APU DMC", url: `${NESDEV}APU_DMC` },
      REF_TRICKY,
      {
        label: "Wikipedia: Time Lord (video game)",
        url: "https://en.wikipedia.org/wiki/Time_Lord_(video_game)",
      },
    ],
  },
  {
    id: "mid-frame-oam",
    title: "Rendering switched off in mid-frame",
    limit:
      "OAM, the palette and pattern memory can only be changed safely while the picture is off.",
    games: [
      { title: "Stunt Kids" },
      { title: "Daydreamin' Davey" },
      { title: "StarTropics" },
      { title: "Bill & Ted's Excellent Adventure" },
    ],
    how: [
      "Stunt Kids sends OAM a second time in the middle of the frame, for its split-screen play. Daydreamin' Davey changes the background palette in mid-frame and sends OAM again for a status bar made only of sprites below the split.",
      "StarTropics switches rendering off at the top of its status bar to change palettes, and switches sprites back on with it. The timing is critical: if the MMC3's IRQ is a cycle or two late, every sprite flickers erratically. Bill & Ted's Excellent Adventure turns rendering off and on in mid-frame to switch tile banks, in the black border above its dialogue boxes.",
    ],
    references: [REF_TRICKY],
  },
  {
    id: "battletoads-blanking",
    title: "A longer vertical blank",
    limit: "Vertical blank is too short to send much new tile data to the PPU.",
    games: [{ title: "Battletoads", credit: "Rare, published by Tradewest, 1991" }],
    how: [
      "Battletoads streams its animation frames into pattern RAM on the cartridge all the time. To get the time, it leaves rendering off for a number of scanlines into the visible frame and goes on writing, then switches it on.",
      "A sprite 0 hit follows, and if the timing is off, so that the background appears too high or too low, the hit never happens and the game hangs. The game needs CPU and PPU timing emulated precisely, down to the extra cycle a branch takes when it crosses a page.",
    ],
    references: [
      REF_TRICKY,
      {
        label: "Wikipedia: Battletoads (video game)",
        url: "https://en.wikipedia.org/wiki/Battletoads_(video_game)",
      },
    ],
  },
  {
    id: "mmc2-latch",
    title: "Tiles that switch the tile bank",
    limit: "A pattern table holds 256 tiles, too few for a screen of large characters.",
    games: [{ title: "Mike Tyson's Punch-Out!!", credit: "Nintendo, 1987" }],
    how: [
      "The MMC2, the chip on Punch-Out!!'s boards, watches the PPU's fetches. When the PPU reads tile $FD or $FE from a pattern table, the chip sets a latch that chooses between two 4 KiB banks of tiles. The tile limit goes from 256 to 512 with a bank split part-way down the screen, and neither the CPU nor an IRQ is involved.",
      "The tile that causes the switch is itself drawn from the old bank. The chip depends on every fetch the PPU makes: an emulator that does not fetch the 34th tile of a line draws the game's ring wrongly.",
    ],
    references: [
      { label: "NESdev Wiki: MMC2", url: `${NESDEV}MMC2` },
      REF_TRICKY,
      {
        label: "Wikipedia: Mike Tyson's Punch-Out!!",
        url: "https://en.wikipedia.org/wiki/Mike_Tyson%27s_Punch-Out!!",
      },
    ],
  },
  {
    id: "background-objects",
    title: "Characters made of background",
    limit:
      "Eight sprites a line cannot make a character much wider than 64 pixels without flicker.",
    games: [
      { title: "Mega Man series" },
      { title: "Punch-Out!!" },
      { title: "Gradius" },
      { title: "Bucky O'Hare" },
    ],
    how: [
      "A large character can be drawn with background tiles instead of sprites. No sprite limit applies to it. The costs, as NESdev forum members put them: it takes time to merge the character's graphics with the background's tiles, and the character cannot have a palette apart from the background's.",
      "The forum's members name many games that do it, among them Punch-Out!!, the Gradius games and the Mega Man series for its mini-bosses, and Bucky O'Hare, which combines enemies made of background with parallax scrolling.",
    ],
    references: [
      {
        label: "NESdev forum archive: Did any games use background tiles for “sprites”?",
        url: `${FORUM}f2/t10807.xhtml`,
      },
    ],
  },
  {
    id: "tall-sprites",
    title: "8×16 sprites",
    limit: "OAM holds 64 sprites, and each one takes CPU time to write.",
    games: [
      { title: "Super Mario Bros. 3" },
      { title: "Zelda II" },
      { title: "Teenage Mutant Ninja Turtles" },
      { title: "Alfred Chicken" },
    ],
    how: [
      "The 64 sprites can be 8×8 or 8×16, so tall sprites cover more of the screen, and a character takes fewer entries to write. Super Mario Bros. 3 uses them, and some enemies it inherited from Super Mario Bros. had to be changed to fit.",
      "They make one trick practical: Alfred Chicken, The Incredible Crash Dummies, Teenage Mutant Ninja Turtles and Zelda II hide the colour glitches of horizontal scrolling behind a column of black sprites at x = 248, which takes 15 tall sprites and would take 30 small ones.",
      "The cost falls on scanline counters like the MMC3's. Tall sprites can fetch from both pattern tables, which makes A12 rise more than once a line and confuses the counter.",
    ],
    references: [REF_SPRITE_SIZE],
  },
  {
    id: "sprite-masking",
    title: "The 8-sprite limit as a mask",
    limit: "A sprite cannot be clipped: the PPU has no window to hide part of one.",
    games: [
      { title: "The Legend of Zelda" },
      { title: "Castlevania II: Simon's Quest" },
      { title: "Gimmick!" },
      { title: "Majou Densetsu II: Daimashikyou Galious" },
    ],
    how: [
      "The PPU draws the first 8 sprites it finds on a line and drops the rest. Some games put blank sprites early in OAM, all at the same height, on purpose: they use up the 8, and whatever else is on those lines disappears.",
      "The Legend of Zelda does it at the top and bottom of dungeon screens. In Castlevania II the lower half of Simon's body is hidden when he enters a swamp. Gimmick! uses it when entering a level, and to keep sprites out of its status bar. In Majou Densetsu II the hero's body disappears gradually in a doorway, as if walking down stairs. An emulator that lifts the 8-sprite limit to stop flicker has to notice these games and keep it.",
    ],
    references: [
      { label: "NESdev Wiki: Sprite overflow games", url: `${NESDEV}Sprite_overflow_games` },
    ],
  },
  {
    id: "flicker",
    title: "Flicker, and drawing at half rate",
    limit: "Of the sprites on a line, only the first 8 in OAM are drawn.",
    games: [
      {
        title: "Summer Carnival '92: Recca",
        credit: "KID, published by Naxat Soft, 1992",
      },
    ],
    how: [
      "Which sprites are dropped is decided by their order in OAM: sprite 0 has the highest priority and sprite 63 the lowest. A game that changes the order each frame (OAM cycling) drops different sprites each time, so that all of them flicker and none vanishes.",
      "Recca, written for a shooting-game competition and known for the number of sprites and the speed it gets from the Famicom, also shows effects such as explosions at 30 frames a second instead of 60, a technique like one Contra uses, to work around the sprite limits.",
    ],
    references: [
      { label: "NESdev forum archive: Controlled sprite flicker", url: `${FORUM}f10/t18010.xhtml` },
      { label: "Wikipedia: Recca", url: "https://en.wikipedia.org/wiki/Recca" },
    ],
  },
  {
    id: "rad-racer-road",
    title: "A road bent line by line",
    limit: "The PPU scrolls a flat picture: it has no perspective and no curves.",
    games: [{ title: "Rad Racer", credit: "Square, 1987" }],
    how: [
      "Rad Racer times everything from a sprite 0 hit. After it, loops timed to one or two scanlines write the scroll registers on every line of the road. The road's tiles are laid out in the second nametable in segments two lines tall, and the loops choose its slope: one-line loops give a low slope and two-line loops a higher one.",
      "The red and white edges of the road are animated by changing the palette; the nametable does not change. The rendering code runs from RAM at $0600–$07FF, and the loops overwrite the immediate values in their own instructions with what the next loop will write.",
    ],
    references: [
      { label: "NESdev forum archive: Rad Racer scrolling", url: `${FORUM}f2/t8588.xhtml` },
      { label: "Wikipedia: Rad Racer", url: "https://en.wikipedia.org/wiki/Rad_Racer" },
    ],
  },
  {
    id: "elite-buffers",
    title: "Wireframe 3D through tile memory",
    limit:
      "There is no bitmap to draw lines into, only tiles, and the PPU can be written only briefly.",
    games: [{ title: "Elite", credit: "© D. Braben and I. Bell, 1991/1992" }],
    how: [
      "Elite's cartridge has 8 KiB of pattern RAM in place of ROM, so the game can make its own tiles. Unlike the other 6502 versions of Elite, it does not draw into screen memory: it draws every pixel and line of the space view into buffers for the patterns, the nametable and the attributes, and only when the view is complete does it start sending them to the PPU.",
      "There are two sets of nametable and attribute buffers, so that one can be cleared and drawn into while the other is being sent, as both take a long time.",
    ],
    references: [
      {
        label: "Mark Moxon, Elite on the 6502: The pattern and nametable buffers",
        url: "https://elite.bbcelite.com/deep_dives/pattern_and_nametable_buffers.html",
      },
      {
        label: "Mark Moxon, Elite on the 6502: Understanding the NES for Elite",
        url: "https://elite.bbcelite.com/deep_dives/understanding_the_nes_for_elite.html",
      },
    ],
  },
  {
    id: "smb-compression",
    title: "Clouds and bushes from the same parts",
    limit: "An early cartridge has very little ROM for its levels and art.",
    games: [{ title: "Super Mario Bros.", credit: "Nintendo, 1985" }],
    how: [
      "Shigeru Miyamoto has said the team made the greenery and the clouds out of the same parts, managing them with the palette on the planning sheet; as Satoru Iwata put it, changing the combination of four colours makes the same object look very different.",
      "Its levels are lists of objects, not maps of tiles. An object's type includes its length, so a range of values means the same object at different sizes. Each screen starts from one of a set of repeating backgrounds, so no level has to say where each cloud goes.",
    ],
    references: [
      {
        label: "Iwata Asks: Super Mario Bros. 25th Anniversary, Designing Levels Together",
        url: "https://www.nintendo.co.uk/Iwata-Asks/Super-Mario-Bros-25th-Anniversary/Vol-5-Original-Super-Mario-Developers/4-Designing-Levels-Together/4-Designing-Levels-Together-212908.html",
      },
      { label: "NESdev Wiki: Level compression", url: `${NESDEV}Level_compression` },
    ],
  },
];
