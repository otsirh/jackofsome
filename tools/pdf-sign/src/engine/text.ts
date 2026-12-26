import { breakLines } from '@jackofsome/kit';
import type { TextWidget } from './types.ts';

/**
 * The screen and the exported PDF must put text in the same place, so both use
 * these numbers. They are Arimo's own metrics; a test checks them against the font.
 */
export const ASCENT = 0.905;
export const DESCENT = 0.212;
export const LINE_HEIGHT = 1.2;
/** Distance from the top of a line box to the baseline, in ems. */
export const BASELINE = (LINE_HEIGHT - (ASCENT + DESCENT)) / 2 + ASCENT;
/** How far below the middle of a line its baseline is, in ems, however high the line is. */
export const MIDDLE = (ASCENT - DESCENT) / 2;

export const MARK_PATHS = {
  check: 'M4 13 L10 19 L20 5',
  cross: 'M5 5 L19 19 M19 5 L5 19',
} as const;
/** Marks are drawn on a 24-unit grid. */
export const MARK_GRID = 24;
export const MARK_STROKE = 2.6;

/**
 * Whether a text has a cell for each character. A limit can be absurd, and cells less than a point
 * wide are none to write in: such a field is one like any other.
 */
export const isComb = (asked: boolean, limit: number, width: number): boolean => asked && limit > 0 && limit <= width;

/** The size a field gives for its letters. Zero if it leaves that open, or if nothing written in it could be read. */
export const askedSize = (size: number, height: number): number => (size >= 1 && size <= 2 * height ? size : 0);

export function fieldFontSize({ fontSize, multiline, height }: Pick<TextWidget, 'fontSize' | 'multiline' | 'height'>): number {
  return askedSize(fontSize, height) || (multiline ? 11 : Math.min(12, Math.max(4, height * 0.65)));
}

/** On paper, letters that are smaller than this cannot be read. */
export const SMALLEST = 5;

/** What stays empty on each side of the text of a field: as much as this if there is room for it, and in any case the second. */
const MARGIN = 3;
const LEAST_MARGIN = 1.5;

/**
 * How far apart the lines of a field are. Preview and Safari do not show the drawing of a field, but draw it anew: in the
 * nearest whole size, and with lines as high as this. Here they are no other, on the screen and in the file, so a text
 * has the same lines at the same height wherever it is opened.
 */
export function fieldLineHeight(size: number): number {
  const whole = Math.round(size);
  return Math.round(ASCENT * whole) + Math.round(DESCENT * whole);
}

/** How a text goes into its field. */
export interface Fit {
  size: number;
  /** What is empty to the left and to the right of the text, and above it. */
  side: number;
  top: number;
  lineHeight: number;
  /** Its paragraphs, each broken into lines. What has no room is missing. */
  paragraphs: string[][];
  isWhole: boolean;
  /**
   * By how much the box on the screen has to be wider, or narrower if it is less than nothing. In it no word is at the
   * limit of its line, where a browser that rounds the widths of letters would put it into another one.
   */
  wider: number;
}

/** They stand for: no line ends here, and one can end here. Neither is seen, and what is typed has none of them. */
const [KEPT_TOGETHER, CAN_END] = ['\u2060', '\u200b'];

/** The marks that open and those that close a quotation wherever they stand: on a Mac in English, and on one in French or Russian. */
const QUOTATION_MARKS = [['“‘', '”'], ['«‹', '»›”']];

/** Lines do not end at such spaces. */
const kept = (spaces: string) => '\u00a0'.repeat(spaces.length);

/**
 * The text with its lines ending where Preview ends them. It keeps a number with hyphens in one line, a word in Korean, the
 * small letters of Japanese with the one before, and a sign with the word that it belongs to, also across a space. After a
 * slash in an address it ends one.
 */
const asInPreview = (text: string, [opening, closing]: string[]) => text
  .replace(/-(?=[\d-])|(?<=^|\s)-(?=\p{L})/gu, `-${KEPT_TOGETHER}`)
  .replace(new RegExp(`(?<=[\\p{Ps}¿¡${opening}]) +| +(?=[\\p{Pe}!?,.:;/،؛؟。、，．！？：；${closing}])`, 'gu'), kept)
  .replace(/(?<=(?<![\p{L}\p{N}])[«‹]) +| +(?=[»›](?![\p{L}\p{N}]))/gu, kept)
  .replace(/(?<=\p{sc=Hang})(?=\p{sc=Hang})|(?=[ぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶーㇰ-ㇿｧ-ｰ])/gu, KEPT_TOGETHER)
  .replace(/(?<=\/)(?=\p{L})(?!\p{sc=Hebr})|(?<=[^\d\s]\/)(?=\d)/gu, CAN_END);

