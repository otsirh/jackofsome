import { decodePDFRawStream, PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream, PDFRef, type PDFDocument, type PDFObject } from '@cantoo/pdf-lib';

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
      follow(join(parts.map(unpacked)), page.node.Resources(), [unit, 0, 0, unit], 0, walk);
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

function unpacked(stream: PDFObject | undefined): Uint8Array {
  if (!(stream instanceof PDFRawStream)) throw new Error('Not a stream of drawing commands');
  return decodePDFRawStream(stream).decode();
}

/** One after the other, with a line break between: the parts of a page's content may end in the middle of nothing, but not of a word. */
function join(parts: Uint8Array[]): Uint8Array {
  if (parts.length === 1) return parts[0]!;
  const whole = new Uint8Array(parts.reduce((sum, part) => sum + part.length + 1, 0)).fill(10);
  let at = 0;
  for (const part of parts) {
    whole.set(part, at);
    at += part.length + 1;
  }
  return whole;
}

/** What a byte is to the reader of drawing commands: 1 for white space, 2 for a mark that ends a word. */
const KIND = new Uint8Array(256);
for (const byte of [0, 9, 10, 12, 13, 32]) KIND[byte] = 1;
for (const mark of '()<>[]{}/%') KIND[mark.charCodeAt(0)] = 2;

/**
 * Reads drawing commands for the four that decide how large a picture comes out: remember
 * the transformation (q), go back to the remembered one (Q), transform (cm), show a picture or
 * another drawing (Do). Everything else is only stepped over, with care for what may hold any bytes.
 */
function follow(content: Uint8Array, resources: PDFDict | undefined, start: Matrix, depth: number, walk: Walk): void {
  const named = resources?.lookup(name('XObject'));
  if (!(named instanceof PDFDict) || walk.left-- <= 0) return;

  let matrix = start;
  const remembered: Matrix[] = [];
  const numbers: number[] = [];
  // Where the last name stands. Most are names of fonts, and only one before a Do is ever read.
  let [nameFrom, nameTo] = [0, 0];
  const end = content.length;

  for (let at = 0; at < end;) {
    const byte = content[at]!;
    if (KIND[byte] === 1) {
      at++;
    } else if (byte === 0x25) { // % starts a comment, up to the end of the line.
      while (at < end && content[at] !== 10 && content[at] !== 13) at++;
    } else if (byte === 0x28) { // ( starts a text.
      at = afterText(content, at);
    } else if (byte === 0x3c && content[at + 1] !== 0x3c) { // < starts a text written as hex digits, << something else.
      while (at < end && content[at] !== 0x3e) at++;
      at++;
    } else if (byte === 0x2f) { // / starts a name.
      nameFrom = ++at;
      while (at < end && !KIND[content[at]!]) at++;
      nameTo = at;
    } else if (KIND[byte] === 2) {
      at += byte === 0x3c ? 2 : 1;
    } else {
      const from = at;
      while (at < end && !KIND[content[at]!]) at++;
      const number = numberAt(content, from, at);
      if (!Number.isNaN(number)) {
        numbers.push(number);
        continue;
      }
      const word = at - from <= 2 ? String.fromCharCode(...content.subarray(from, at)) : '';
      if (word === 'q') {
        remembered.push(matrix);
      } else if (word === 'Q') {
        matrix = remembered.pop() ?? matrix;
      } else if (word === 'cm' && numbers.length >= 6) {
        matrix = times(numbers.slice(-6, -2) as Matrix, matrix);
      } else if (word === 'Do') {
        const key = name(String.fromCharCode(...content.subarray(nameFrom, nameTo)));
        show(named.get(key), named.lookup(key), resources, matrix, depth, walk);
      } else if (word === 'ID') {
        // A small picture written among the commands. Its data may hold any bytes, so it is skipped to the word that ends it.
        for (at++; at < end; at++) {
          if (content[at] === 0x45 && content[at + 1] === 0x49 && KIND[content[at - 1]!] === 1 && (at + 2 >= end || KIND[content[at + 2]!])) break;
        }
        at += 2;
      }
      numbers.length = 0;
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

/** Where a text in brackets ends. Brackets inside it come in pairs, or after a backslash. */
function afterText(content: Uint8Array, start: number): number {
  let open = 0;
  for (let at = start; at < content.length; at++) {
    const byte = content[at];
    if (byte === 0x5c) at++;
    else if (byte === 0x28) open++;
    else if (byte === 0x29 && --open === 0) return at + 1;
  }
  return content.length;
}

/** The number written in these bytes, or NaN if they are a word. */
function numberAt(content: Uint8Array, from: number, to: number): number {
  let at = from;
  const sign = content[at] === 0x2d ? -1 : 1;
  if (content[at] === 0x2d || content[at] === 0x2b) at++;
  let value = 0;
  let digits = 0;
  let divisor = 0;
  for (; at < to; at++) {
    const byte = content[at]!;
    if (byte === 0x2e && divisor === 0) {
      divisor = 1;
    } else if (byte >= 0x30 && byte <= 0x39) {
      value = value * 10 + byte - 0x30;
      divisor *= 10;
      digits++;
    } else {
      return NaN;
    }
  }
  return digits > 0 ? (sign * value) / (divisor || 1) : NaN;
}
