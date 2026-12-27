import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream, PDFRef, type PDFDocument, type PDFObject } from '@cantoo/pdf-lib';
import { Commands, joined, unpacked } from '@jackofsome/pdf/content';

const name = PDFName.of;

/** How large a picture is shown, in inches. */
export interface Shown {
  width: number;
  height: number;
}

/**
 * The sheet that every page is measured against, in points: as wide as Letter and as tall as
 * A4. A page is read on a screen or printed to fit, whatever size its file gives it, and a
 * phone makes each page as large as the photo on it: a metre or more.
 */
const SHEET = { short: 612, long: 842 };

/** How many inches one unit of a box takes once the box is fitted to the sheet. */
export function unitOnSheet(width: number, height: number): number {
  return Math.min(SHEET.long / Math.max(width, height), SHEET.short / Math.min(width, height)) / 72;
}

/** Where one step to the right and one step up end after a transformation. Where it moves things does not matter here. */
type Matrix = [number, number, number, number];
/** The first one applied first. */
const times = ([a, b, c, d]: Matrix, [e, f, g, h]: Matrix): Matrix => [a * e + b * g, a * f + b * h, c * e + d * g, c * f + d * h];

/** A drawing may show drawings that show drawings. Deeper than this, or more often, is not a document any more. */
const DEEPEST = 12;
const MOST = 20_000;

/**
 * The largest size each picture is shown at on the pages. A picture that is missing from the
 * answer is shown somewhere this does not look: in a note on a page, a pattern, a letter of a font.
 */
export function shownSizes(doc: PDFDocument): Map<PDFRef, Shown> {
  const walk: Walk = { shown: new Map(), left: MOST };
  for (const page of doc.getPages()) {
    try {
      const { width, height } = page.getCropBox();
      const unit = unitOnSheet(Math.abs(width), Math.abs(height));
      if (!(unit > 0 && unit < Infinity)) continue;
      const contents = page.node.Contents();
      const parts = contents instanceof PDFArray ? contents.asArray().map((part) => doc.context.lookup(part)) : [contents];
      follow(joined(parts.map((part) => unpacked(part))), page.node.Resources(), [unit, 0, 0, unit], 0, walk);
    } catch {
      // A page that cannot be followed says nothing about its pictures.
    }
  }
  return walk.shown;
}

interface Walk {
  shown: Map<PDFRef, Shown>;
  /** How many more drawings will be followed. */
  left: number;
}

/**
 * Goes through drawing commands for the four that decide how large a picture comes out: remember
 * the transformation (q), go back to the remembered one (Q), transform (cm), show a picture or
 * another drawing (Do).
 */
function follow(content: Uint8Array, resources: PDFDict | undefined, start: Matrix, depth: number, walk: Walk): void {
  const named = resources?.lookup(name('XObject'));
  if (!(named instanceof PDFDict) || walk.left-- <= 0) return;

  let matrix = start;
  const remembered: Matrix[] = [];
  const commands = new Commands(content);
  for (let command = commands.next(); command; command = commands.next()) {
    if (commands.lacks) continue;
    if (command === 'q') {
      remembered.push(matrix);
    } else if (command === 'Q') {
      matrix = remembered.pop() ?? matrix;
    } else if (command === 'cm' && commands.numbers.length >= 6) {
      matrix = times(commands.numbers.slice(-6, -2) as Matrix, matrix);
    } else if (command === 'Do') {
      const key = name(commands.name);
      show(named.get(key), named.lookup(key), resources, matrix, depth, walk);
    }
  }
}

function show(ref: PDFObject | undefined, object: PDFObject | undefined, resources: PDFDict | undefined, matrix: Matrix, depth: number, walk: Walk): void {
  if (!(ref instanceof PDFRef) || !(object instanceof PDFRawStream)) return;
  const kind = object.dict.lookup(name('Subtype'));
  if (kind === name('Image')) {
    // A picture fills a square of one by one, so the transformation alone says how large it comes out.
    const known = walk.shown.get(ref);
    walk.shown.set(ref, {
      width: Math.max(known?.width ?? 0, Math.hypot(matrix[0], matrix[1])),
      height: Math.max(known?.height ?? 0, Math.hypot(matrix[2], matrix[3])),
    });
  } else if (kind === name('Form') && depth < DEEPEST) {
    const own = object.dict.lookup(name('Matrix'));
    const values = own instanceof PDFArray ? own.asArray().map((value) => (value instanceof PDFNumber ? value.asNumber() : NaN)) : [1, 0, 0, 1];
    if (values.slice(0, 4).some(Number.isNaN)) return;
    const inner = object.dict.lookup(name('Resources'));
    let content: Uint8Array;
    try {
      content = unpacked(object);
    } catch {
      return;
    }
    // An old file may leave a drawing without a list of its own, and mean the list of the page it is on.
    follow(content, inner instanceof PDFDict ? inner : resources, times(values.slice(0, 4) as Matrix, matrix), depth + 1, walk);
  }
}