/**
 * Makes a text fit into its field: in the size that the form asks for if it can be, and otherwise in letters as much
 * smaller as they have to be. The screen and the file both ask here, each with its own way to measure how wide a line is
 * at a size of 1.
 */
export function fitText(
  { width, height, inset, multiline, fontSize }: Pick<TextWidget, 'width' | 'height' | 'inset' | 'multiline' | 'fontSize'>,
  text: string,
  measure: (line: string) => number,
): Fit {
  const side = Math.max(MARGIN, inset + 1);
  const least = Math.max(LEAST_MARGIN, inset + 1);
  const seen = (line: string) => measure(line.replaceAll(KEPT_TOGETHER, '').replaceAll(CAN_END, ''));
  const wide = multiline ? 0 : measure(text);

  const inLines = (text: string, size: number): Pick<Fit, 'paragraphs' | 'isWhole' | 'wider'> => {
    if (!multiline) return { paragraphs: [[text]], isWhole: wide * size <= width - 2 * least, wider: 0 };
    const room = (width - 2 * side) / size;
    /** The widest of what has room on a line, and the narrowest of what has none. At any width between the two the lines are the same. */
    let [widest, next] = [0, Infinity];
    const measured = (line: string) => {
      const needed = seen(line);
      if (needed <= room) widest = Math.max(widest, needed);
      else next = Math.min(next, needed);
      return needed;
    };
    let rows = Math.max(1, Math.floor((height - 2 * side) / fieldLineHeight(size)));
    const paragraphs: string[][] = [];
    for (const paragraph of text.split('\n')) {
      const lines: string[] = [];
      paragraphs.push(lines);
      for (const line of breakLines(paragraph, room, measured)) {
        if (rows-- === 0) return { paragraphs, isWhole: false, wider: 0 };
        lines.push(line);
      }
    }
    // A hundredth of the line is more than any browser is off by.
    const spare = Math.min(room / 100, side / size, (next - widest) / 2);
    return { paragraphs, isWhole: true, wider: (Math.min(Math.max(room, widest + spare), next - spare) - room) * size };
  };
  const texts = multiline ? [...new Set([text, ...QUOTATION_MARKS.map((marks) => asInPreview(text, marks))])] : [text];
  // Preview takes the nearest whole size, which can be larger. One line it makes fit by itself.
  const hasRoom = (size: number) => texts.every((text) => inLines(text, multiline ? Math.max(size, Math.round(size)) : size).isWhole);

  const highest = Math.max(4, (height - 2 * inset) / (ASCENT + DESCENT));
  let size = Math.min(highest, fieldFontSize({ fontSize, multiline, height }));
  const smallest = Math.min(SMALLEST, size);
  let isWhole = hasRoom(size);
  while (!isWhole && size > smallest) {
    size = Math.max(smallest, Math.ceil(size) - 1);
    isWhole = hasRoom(size);
  }

  const lineHeight = Math.min(height, multiline ? fieldLineHeight(size) : LINE_HEIGHT * size);
  const above = (height - lineHeight) / 2;
  return {
    size,
    lineHeight,
    // The empty room gives way before the letters do.
    side: multiline ? side : Math.max(least, Math.min(side, (width - wide * size) / 2)),
    top: multiline ? Math.min(side, above) : above,
    ...inLines(text, size),
    isWhole,
  };
}

/**
 * The size that a field gives to those who draw its text anew. Above and below several lines Preview leaves three points
 * empty in any case. In a field that is hardly higher than one line, only smaller letters are whole there.
 */
export function sizeToRedraw({ height, multiline }: Pick<TextWidget, 'height' | 'multiline'>, size: number): number {
  let redrawn = size;
  while (multiline && redrawn > 4 && fieldLineHeight(redrawn) > height - 2 * MARGIN) redrawn = Math.ceil(redrawn) - 1;
  return redrawn;
}
