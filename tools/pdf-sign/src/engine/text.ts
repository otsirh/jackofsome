import { LINE_HEIGHT, linesIn } from '@jackofsome/kit';
import type { TextWidget } from './types.ts';

/**
 * The screen and the exported PDF must put text in the same place, so both use
 * these numbers. They are Arimo's own metrics; a test checks them against the font.
 */
export const ASCENT = 0.905;
export const DESCENT = 0.212;
export { LINE_HEIGHT };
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

/** What is shown for a password, on the screen and in the file. It is always of the same length, because the real one would tell something too. */
export const MASK = '•'.repeat(8);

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

/** How far the letters of a text go above the line that they stand on, and below it, at a size of 1. */
export interface Reach {
  above: number;
  below: number;
}

/** What the plan for the lines of a text goes by. */
type Room = Pick<TextWidget, 'width' | 'height' | 'inset' | 'multiline' | 'fontSize'>;

/**
 * The largest size in which letters that reach this far are whole. In some scripts signs stand on each other, or letters hang
 * below others, and go further than ours. The field would cut them off if that were not counted.
 */
function highestIn({ height, inset }: Pick<Room, 'height' | 'inset'>, letters: Reach[]): number {
  /** The furthest that a letter goes from the middle of its line, which is in the middle of the field. */
  const furthest = Math.max(ASCENT - MIDDLE, ...letters.map(({ above, below }) => Math.max(above - MIDDLE, below + MIDDLE)));
  return Math.max(4, (height / 2 - inset) / furthest);
}

/** The size of letters that each have a cell of their own, so many in the field. None is wider than its cell, as long as it can be read. */
export function sizeInCells(room: Omit<Room, 'multiline'>, cells: number, letters: (Reach & { width: number })[]): number {
  const { width, height, inset, fontSize } = room;
  const size = Math.min(highestIn(room, letters), fieldFontSize({ fontSize, multiline: false, height }));
  const widest = Math.max(0, ...letters.map((letter) => letter.width));
  return Math.min(size, Math.max(SMALLEST, (width - 2 * inset) / cells / widest));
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
 * at a size of 1, and how far its letters go up and down.
 */
export function fitText(
  { width, height, inset, multiline, fontSize }: Room,
  text: string,
  measure: (line: string) => number,
  reach: (line: string) => Reach,
): Fit {
  const side = Math.max(MARGIN, inset + 1);
  const least = Math.max(LEAST_MARGIN, inset + 1);
  const seen = (line: string) => measure(line.replaceAll(KEPT_TOGETHER, '').replaceAll(CAN_END, ''));
  const wide = multiline ? 0 : measure(text);

  const inLines = (text: string, size: number): Pick<Fit, 'paragraphs' | 'isWhole' | 'wider'> => {
    if (!multiline) return { paragraphs: [[text]], isWhole: wide * size <= width - 2 * least, wider: 0 };
    const room = (width - 2 * side) / size;
    const rows = Math.max(1, Math.floor((height - 2 * side) / fieldLineHeight(size)));
    const { paragraphs, isWhole, widest, next } = linesIn(text, room, rows, seen);
    if (!isWhole) return { paragraphs, isWhole, wider: 0 };
    // A hundredth of the line is more than any browser is off by.
    const spare = Math.min(room / 100, side / size, (next - widest) / 2);
    return { paragraphs, isWhole, wider: (Math.min(Math.max(room, widest + spare), next - spare) - room) * size };
  };
  const texts = multiline ? [...new Set([text, ...QUOTATION_MARKS.map((marks) => asInPreview(text, marks))])] : [text];
  // Preview takes the nearest whole size, which can be larger. For one line it is told another one.
  const hasRoom = (size: number) => texts.every((text) => inLines(text, multiline ? Math.max(size, Math.round(size)) : size).isWhole);

  // Several lines have enough empty room above them and below.
  let size = Math.min(highestIn({ height, inset }, multiline ? [] : [reach(text)]), fieldFontSize({ fontSize, multiline, height }));
  const smallest = Math.min(SMALLEST, size);
  let isWhole = hasRoom(size);
  while (!isWhole && size > smallest) {
    size = Math.max(smallest, Math.ceil(size) - 1);
    isWhole = hasRoom(size);
  }

  const lineHeight = Math.min(height, multiline ? fieldLineHeight(size) : LINE_HEIGHT * size);
  const middle = (height - lineHeight) / 2;
  return {
    size,
    lineHeight,
    // The empty room gives way before the letters do.
    side: multiline ? side : Math.max(least, Math.min(side, (width - wide * size) / 2)),
    top: multiline ? Math.min(side, middle) : middle,
    ...inLines(text, size),
    isWhole,
  };
}

/**
 * How much wider than in our fonts a text can be on a Mac, which has fonts of its own. In all other scripts it is as wide as
 * ours there, or narrower. Measured on macOS 27 with 4000 texts in each, as long as those that fill a field, made of the names
 * that ICU has for countries, languages and units.
 */
const WIDER_ON_MAC: [letters: RegExp, by: number][] = [
  [/\p{sc=Ethi}/u, 1.35],
  [/[\p{sc=Deva}\p{sc=Beng}\p{sc=Gujr}\p{sc=Telu}\p{sc=Thai}\p{sc=Laoo}\p{sc=Khmr}]/u, 1.15],
  [/[\p{sc=Arab}\p{sc=Armn}\p{sc=Knda}]/u, 1.02],
];

/**
 * The size that a field gives to those who draw its text anew, so that it is whole there as well. Preview and Safari leave
 * three points empty on every side in any case. They do make a line smaller that is too long, but forget those points: the
 * last word goes to a second line, which nobody sees.
 */
export function sizeToRedraw(room: Room, text: string, { size, isWhole }: Pick<Fit, 'size' | 'isWhole'>, measure: (line: string) => number): number {
  const { width, height, multiline } = room;
  const wider = WIDER_ON_MAC.find(([letters]) => letters.test(text))?.[1] ?? 1;
  const fitThere = (fontSize: number) => fitText({ ...room, fontSize }, text, (line) => measure(line) * wider, () => ({ above: ASCENT, below: DESCENT }));
  /** What is not whole here cannot be whole there either. */
  const isTooLong = (asked: number) => isWhole && (multiline ? !fitThere(asked).isWhole : measure(text) * wider * asked > width - 2 * MARGIN);
  // In a field for several lines that is hardly higher than one, only smaller letters are whole.
  const isTooHigh = (asked: number) => multiline && fieldLineHeight(asked) > height - 2 * MARGIN;
  let redrawn = multiline ? Math.min(size, fitThere(Math.round(size)).size) : size;
  while (redrawn > 3 && (isTooLong(Math.round(redrawn)) || isTooHigh(Math.round(redrawn)))) redrawn = Math.ceil(redrawn) - 1;
  return redrawn;
}
