import { PDFArray, PDFDict, PDFHexString, PDFName, PDFString, type PDFDocument, type PDFObject } from '@cantoo/pdf-lib';
import { integerIn } from '../objects.ts';

const name = PDFName.of;

/** A name or a text, whichever way it is written. pdf-lib does not know yet that since PDF 2.0 this may be UTF-8 too. */
export function textIn(object: PDFObject | undefined): string | undefined {
  if (!(object instanceof PDFName || object instanceof PDFString || object instanceof PDFHexString)) return undefined;
  const bytes = object.asBytes();
  return bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? new TextDecoder().decode(bytes) : object.decodeText();
}

/** Gives out each name once. Whoever asks for one that is taken gets it with a number. */
export class FreeNames {
  private readonly taken: Set<string>;
  /** The next number for each name. Without it, every one of a thousand copies of a form would count from the beginning. */
  private readonly next = new Map<string, number>();

  constructor(taken: Iterable<string> = []) {
    this.taken = new Set(taken);
  }

  take(wanted: string): string {
    let free = wanted;
    for (let number = this.next.get(wanted) ?? 2; this.taken.has(free); number++) {
      free = `${wanted}_${number}`;
      this.next.set(wanted, number + 1);
    }
    this.taken.add(free);
    return free;
  }
}

/** `sr-Latn-RS`. Some programs write `bg_BG`, and some a zero at the end. What may follow could be anything, so it is not taken. */
const LANGUAGE = /^([a-z]{2,3})(?:[-_]([a-z]{4}))?(?:[-_]([a-z]{2}|\d{3}))?(?=$|[-_\0])/i;

/** A language, the letters that it is written with, and where it is spoken, as far as this says so. */
export const languageIn = (object: PDFObject | undefined): (string | undefined)[] => LANGUAGE.exec(textIn(object) ?? '')?.slice(1) ?? [];

/**
 * All that a tree of names leads to, in its order, each with its name. The tree may have any number of levels. In a damaged
 * file a name may be missing, and a branch may lead back to where it hangs.
 */
export function* namesIn(tree: PDFObject | undefined): Generator<[name: string | undefined, value: PDFObject]> {
  for (const [key, value] of pairsIn(tree, 'Names')) yield [textIn(key), value];
}

/** The same for a tree of numbers. */
export function* numbersIn(tree: PDFObject | undefined): Generator<[number: number, value: PDFObject]> {
  for (const [key, value] of pairsIn(tree, 'Nums')) {
    const number = integerIn(key);
    if (number !== undefined) yield [number, value];
  }
}

function* pairsIn(tree: PDFObject | undefined, list: 'Names' | 'Nums'): Generator<[key: PDFObject | undefined, value: PDFObject]> {
  const open = [tree];
  const seen = new Set<PDFObject>();
  while (open.length > 0) {
    const node = open.pop();
    if (!(node instanceof PDFDict) || seen.has(node)) continue;
    seen.add(node);
    const pairs = node.lookup(name(list));
    for (let index = 0; pairs instanceof PDFArray && index + 1 < pairs.size(); index += 2) {
      const value = pairs.lookup(index + 1);
      if (value) yield [pairs.lookup(index), value];
    }
    const kids = node.lookup(name('Kids'));
    // From the last to the first, because the one that is put in last is looked at next.
    for (let index = kids instanceof PDFArray ? kids.size() - 1 : -1; index >= 0; index--) open.push((kids as PDFArray).lookup(index));
  }
}

/** Named places in the document, which links and bookmarks often use instead of pages. */
export function placesIn({ catalog }: PDFDocument): Map<string, PDFObject> {
  const found = new Map<string, PDFObject>();
  const old = catalog.lookup(name('Dests'));
  if (old instanceof PDFDict) for (const key of old.keys()) found.set(key.decodeText(), old.lookup(key)!);

  const names = catalog.lookup(name('Names'));
  const listed = names instanceof PDFDict ? namesIn(names.lookup(name('Dests'))) : [];
  for (const [key, value] of listed) if (key !== undefined) found.set(key, value);
  return found;
}

/** Where a link or a bookmark leads, by itself or by a name: a page, and what of it is to be seen. */
export function placeOf(destination: PDFObject | undefined, places: ReadonlyMap<string, PDFObject>): PDFArray | undefined {
  const named = textIn(destination);
  const found = named === undefined ? destination : places.get(named);
  const place = found instanceof PDFDict ? found.lookup(name('D')) : found;
  return place instanceof PDFArray ? place : undefined;
}
