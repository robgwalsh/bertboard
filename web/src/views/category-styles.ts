import { Category, isCategory } from "../trace/categories";

/** How the views draw one event category. */
export interface CategoryStyle {
  readonly label: string;
  /** CSS colour for areas: legend swatches and the scrub bar. */
  readonly fill: string;
  /** The fill colour as bytes, for drawing into image data. */
  readonly rgb: readonly [number, number, number];
  /** CSS colour for text, at least 4.5:1 against the panels. */
  readonly text: string;
}

function style(label: string, fill: string, text = fill): CategoryStyle {
  const value = Number.parseInt(fill.slice(1), 16);
  return { label, fill, rgb: [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff], text };
}

/**
 * The style of each {@link Category}. Categories differ in lightness as well
 * as hue, and every view also names them in text.
 */
export const CATEGORY_STYLES: Readonly<Record<Category, CategoryStyle>> = {
  [Category.Nmi]: style("NMI", "#ff4d9d"),
  [Category.SpriteDma]: style("Sprite DMA", "#ffb547"),
  [Category.SampleDma]: style("Sample DMA", "#6e8bff"),
  [Category.PpuData]: style("$2007 data", "#4cc9f0"),
  [Category.Ppu]: style("PPU registers", "#3ddc84"),
  [Category.Controller]: style("Controllers", "#f2f2f2"),
  [Category.Apu]: style("APU", "#a78bfa"),
  [Category.Mapper]: style("Mapper", "#cddc39"),
  // Ordinary cycles are the background of every view: dim as an area, but
  // still readable as text.
  [Category.Cpu]: style("CPU", "#4a5a53", "#9aaba3"),
};

/** Video memory accesses that would glitch the picture on hardware. */
export const SPILL_STYLE = style("Spill", "#ff3b30");

/** The style of a category read from a summary's byte column. */
export function categoryStyle(category: number): CategoryStyle {
  return CATEGORY_STYLES[isCategory(category) ? category : Category.Cpu];
}
