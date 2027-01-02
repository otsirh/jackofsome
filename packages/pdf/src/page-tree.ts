import {
  PDFArray, PDFCatalog, PDFDict, PDFInvalidObject, PDFName, PDFNull, PDFNumber, PDFPageLeaf, PDFPageTree, PDFRef, PDFStream,
  type PDFContext, type PDFDocument, type PDFObject,
} from '@cantoo/pdf-lib';
import { Word } from './objects.ts';

/** Which object of the file a page is, as pdf.js says it (`page.ref`). Null: the page is not an object of its own. */
export type PageRef = { num: number; gen: number } | null;

const name = PDFName.of;
const TYPE = name('Type');
const PAGE = name('Page');
const PAGES = name('Pages');
const PARENT = name('Parent');
const KIDS = name('Kids');
const COUNT = name('Count');
const CONTENTS = name('Contents');
const RESOURCES = name('Resources');
const ANNOTS = name('Annots');
const MEDIA_BOX = name('MediaBox');
const ROTATE = name('Rotate');
/** What a page takes from above, unless it says it itself. In pdf.js that goes for its notes too. */
const INHERITED = [RESOURCES, ANNOTS, MEDIA_BOX, name('CropBox'), ROTATE];

/**
 * Mends a damaged list of pages, so that the document has the pages that are shown, in the same order, and no others.
 * pdf.js also shows pages that do not say what they are, or that are listed or counted wrong, and in such a file pdf-lib
 * finds other pages, or fails. A list with nothing wrong in it is never changed. If it is not known what is shown, the
 * document has all the pages in the list. Fails if it cannot have the pages that are shown.
 */
export function mendPages(doc: PDFDocument, shown?: PageRef[]): void {
  const { context, catalog } = doc;
  if (!(catalog instanceof PDFDict)) throw new Error('The file does not say where its pages are');
  const listed = catalog instanceof PDFCatalog && pagesIn(catalog.get(PAGES), context);
  if (listed) {
    const same = !shown || (listed.length === shown.length && listed.every((ref, index) => ref === refOf(shown[index]!)));
    if (!same) throw new Error('The pages are not the ones that were shown');
    return;
  }

  const found = leavesOf(catalog.lookup(PAGES), context);
  const pages = shown ? pick(shown, found, context) : found;
  if (!shown && findsAll(doc, pages)) return;
  setPages(doc, pages);
}

/** What came of a list of pages that was made anew. */
export interface Relisted {
  /** How many pages it has. */
  found: number;
  /** Whether there should be others, that are not in the file or cannot be read. */
  lacksPages: boolean;
  /** Whether there is something in the file where one of those should be. */
  isAstray: boolean;
}

/**
 * Lists every page that is in the file, each as an object of its own. This is for a list in which pdf.js does not get to all
 * of them: it goes no further than to a place that leads nowhere, or to a page that it has met before.
 */
export function relist(doc: PDFDocument): Relisted {
  const { context, catalog } = doc;
  if (!(catalog instanceof PDFDict)) throw new Error('The file does not say where its pages are');
  const old = catalog.lookup(PAGES);
  const count = old instanceof PDFDict && old.lookup(COUNT);
  const lost: (PDFObject | undefined)[] = [];
  const pages = leavesOf(old, context, lost);
  setPages(doc, pages);
  return {
    found: pages.length,
    // Whoever takes a page out may leave its place in the list, and count only the others. Then nobody misses it.
    lacksPages: count instanceof PDFNumber ? count.asNumber() > pages.length : lost.length > 0,
    isAstray: lost.some((object) => object instanceof PDFInvalidObject),
  };
}

/** Gives the document a new list, with these pages in it. */
function setPages(doc: PDFDocument, pages: Found[]): void {
  const { context, catalog } = doc;
  const list = PDFPageTree.withContext(context);
  const listRef = context.register(list);
  // What each of them takes from above is read before anything changes: a page may be above another one.
  const leaves = pages.map(({ dict }) => withInherited(dict).set(TYPE, PAGE));
  const refs = pages.map(({ ref }) => ref ?? context.nextRef());
  const last = new Map(refs.map((ref, index) => [ref, index]));
  const repeated = new Set(refs.filter((ref, index) => last.get(ref) !== index));
  const placed = new Set<PDFRef>();
  for (const [index, ref] of refs.entries()) {
    let branch = list;
    let branchRef = listRef;
    if (repeated.has(ref)) {
      // On the way to a page pdf.js looks at all those before it, and takes the list for one that goes in circles if it
      // meets the same page twice. Into a branch it does not look, because that says how many pages it has.
      branch = PDFPageTree.withContext(context, listRef);
      branchRef = context.register(branch);
      list.pushTreeNode(branchRef);
    }
    branch.pushLeafNode(ref);
    // It names the first of its places, because links lead there.
    if (placed.has(ref)) continue;
    placed.add(ref);
    context.assign(ref, PDFPageLeaf.fromMapWithContext(leaves[index]!.set(PARENT, branchRef), context));
  }

  const { trailerInfo } = context;
  const root = trailerInfo.Root instanceof PDFRef ? trailerInfo.Root : context.nextRef();
  const mended = PDFCatalog.fromMapWithContext(catalog.asMap().set(TYPE, name('Catalog')).set(PAGES, listRef), context);
  context.assign(root, mended);
  trailerInfo.Root = root;
  (doc as { catalog: PDFCatalog }).catalog = mended;
}

