import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { multiply } from './geometry.ts';
import type { Matrix } from './types.ts';

/** A dotted or underscored line meant to be written on, in view space. */
export interface Blank {
  x: number;
  width: number;
  /** Where the baseline of the user's text belongs. */
  baseline: number;
  /** Font size of the line itself. */
  size: number;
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

  for (const item of items) {
    if (!('str' in item) || !/[._…]/.test(item.str)) continue;
    const [a, b, c, d, left, line] = multiply(transform as Matrix, item.transform as Matrix);
    if (a <= 0 || Math.abs(b) > Math.abs(a) * 0.01) continue; // Only text that reads left to right.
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
  return runs.filter((run) => run.marks >= 3).map(({ x, width, baseline, size }) => ({ x, width, baseline, size }));
}

/** Clicks this close to the start of a line, in points, mean "from the start". */
const START_ZONE = 40;

/** A line, and where a text starts on it: at `x`, or at `right` if it is read from the right. */
export interface Start extends Blank {
  right?: number;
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
    const isAtLeft = x < blank.x + START_ZONE;
    best = { ...blank, x: isAtLeft ? blank.x + inset : x, right: x > end - START_ZONE ? end - inset : isAtLeft ? undefined : x };
  }
  return best;
}
