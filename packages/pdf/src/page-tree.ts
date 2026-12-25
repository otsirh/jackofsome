import {
  PDFArray, PDFCatalog, PDFDict, PDFInvalidObject, PDFName, PDFNumber, PDFPageLeaf, PDFPageTree, PDFRef, PDFStream,
  type PDFContext, type PDFDocument, type PDFObject,
} from '@cantoo/pdf-lib';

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
/** What a page takes from above, unless it says it itself. */
const INHERITED = [RESOURCES, ...['MediaBox', 'CropBox', 'Rotate'].map(name)];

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
 * Leaves out what a page has of the wrong kind, such as `/Annots << >>` from a program that writes all that is empty in
 * the same way. To pdf.js it is nothing. pdf-lib fails on it, or cannot tell what the page draws, and that comes out
 * only when the file is saved.
 */
export function mendEntries(context: PDFContext): void {
  // Content that could not be read stays. Nobody can say that there is nothing in it.
  const isContent = (part: PDFObject | undefined) => [PDFStream, PDFInvalidObject].some((kind) => context.lookup(part) instanceof kind);
  for (const [, node] of context.enumerateIndirectObjects()) {
    if (!(node instanceof PDFPageLeaf || node instanceof PDFPageTree)) continue;
    if (!(node.lookup(ANNOTS) instanceof PDFArray)) node.delete(ANNOTS);
    if (!(node.lookup(RESOURCES) instanceof PDFDict)) node.delete(RESOURCES);
    const contents = node.lookup(CONTENTS);
    const parts = contents instanceof PDFArray ? contents.asArray() : contents ? [node.get(CONTENTS)!] : [];
    if (!parts.every(isContent)) node.set(CONTENTS, context.obj(parts.filter(isContent)));
  }
}

const refOf = (page: PageRef) => page && PDFRef.of(page.num, page.gen);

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
    if (!(node instanceof PDFPageTree) || !(kids instanceof PDFArray) || above.includes(ref)) return null;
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

/** Whatever pdf.js takes for a page: what says that it is one, and what lists nothing. */
function leavesOf(entry: PDFObject | undefined, context: PDFContext, above: PDFDict[] = []): Found[] {
  const ref = entry instanceof PDFRef ? entry : null;
  const dict = context.lookup(entry);
  if (!(dict instanceof PDFDict)) return [];
  const kids = dict.lookup(KIDS);
  if (!kids || (ref && dict.lookup(TYPE) === PAGE)) return isPage(dict) ? [{ ref, dict }] : [];
  // A branch may be listed in several places, but one that is in itself would have no end.
  if (!(kids instanceof PDFArray) || above.includes(dict)) return [];
  return kids.asArray().flatMap((kid) => leavesOf(kid, context, [...above, dict]));
}

/** Something else may have got into the list, a font for one. Made into a page, it would be lost where it is used. */
function isPage(object: PDFObject | undefined): object is PDFDict {
  if (!(object instanceof PDFDict)) return false;
  const type = object.lookup(TYPE);
  return !type || type === PAGE || type === PAGES || object.has(PARENT);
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
 * What a page says, and what it takes from above. That goes by what the page itself says is above it, as in pdf.js,
 * even if the list says otherwise.
 */
function withInherited(page: PDFDict): Map<PDFName, PDFObject> {
  const line = new Set<PDFDict>();
  let node: PDFObject | undefined = page;
  for (; node instanceof PDFDict && !line.has(node); node = node.lookup(PARENT)) line.add(node);
  if (node instanceof PDFInvalidObject) throw new Error('What the pages take from above cannot be read');
  const entries = page.asMap();
  for (const key of INHERITED) {
    for (const node of line) {
      let value = node.get(key, true);
      if (!value) continue;
      // Written once, however many pages take it.
      if (value instanceof PDFDict && node !== page) node.set(key, (value = page.context.register(value)));
      entries.set(key, value);
      // The nearest one counts, also if there is nothing in it.
      break;
    }
  }
  return entries;
}