/**
 * Puts right what a page has of the wrong kind, such as `/Annots << >>` from a program that writes all that is empty in the
 * same way. To pdf.js it is nothing. pdf-lib fails on it, or cannot tell what the page draws, and that comes out only when
 * the file is saved. What could not be read stays: pdf.js does not show such a page, and without it, it would.
 */
export function mendEntries({ context, catalog }: PDFDocument): void {
  dropWords(catalog);
  dropWords(context.lookup(context.trailerInfo.Info));
  catalog.Pages().traverse((page) => {
    if (!(page instanceof PDFPageLeaf)) return;
    takeFromAbove(page);
    dropWords(page);
    const contents = page.lookup(CONTENTS);
    const parts = contents instanceof PDFArray ? contents.asArray() : contents ? [page.get(CONTENTS)!] : [];
    const isContent = (part: PDFObject) => [PDFStream, PDFInvalidObject].some((kind) => context.lookup(part) instanceof kind);
    if (!parts.every(isContent)) page.set(CONTENTS, context.obj(parts.filter(isContent)));
  });
}

/** A word where a value belongs. In what is said of a page, or of the whole file, that is nothing to pdf.js. */
function dropWords(said: PDFObject | undefined): void {
  if (said instanceof PDFDict) for (const [key, value] of said.entries()) if (value instanceof Word) said.delete(key);
}

const refOf = (page: PageRef) => page && PDFRef.of(page.num, page.gen);

/** No program nests pages that deep. pdf-lib makes one more call for every step down, and after some thousands there is no room for more. */
const DEEPEST = 100;

/**
 * The pages in a list. Null if anything in it is not as it has to be. A page or a branch may be listed in several places,
 * and names one of them as its parent.
 */
function pagesIn(list: PDFObject | undefined, context: PDFContext): PDFRef[] | null {
  const met = new Set<PDFDict>();
  const inPlace = new Set<PDFDict>();
  const visit = (ref: PDFObject | undefined, above: PDFRef[]): PDFRef[] | null => {
    const node = context.lookup(ref);
    if (!(ref instanceof PDFRef) || !(node instanceof PDFDict)) return null;
    met.add(node);
    if (node.get(PARENT) === above.at(-1)) inPlace.add(node);
    // In place of the whole list a page is out of place.
    if (node instanceof PDFPageLeaf) return above.length > 0 ? [ref] : null;
    const kids = node.lookup(KIDS);
    if (!(node instanceof PDFPageTree) || !(kids instanceof PDFArray) || above.includes(ref) || above.length > DEEPEST) return null;
    const pages: PDFRef[] = [];
    for (const kid of kids.asArray()) {
      const own = visit(kid, [...above, ref]);
      if (!own) return null;
      for (const page of own) pages.push(page);
    }
    const count = node.lookup(COUNT);
    return count instanceof PDFNumber && count.asNumber() === pages.length ? pages : null;
  };
  const pages = visit(list, []);
  return inPlace.size === met.size ? pages : null;
}

interface Found {
  /** Null if the page is written into the list itself, or stands in its place. */
  ref: PDFRef | null;
  dict: PDFDict;
}

/** Whatever pdf.js takes for a page: what says that it is one, and what lists nothing. All else that is listed goes into `lost`. */
function leavesOf(list: PDFObject | undefined, context: PDFContext, lost: (PDFObject | undefined)[] = []): Found[] {
  const found: Found[] = [];
  /** The branches that the next entry is in, and what is still to come in each of them, the next one last. */
  const line: { branch?: PDFDict; entries: (PDFObject | undefined)[] }[] = [{ entries: [list] }];
  const above = new Set<PDFDict>();
  for (let now = line.at(-1); now; now = line.at(-1)) {
    if (now.entries.length === 0) {
      if (now.branch) above.delete(now.branch);
      line.pop();
      continue;
    }
    const entry = now.entries.pop();
    const ref = entry instanceof PDFRef ? entry : null;
    const dict = context.lookup(entry);
    const kids = dict instanceof PDFDict ? dict.lookup(KIDS) : undefined;
    const isLeaf = dict instanceof PDFDict && (!kids || (ref && dict.lookup(TYPE) === PAGE));
    if (isLeaf && isPage(dict)) {
      found.push({ ref, dict });
    } else if (dict instanceof PDFDict && !isLeaf && kids instanceof PDFArray && !above.has(dict)) {
      // A branch may be listed in several places, but one that is in itself would have no end.
      above.add(dict);
      line.push({ branch: dict, entries: kids.asArray().reverse() });
    } else {
      lost.push(dict);
    }
  }
  return found;
}

