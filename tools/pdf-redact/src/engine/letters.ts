import { AnnotationMode, normalizeUnicode, OPS, Util, type PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { clipTo, rectFrom, type Point, type Rect } from '../boxes.ts';

/** A letter where the page shows it. A space, or the end of a line, stands where the letter before it does. */
export interface Letter {
  text: string;
  /** In points of the page as the reader sees it, and with room to spare. The letter is in the middle, or what the page shows of it. */
  rect: Rect;
}

/**
 * How far a letter may reach, in parts of the font size: below its line, above it, and out of its own
 * width on either side, where slanted letters lean. Measured on the letters of documents in over
 * thirty languages: with less, an accent or a tail stayed in sight.
 */
const [BELOW, ABOVE, BESIDE] = [0.3, 1, 0.15];
/** The same where marks are drawn on their own, or one over another as in Thai. Around every letter it would be too much: into the line above. */
const [BELOW_MARKS, ABOVE_MARKS] = [0.35, 1.25];
const MARKS = /^\p{M}|\p{M}.*\p{M}/u;

/** A matrix of a PDF: six numbers. `Util.transform(outer, inner)` applies the inner one first. */
type Matrix = number[];
const SAME: Matrix = [1, 0, 0, 1, 0, 0];

/** One character of the text, where it was drawn. */
interface Place {
  text: string;
  /** On the line, at its left end. */
  start: Point;
  rect: Rect;
}

/** A letter as pdf.js hands it over to be drawn. Its measures are in thousandths of the font size. */
interface Glyph {
  unicode: string;
  width: number;
  isSpace: boolean;
  /** Only in vertical writing: how far it is to the next letter, and where in the letter the line goes through. */
  vmetric?: [number, number, number];
}

/**
 * The text of a page, letter by letter, in the order it is read. pdf.js puts the text together, but
 * then says only where each piece of it starts and how long it is. Where every letter goes is in the
 * operations that draw the page, and they come in the same order as the pieces.
 */
export async function lettersOf(page: PDFPageProxy): Promise<Letter[]> {
  // Left as it was drawn for now: an "ﬁ" that is one letter on the page would otherwise be two.
  const { items } = await page.getTextContent({ disableNormalization: true });
  const pieces = items.filter((item) => 'str' in item);
  // A scanned page. Its picture would be unpacked for nothing.
  if (pieces.length === 0) return [];

  const places = await drawnOn(page);
  const view = page.getViewport({ scale: 1 });
  const letters: Letter[] = [];
  let next = 0;
  for (const { str, dir, transform, width, hasEOL } of pieces) {
    // A text in Arabic or Hebrew is put in the order it is read. From its end, it is as it was drawn: from left to right.
    const chars = dir === 'rtl' ? Array.from(str).reverse() : Array.from(str);
    const visible = chars.filter((char) => char.trim());
    const matrix: Matrix = Util.transform(view.transform, transform);

    let first = next;
    // What was drawn outside the page is not in the text, so the two are matched again at every piece.
    if (visible.length > 0) while (first < places.length && !startsAt(places[first]!, matrix)) first++;
    let own: Rect[];
    if (first < places.length) {
      const drawn: Place[] = [];
      for (next = first; next < places.length && drawn.length < visible.length; next++) {
        // pdf.js drops these from a text that has Arabic or Hebrew in it.
        if (/[<>]/.test(places[next]!.text) && !/[<>]/.test(str)) continue;
        drawn.push(places[next]!);
      }
      own = inOrder(visible, drawn).map(({ rect }) => rect);
    } else {
      // Not among what was drawn, for whatever reason: then its length, shared out evenly.
      const share = width / (Math.hypot(transform[0], transform[1]) || 1) / visible.length;
      own = visible.map((_, index) => roomFor(matrix, index * share, (index + 1) * share));
    }

    const line: Letter[] = [];
    for (const char of chars) {
      const rect = char.trim() ? own.shift() : undefined;
      const place = rect ? clipTo(rect, view) : (line.at(-1) ?? letters.at(-1))?.rect;
      if (place) line.push({ text: normalizeUnicode(char), rect: place });
    }
    letters.push(...(dir === 'rtl' ? line.reverse() : line));
    if (hasEOL && letters.length > 0) letters.push({ ...letters.at(-1)!, text: '\n' });
  }
  return letters;
}

const startsAt = ({ start }: Place, matrix: Matrix) => Math.hypot(start.x - matrix[4]!, start.y - matrix[5]!) < 0.01;

/**
 * What was drawn, in the order of the text. The two are the same, but for what runs against the rest
 * of its line: a number in Arabic, or a Hebrew name in English. There the text is what was drawn, from
 * its other end.
 */
function inOrder(chars: string[], drawn: Place[]): Place[] {
  if (drawn.every(({ text }, index) => text === chars[index])) return drawn;
  const order: Place[] = [];
  while (order.length < drawn.length) {
    const from = order.length;
    const isTurned = (to: number) => {
      for (let index = from; index <= to; index++) if (chars[index] !== drawn[from + to - index]!.text) return false;
      return true;
    };
    // The longest there is: a number that starts and ends with the same digit would do with less.
    let to = drawn.length - 1;
    while (to > from && !isTurned(to)) to--;
    order.push(...drawn.slice(from, to + 1).reverse());
  }
  return order;
}

/** The part of the page around a letter that takes up this much of its line. */
function roomFor(matrix: Matrix, left: number, right: number, below = BELOW, above = ABOVE): Rect {
  const bounds = [Infinity, Infinity, -Infinity, -Infinity] as [number, number, number, number];
  Util.axialAlignedBoundingBox([left - BESIDE, -below, right + BESIDE, above], matrix, bounds);
  return rectFrom({ x: bounds[0], y: bounds[1] }, { x: bounds[2], y: bounds[3] });
}

/** What the operations of a page change as they go, as far as it matters to where a letter lands. */
interface State {
  /** From what is being drawn to the page as the reader sees it. */
  space: Matrix;
  /** Where the next letter goes, and where its line started. */
  pen: Matrix;
  line: Matrix;
  size: number;
  /** One unit of the widths in this font. */
  unit: number;
  vertical: boolean;
  /** How much the letters are squeezed or stretched along the line. */
  stretch: number;
  /** Added after each letter, and after each space besides. */
  spacing: number;
  wordSpacing: number;
  leading: number;
  rise: number;
}

/**
 * Where a page draws each character of its text, in the order it does. A reader draws text by the same
 * rules (PDF 32000-1, 9.4). Annotations are left out, as pdf.js leaves them out of the text.
 */
async function drawnOn(page: PDFPageProxy): Promise<Place[]> {
  const { fnArray, argsArray } = await page.getOperatorList({ annotationMode: AnnotationMode.DISABLE });
  const places: Place[] = [];
  const saved: State[] = [];
  let now: State = {
    space: page.getViewport({ scale: 1 }).transform, pen: SAME, line: SAME,
    size: 0, unit: 0, vertical: false, stretch: 1, spacing: 0, wordSpacing: 0, leading: 0, rise: 0,
  };

  const startLine = (line: Matrix) => {
    now = { ...now, line, pen: line };
  };
  const setFont = async (name: string, size: number) => {
    // A font that could not be read is only the reason why.
    const font = await new Promise<{ fontMatrix?: Matrix; vertical?: boolean }>((resolve) => page.commonObjs.get(name, resolve));
    now = { ...now, size, unit: font.fontMatrix?.[0] ?? 0.001, vertical: font.vertical ?? false };
  };
  const draw = (glyph: Glyph | number) => {
    const { space, pen, size, unit, vertical, stretch, spacing, wordSpacing, rise } = now;
    const onward = (far: number) => {
      now = { ...now, pen: Util.transform(pen, vertical ? [1, 0, 0, 1, 0, far] : [1, 0, 0, 1, far * stretch, 0]) };
    };
    // A number among the letters of a line brings the next one that much closer.
    if (typeof glyph === 'number') return onward(-glyph / 1000 * size);

    const matrix: Matrix = Util.transform(Util.transform(space, pen), [size * stretch, 0, 0, size, 0, rise]);
    const width = glyph.width * unit;
    const [down, across] = (glyph.vmetric ?? [0, 0]).map((measure) => measure * unit) as [number, number];
    const start = { x: matrix[4]!, y: matrix[5]! };
    const [below, above] = MARKS.test(glyph.unicode.normalize('NFKD')) ? [BELOW_MARKS, ABOVE_MARKS] : [BELOW, ABOVE];
    const rect = vertical ? roomFor(matrix, -across, width - across, BESIDE - down, BESIDE) : roomFor(matrix, 0, width, below, above);
    // The text has no marks that only tell how to lay it out, and where its spaces are is not needed.
    const said = /^\p{Cf}+$/u.test(glyph.unicode) ? '' : glyph.unicode.replace(/\s/g, '');
    for (const text of said) places.push({ text, start, rect });
    onward((vertical ? down : width) * size + spacing + (glyph.isSpace ? wordSpacing : 0));
  };

  for (const [index, operation] of fnArray.entries()) {
    const args = argsArray[index];
    switch (operation) {
      case OPS.save:
        saved.push(now);
        break;
      case OPS.paintFormXObjectBegin:
        saved.push(now);
        if (args[0]) now = { ...now, space: Util.transform(now.space, args[0]) };
        break;
      case OPS.restore:
      case OPS.paintFormXObjectEnd:
        now = saved.pop() ?? now;
        break;
      case OPS.transform:
        now = { ...now, space: Util.transform(now.space, args) };
        break;
      case OPS.setGState:
        for (const [key, value] of args[0]) if (key === 'Font') await setFont(value[0], value[1]);
        break;
      case OPS.setFont:
        await setFont(args[0], args[1]);
        break;
      case OPS.setHScale:
        now = { ...now, stretch: args[0] / 100 };
        break;
      case OPS.setCharSpacing:
        now = { ...now, spacing: args[0] };
        break;
      case OPS.setWordSpacing:
        now = { ...now, wordSpacing: args[0] };
        break;
      case OPS.setLeading:
        now = { ...now, leading: args[0] };
        break;
      case OPS.setTextRise:
        now = { ...now, rise: args[0] };
        break;
      case OPS.beginText:
        startLine(SAME);
        break;
      case OPS.setTextMatrix:
        startLine(args[0]);
        break;
      case OPS.setLeadingMoveText:
        now = { ...now, leading: -args[1] };
        startLine(Util.transform(now.line, [1, 0, 0, 1, args[0], args[1]]));
        break;
      case OPS.moveText:
        startLine(Util.transform(now.line, [1, 0, 0, 1, args[0], args[1]]));
        break;
      case OPS.nextLine:
        startLine(Util.transform(now.line, [1, 0, 0, 1, 0, -now.leading]));
        break;
      case OPS.showText:
        for (const glyph of args[0] as (Glyph | number)[]) draw(glyph);
        break;
    }
  }
  return places;
}
