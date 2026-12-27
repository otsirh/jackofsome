import { PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, PDFString, type PDFObject } from '@cantoo/pdf-lib';

/*
 * A file can have anything anywhere: a word where a number belongs, or a link that leads nowhere.
 * Readers pass over what is not of the kind they expect, and pdf-lib fails at it. With these, what
 * a form says is read the way readers do it: a value of another kind is as good as none.
 */

export const entry = (dict: PDFObject | undefined, name: string): PDFObject | undefined => (dict instanceof PDFDict ? dict.lookup(PDFName.of(name)) : undefined);

/** An object of a form, and then those above it. Each comes once: in a damaged file they may lead in a ring. */
export function* upFrom(dict: PDFDict): Generator<PDFDict> {
  const met = new Set<PDFDict>();
  for (let node: PDFObject | undefined = dict; node instanceof PDFDict && !met.has(node); node = entry(node, 'Parent')) {
    met.add(node);
    yield node;
  }
}

/**
 * What an object of a form says, or else the nearest one above it that says anything. If none does,
 * the next name is tried. An entry that leads nowhere still counts as said, as it does in pdf.js:
 * the file has to agree with the screen.
 */
export function inherited(dict: PDFDict, ...names: string[]): PDFObject | undefined {
  for (const key of names.map((name) => PDFName.of(name))) {
    for (const node of upFrom(dict)) if (node.get(key, true)) return node.lookup(key);
  }
  return undefined;
}

export const number = (value: PDFObject | undefined): number | undefined => (value instanceof PDFNumber ? value.asNumber() : undefined);

/** How many there are of something, or a set of flags. Zero if the file does not say, or says what cannot be. */
export function count(value: PDFObject | undefined): number {
  const said = number(value) ?? 0;
  return Number.isInteger(said) && said > 0 ? said : 0;
}

export function numbers(list: PDFObject | undefined): number[] {
  if (!(list instanceof PDFArray)) return [];
  return list.asArray().flatMap((_, index) => number(list.lookup(index)) ?? []);
}

export function text(value: PDFObject | undefined): string | undefined {
  if (!(value instanceof PDFString || value instanceof PDFHexString)) return undefined;
  const bytes = value.asBytes();
  // The newest way to write text in a PDF, which pdf-lib does not know yet.
  const isUtf8 = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  return isUtf8 ? new TextDecoder().decode(bytes) : value.decodeText();
}

/**
 * A color with every component from 0 to 1. Whoever writes a form by hand may count light up to 255
 * and ink up to 100. Readers cut both off at 1, which is the same for a pure color, but makes any
 * other one too light to be seen on paper.
 */
export function colorOf(components: number[]): number[] {
  const most = Math.max(...components);
  const isCounted = most > 1 && components.every((component) => Number.isInteger(component));
  const scale = !isCounted ? 1 : components.length === 4 && most <= 100 ? 100 : 255;
  return components.map((component) => inRange(component / scale));
}

export const inRange = (component: number): number => Math.min(1, Math.max(0, component));

/** How wide and how high a field is on its page. Undefined if it has no place there, and is not to be seen. */
export function sizeOf(widget: PDFDict): [width: number, height: number] | undefined {
  const rect = entry(widget, 'Rect');
  const sides = numbers(rect);
  if (sides.length !== 4 || (rect as PDFArray).size() !== 4) return undefined;
  const [width, height] = [Math.abs(sides[2]! - sides[0]!), Math.abs(sides[3]! - sides[1]!)];
  return width > 0 && height > 0 ? [width, height] : undefined;
}
