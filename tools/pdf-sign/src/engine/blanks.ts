import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { multiply } from './geometry.ts';
import { startsRight } from './scripts.ts';
import type { Matrix } from './types.ts';

/** A dotted or underscored line meant to be written on, in view space. */
export interface Blank {
  x: number;
  width: number;
  /** Where the baseline of the user's text belongs. */
  baseline: number;
  /** Font size of the line itself. */
  size: number;
  /** Where it begins, if not at the left: beside its label. A form in two languages has one at either end. */
  begins?: 'right' | 'both';
}

/** Relative width of a string; only ratios between results matter. */
export type Measure = (text: string, fontFamily: string) => number;

interface Run extends Blank {
  /** How many dots or underscores; an ellipsis counts as three. */
  marks: number;
}

/** Lines drawn as graphics, or in a scan, are not text and are not found. */
export async function findBlanks(page: PDFPageProxy, measure: Measure): Promise<Blank[]> {
  const { items, styles } = await page.getTextContent();
  const { transform } = page.getViewport({ scale: 1 });
  const runs: Run[] = [];
  const rows = new Map<number, Label[]>();

  for (const item of items) {
    if (!('str' in item) || !item.str.trim()) continue;
    const [a, b, c, d, left, line] = multiply(transform as Matrix, item.transform as Matrix);
    if (a <= 0 || Math.abs(b) > Math.abs(a) * 0.01) continue; // Only text that is not turned.
    const letters = item.str.match(/\p{L}/gu)?.length ?? 0;
    if (letters > 0) {
      const row = Math.round(line / ROW);
      if (!rows.has(row)) rows.set(row, []);
      rows.get(row)!.push({ left, right: left + item.width, line, letters: startsRight(item.str) ? letters : -letters });
    }
    if (!/[._…]/.test(item.str)) continue;
    const size = Math.hypot(c, d);
    const family = styles[item.fontName]?.fontFamily ?? 'serif';
    const unit = item.width / measure(item.str, family);

    for (const match of item.str.matchAll(/[._…]+/g)) {
      const before = measure(item.str.slice(0, match.index), family) * unit;
      const width = measure(match[0], family) * unit;
      // What is read from the right begins there, and a line stands to the left of its label.
      const x = item.dir === 'rtl' ? left + item.width - before - width : left + before;
      // Dots sit on the baseline, so text is lifted clear of them. Underscores already hang below it.
      const baseline = match[0].includes('_') ? line : line - size * 0.15;
      const marks = [...match[0]].reduce((sum, mark) => sum + (mark === '…' ? 3 : 1), 0);
      const previous = runs.at(-1);
      // Writers often split one line into pieces.
      if (previous && Math.abs(previous.baseline - baseline) < 1 && Math.abs(x - previous.x - previous.width) < size * 0.5) {
        previous.width = x + width - previous.x;
        previous.marks += marks;
      } else {
        runs.push({ x, width, baseline, size, marks });
      }
    }
  }
  const isPageFromRight = [...rows.values()].flat().reduce((sum, { letters }) => sum + letters, 0) > 0;
  return runs.filter((run) => run.marks >= 3).map(({ x, width, baseline, size }) => {
    const row = Math.round(baseline / ROW);
    const end = x + width;
    const beside = [row - 1, row, row + 1].flatMap((near) => rows.get(near) ?? []).filter(({ line, left, right }) =>
      Math.abs(line - baseline) < size * 0.6 && left - end < size * REACH && x - right < size * REACH);
    // A label can also be in one piece with its line, or with two of them.
    const [atRight] = beside.filter(({ right }) => right > end + size * 0.1).sort((one, other) => one.left - other.left);
    const [atLeft] = beside.filter(({ left }) => left < x - size * 0.1).sort((one, other) => other.right - one.right);
    const [hasRight, hasLeft] = [atRight !== undefined && atRight.letters > 0, atLeft !== undefined && atLeft.letters < 0];
    const begins = hasRight && hasLeft ? 'both' : hasRight || (!hasLeft && isPageFromRight) ? 'right' : undefined;
    return { x, width, baseline, size, ...(begins && { begins }) };
  });
}

/** Something printed that has letters. Of what is read from the left their number is below zero. */
interface Label {
  left: number;
  right: number;
  line: number;
  letters: number;
}
/** How high the strips of the page are in which labels are looked for, in points: a page can have thousands of them, and of lines too. */
const ROW = 12;
/** How far a label can be from its line, in sizes of its letters. */
const REACH = 3;

/** Clicks this close to the start of a line, in points, mean "from the start". */
const START_ZONE = 40;

/** A line, and where a text starts on it: at `x`, or at `right` if it is read from the right. */
export interface Start extends Blank {
  right?: number;
  /** Whether what has no letters starts there as well: a number would go over the label. */
  isFromRight: boolean;
}

/**
 * Where text should start for a click at x, y, or null if there is no line there. The start of a line is at its right end
 * for a text that is read from there. At the left end such a text has the line to its right, and only the label of another
 * line to its left. So there it begins like any other, and goes along the line.
 */
export function snapToBlank(blanks: Blank[], x: number, y: number): Start | null {
  let best: Start | null = null;
  let distance = Infinity;
  for (const blank of blanks) {
    if (x < blank.x - 6 || x > blank.x + blank.width + 6) continue;
    const middle = blank.baseline - blank.size * 0.25;
    const away = Math.abs(y - middle);
    if (away > blank.size * 0.9 || away >= distance) continue;
    distance = away;
    const end = blank.x + blank.width;
    const inset = Math.min(2, blank.width * 0.05);
    const [isAtLeft, isAtRight] = [x < blank.x + START_ZONE, x > end - START_ZONE];
    best = {
      ...blank, x: isAtLeft ? blank.x + inset : x, right: isAtRight ? end - inset : isAtLeft ? undefined : x,
      isFromRight: blank.begins === 'right' || (blank.begins === 'both' && isAtRight),
    };
  }
  return best;
}