/** Something else may have got into the list, a font for one. Made into a page, it would be lost where it is used. */
function isPage(object: PDFObject | undefined): object is PDFDict {
  if (!(object instanceof PDFDict)) return false;
  const type = object.lookup(TYPE);
  return !type || type === PAGE || type === PAGES || object.has(PARENT) || object.has(MEDIA_BOX);
}

/** Whether pdf-lib finds these pages without any help. Not asked with `getPages()`, which remembers what it has found. */
function findsAll({ catalog }: PDFDocument, pages: Found[]): boolean {
  const own: PDFRef[] = [];
  try {
    catalog.Pages().traverse((node, ref) => {
      if (node instanceof PDFPageLeaf) own.push(ref);
    });
  } catch {
    return false;
  }
  return own.length === pages.length && own.every((ref, index) => ref === pages[index]!.ref);
}

/** The pages that are shown, out of those in the file. */
function pick(shown: PageRef[], found: Found[], context: PDFContext): Found[] {
  // Those without a number cannot be told apart. They are taken in their order, and there have to be as many as are shown.
  const unnumbered = found.filter(({ ref }) => !ref);
  const pages = shown.map((page) => {
    const ref = refOf(page);
    const dict = ref ? context.lookup(ref) : unnumbered.shift()?.dict;
    if (!isPage(dict)) throw new Error('Not all of the pages that were shown can be read');
    return { ref, dict };
  });
  if (unnumbered.length > 0) throw new Error('The pages are not the ones that were shown');
  return pages;
}

/**
 * A page and what is above it, one after the other. That goes by what each of them says itself, as in pdf.js, even if the
 * list says otherwise.
 */
function lineOf(page: PDFDict): PDFDict[] {
  const line = new Set<PDFDict>();
  let node: PDFObject | undefined = page;
  for (; node instanceof PDFDict && !line.has(node); node = node.lookup(PARENT)) line.add(node);
  if (node instanceof PDFInvalidObject) throw new Error('What the pages take from above cannot be read');
  return [...line];
}

/** What a page says, and what it takes from above. */
function withInherited(page: PDFDict): Map<PDFName, PDFObject> {
  takeFromAbove(page);
  const entries = page.asMap();
  const line = lineOf(page);
  for (const key of INHERITED) {
    const node = line.find((node) => node.get(key, true));
    let value = node?.get(key, true);
    if (!node || !value) continue;
    // Written once, however many pages take it.
    if (value instanceof PDFDict && node !== page) node.set(key, (value = page.context.register(value)));
    entries.set(key, value);
  }
  return entries;
}

/**
 * Has the page say itself what pdf.js takes for it from above, wherever pdf-lib would take something else. For both of them
 * the nearest counts that says anything, but pdf-lib passes over a null, and to pdf.js that says that there is nothing. And
 * pdf.js puts all lists of resources together. By the standard the nearest one counts alone, so without the others a text
 * would come out in another font than the one in which it was shown, or in other letters.
 */
function takeFromAbove(page: PDFDict): void {
  const { context } = page;
  const line = lineOf(page);
  const said = (key: PDFName) => line.flatMap((node) => node.get(key, true) ?? []);
  for (const key of INHERITED) {
    const entries = said(key);
    if (entries.length === 0) continue;
    const [nearest, ...others] = entries.map((entry) => context.lookup(entry));
    // pdf.js then gives up on the page, wherever in the line that is.
    const lost = entries.find((entry) => context.lookup(entry) instanceof PDFInvalidObject);
    if (lost) {
      page.set(key, lost);
    } else if (key === RESOURCES) {
      const above = others.reverse().flatMap((list) => (list instanceof PDFDict ? [...list.asMap()] : []));
      const own = nearest instanceof PDFDict ? nearest.asMap() : undefined;
      // If it is no list, the page has nothing to draw with, and must not get it now: so it has none of each kind.
      const all = new Map([...above.map(([kind, list]) => [kind, own ? list : context.obj({})] as const), ...(own ?? [])]);
      if (!own || all.size > own.size) page.set(key, PDFDict.fromMapWithContext(all, context));
    } else if (key === ANNOTS) {
      // Each page gets a list of its own: a note that is put on one of them is not on the others.
      if (!(nearest instanceof PDFArray)) page.set(key, context.obj([]));
      else if (!page.has(key)) page.set(key, nearest.clone());
    } else if (!nearest || nearest === PDFNull || nearest instanceof Word) {
      // The size of a letter, and no turn. What is cut off is up to the size.
      const sheet = () => context.obj([0, 0, 612, 792]);
      page.set(key, key === ROTATE ? context.obj(0) : key === MEDIA_BOX ? sheet() : said(MEDIA_BOX)[0] ?? sheet());
    }
  }
}
