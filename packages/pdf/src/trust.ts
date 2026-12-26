import { PDFArray, PDFDict, PDFName, PDFRef, type PDFObject } from '@cantoo/pdf-lib';
import { integerIn, Misplaced, Unreadable, valueIn, type Around } from './objects.ts';

const name = PDFName.of;
const PAGES = name('Pages');
const KIDS = name('Kids');
const COUNT = name('Count');
const TYPE = name('Type');
const PAGE = name('Page');

/** What a file says at its beginning if it can be shown before all of it has come. */
export interface FastStart {
  /** The number of the object that is one of the pages, and which page that is. */
  object: number;
  index: number;
  /** How many pages there are. */
  count: number;
}

/**
 * Whether pdf.js goes by the list of contents. As soon as it has read the list it looks for the first page and for the last
 * one. If something else is in the place of anything on the way there, it looks through the file by itself, and other
 * versions of the objects may count then. So this goes the same way, and does not look at anything that pdf.js does not
 * come by (`checkFirstPage` and `checkLastPage`, and `getPageDict` and `getAllPageDicts` in its class Catalog).
 */
export function leadsToPages(catalog: PDFDict, around: Around, fast?: FastStart): boolean {
  const top = valueIn(catalog, around, PAGES) as PDFDict;
  const topRef = catalog.get(PAGES);
  /** How many pages there are in a branch, by its reference, as far as that is known. */
  const counts = new Map<PDFObject, number>();
  /** By which reference a branch was found. */
  const refs = new Map<PDFDict, PDFRef>();
  /** What could not be read of the direct children of the list. pdf.js reads all of them at once, from the last one on. */
  const missing = new Map<PDFRef, Unreadable | null>();
  const isPage = (node: PDFDict) => valueIn(node, around, TYPE) === PAGE || !node.get(KIDS, true);
  const remember = (ref: PDFObject | undefined, count: number) => {
    if (ref && !counts.has(ref)) counts.set(ref, count);
  };

  /** Goes to one page. Fails where pdf.js fails. */
  const goTo = (wanted: number): void => {
    if (fast?.index === wanted && isFirst(fast.object)) return;
    const met = new Set<PDFObject | undefined>([topRef]);
    const open: (PDFObject | undefined)[] = [top];
    let index = 0;
    while (open.length > 0) {
      const node = open.pop();
      if (node instanceof PDFRef) {
        const known = counts.get(node);
        if (known !== undefined && index + known <= wanted) {
          index += known;
          continue;
        }
        if (met.has(node)) throw new Unreadable('The list of pages goes in circles');
        met.add(node);
        const reason = missing.get(node);
        if (reason) throw reason;
        const object = around.look(node);
        if (object instanceof PDFDict && !refs.has(object)) refs.set(object, node);
        if (object instanceof PDFDict && isPage(object)) {
          remember(node, 1);
          if (index++ === wanted) return;
        } else {
          open.push(object);
        }
        continue;
      }
      if (!(node instanceof PDFDict)) throw new Unreadable('This is no part of a list of pages');
      const count = integerIn(valueIn(node, around, COUNT)) ?? -1;
      if (count >= 0) {
        remember(node === top ? topRef : refs.get(node), count);
        if (index + count <= wanted) {
          index += count;
          continue;
        }
      }
      const kids = valueIn(node, around, KIDS);
      if (!(kids instanceof PDFArray)) {
        if (!isPage(node)) throw new Unreadable('This is no list of pages');
        if (index++ === wanted) return;
        continue;
      }
      for (const kid of kids.asArray().reverse()) {
        open.push(kid);
        if (node === top && kid instanceof PDFRef && !missing.has(kid)) missing.set(kid, reasonFor(kid));
      }
    }
    throw new Unreadable('There are not so many pages');
  };

  const reasonFor = (ref: PDFRef): Unreadable | null => {
    try {
      around.look(ref);
      return null;
    } catch (error) {
      if (error instanceof Unreadable) return error;
      throw error;
    }
  };

  /** Whether the object that the file names at its beginning is a page. */
  const isFirst = (number: number): boolean => {
    try {
      const ref = PDFRef.of(number);
      const page = around.look(ref);
      if (!(page instanceof PDFDict)) return false;
      const isOne = valueIn(page, around, TYPE) === PAGE || (!page.get(TYPE, true) && !page.get(KIDS, true) && Boolean(page.get(name('Contents'), true)));
      if (isOne) remember(ref, 1);
      return isOne;
    } catch (error) {
      if (error instanceof Unreadable) return false;
      throw error;
    }
  };

  /** Goes through the whole list, up to where it goes wrong. */
  const goToAll = (): void => {
    const met = new Set<PDFObject | undefined>([topRef]);
    const open: { node: PDFDict; next: number }[] = [{ node: top, next: 0 }];
    while (open.length > 0) {
      const branch = open.at(-1)!;
      const kids = valueIn(branch.node, around, KIDS);
      if (!(kids instanceof PDFArray)) return void valueIn(branch.node, around, TYPE);
      if (branch.next >= kids.size()) {
        open.pop();
        continue;
      }
      const kid = kids.get(branch.next++);
      if (kid instanceof PDFRef && met.has(kid)) return;
      met.add(kid);
      const reason = kid instanceof PDFRef ? reasonFor(kid) : null;
      if (reason instanceof Misplaced) throw reason;
      // Only of a page that cannot be read does pdf.js go on with the next one.
      if (reason) continue;
      const node = kid instanceof PDFRef ? around.look(kid) : kid;
      if (!(node instanceof PDFDict)) return;
      if (!isPage(node)) open.push({ node, next: 0 });
    }
  };

  /** Whether nothing else was found on the way. That it leads nowhere is another matter, and no reason to doubt the list. */
  const goes = (go: () => void): { isRight: boolean; isTrusted: boolean } => {
    try {
      go();
      return { isRight: true, isTrusted: true };
    } catch (error) {
      if (!(error instanceof Unreadable)) throw error;
      return { isRight: false, isTrusted: !(error instanceof Misplaced) };
    }
  };

  if (!goes(() => goTo(0)).isTrusted) return false;
  const last = goes(() => {
    const said = integerIn(valueIn(top, around, COUNT));
    if (said === undefined) throw new Unreadable('The list does not say how many pages there are');
    const count = fast?.count ?? said;
    if (count > 1) goTo(count - 1);
  });
  return last.isRight || (last.isTrusted && goes(goToAll).isTrusted);
}
