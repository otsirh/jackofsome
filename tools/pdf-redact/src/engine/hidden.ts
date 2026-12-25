import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { overlap, rectFrom, type Point, type Rect } from '../boxes.ts';

/** Relative width of a string; only ratios between results matter. Passed in because only the browser can measure. */
export type Measure = (text: string, fontFamily: string) => number;

type Matrix = [number, number, number, number, number, number];
type TextItem = Extract<Awaited<ReturnType<PDFPageProxy['getTextContent']>>['items'][number], { str: string }>;

/** The parts of a pdf.js annotation that say something; its own types say `any`. */
interface Annotation {
  subtype?: string;
  rect?: number[];
  fieldValue?: string | string[] | null;
  options?: { exportValue: string | null; displayValue: string | null }[];
  contentsObj?: { str?: string };
  titleObj?: { str?: string };
  textContent?: string[];
  unsafeUrl?: string;
}

export interface PageText {
  /** What the boxes cover, a line at a time: the finished file is searched for it. */
  hidden: string[];
  /** The rest of what the page says. As a picture it still shows all of it. */
  shown: string;
}

/** Stands where covered text was taken out, so that what was on either side of it does not read as one word. */
const GAP = '\0';

/**
 * The text of a page, apart by whether a box covers it. Besides the text of the page itself, also
 * what a form field or a note says. A scanned page has no text to find, only a picture of it.
 */
export async function textOf(page: PDFPageProxy, boxes: Rect[], measure: Measure): Promise<PageText> {
  const viewport = page.getViewport({ scale: 1 });
  const covered = ({ x, y }: Point) => boxes.some((box) => x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height);
  const found: string[] = [];
  let shown = '';
  let line = '';
  const endLine = () => {
    if (line) shown += GAP;
    found.push(line);
    line = '';
  };

  const { items, styles } = await page.getTextContent();
  for (const item of items) {
    if (!('str' in item)) continue;
    const chars = Array.from(item.str);
    const style = styles[item.fontName];
    const middles = letters(item, chars, style?.vertical ?? false, style?.fontFamily ?? 'serif', viewport.transform as Matrix, measure);
    chars.forEach((char, index) => {
      if (covered(middles[index]!)) return void (line += char);
      endLine();
      shown += char;
    });
    if (item.hasEOL) endLine();
  }
  endLine();

  for (const annotation of (await page.getAnnotations()) as Annotation[]) {
    if (annotation.rect?.length !== 4) continue;
    const [left, bottom, right, top] = annotation.rect as [number, number, number, number];
    const [x1, y1] = viewport.convertToViewportPoint(left, bottom) as [number, number];
    const [x2, y2] = viewport.convertToViewportPoint(right, top) as [number, number];
    const area = rectFrom({ x: x1, y: y1 }, { x: x2, y: y2 });
    // A box that only brushes against a field hides none of it.
    const touched = boxes.some((box) => {
      const shared = overlap(box, area);
      return shared.width > Math.min(2, area.width / 2) && shared.height > Math.min(2, area.height / 2);
    });
    if (touched) found.push(...annotationTexts(annotation));
    // Of the others, a picture of the page shows the ones that are text on it. A note is only a mark there.
    else if (annotation.subtype === 'Widget' || annotation.subtype === 'FreeText') shown += GAP + annotationTexts(annotation).join(GAP);
  }
  // Once each: a field says what it holds in more than one way.
  return { hidden: [...new Set(found.map(tidy))].filter(Boolean), shown };
}

/** What an annotation says: a note and who wrote it, a typed text, what a form field holds, where a link leads. A line at a time. */
export function annotationTexts({ subtype, fieldValue, options, contentsObj, titleObj, textContent, unsafeUrl }: Annotation): string[] {
  const values = [fieldValue ?? []].flat();
  const shown = (options ?? []).filter((option) => values.includes(option.exportValue ?? '')).map((option) => option.displayValue);
  // In a form field the title is the name of the field, not of a person.
  const author = subtype === 'Widget' ? undefined : titleObj?.str;
  return [...values, ...shown, contentsObj?.str, author, ...(textContent ?? []), unsafeUrl]
    .filter((text): text is string => typeof text === 'string')
    .flatMap((text) => text.split(/[\r\n]+/));
}

/** Without what the edge of a box catches by chance: the spaces and punctuation at the ends. */
export function tidy(text: string): string {
  return text.replace(/\s+/g, ' ').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
}

/**
 * Where the middle of each letter is. pdf.js says where a piece of text starts and how long it is,
 * but not where its letters are. So the length is shared out among them by how wide they are in an
 * ordinary font: close enough to tell which words a box covers.
 */
function letters(item: TextItem, chars: string[], vertical: boolean, family: string, toView: Matrix, measure: Measure): Point[] {
  const [a, b, c, d, e, f] = multiply(toView, item.transform as Matrix);
  // Text runs along the first axis of its own space, or down the second one in vertical writing.
  const run = vertical ? [-c, -d] as const : [a, b] as const;
  const scale = Math.hypot(...run);
  const length = (vertical ? item.height : item.width) * Math.hypot(toView[0], toView[1]);
  // Small letters reach about 0.6 of the font size above the line, so this is the middle of them.
  const start = vertical ? { x: e, y: f } : { x: e + c * 0.3, y: f + d * 0.3 };

  let widths = chars.map((char) => measure(char, family));
  let whole = widths.reduce((sum, width) => sum + width, 0);
  if (!(whole > 0)) [widths, whole] = [chars.map(() => 1), chars.length];
  let before = 0;
  return widths.map((width) => {
    const middle = ((before + width / 2) / whole) * length;
    before += width;
    // The letters of Arabic and Hebrew come in the order they are read, while the piece starts at its left end.
    const along = (item.dir === 'rtl' ? length - middle : middle) / scale;
    return { x: start.x + run[0] * along, y: start.y + run[1] * along };
  });
}

/** The matrix that applies `inner` first and `outer` second (PDF convention). */
function multiply(outer: Matrix, inner: Matrix): Matrix {
  const [a, b, c, d, e, f] = outer;
  const [g, h, i, j, k, l] = inner;
  return [a * g + c * h, b * g + d * h, a * i + c * j, b * i + d * j, a * k + c * l + e, b * k + d * l + f];
}
