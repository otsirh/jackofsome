import { PDFName, PDFPage, PDFPageLeaf, PDFPageTree, PDFRef, type PDFDocument, type PDFObject } from '@cantoo/pdf-lib';
import { duplicate } from '@jackofsome/pdf/duplicate';

const name = PDFName.of;
const KIDS = name('Kids');
const PAGES = name('Pages');
const PARENT = name('Parent');

/**
 * A file may list one page in several places, and what is drawn on it in one of them is then in all of
 * them. So before such a page is drawn on, each of its places gets a page of its own. The first one keeps
 * the page that was there, because that is where links and bookmarks lead to. Other pages are left as they are.
 */
export function separate(doc: PDFDocument, drawnOn: ReadonlySet<number>): void {
  const pages = doc.getPages();
  const repeated = new Set<PDFPageLeaf>();
  for (const index of drawnOn) {
    const page = pages[index];
    if (page && pages.indexOf(page) !== pages.lastIndexOf(page)) repeated.add(page.node);
  }
  if (repeated.size === 0) return;

  const { catalog, context } = doc;
  const met = new Set<PDFObject>();
  const visit = (ref: PDFRef): void => {
    const branch = context.lookup(ref) as PDFPageTree;
    // The list is always a new one, because branches may share theirs.
    const kids = branch.Kids().clone();
    branch.set(KIDS, kids);
    for (const [index, entry] of kids.asArray().entries()) {
      const kid = context.lookup(entry);
      if (kid instanceof PDFPageTree) {
        // A branch can be in several places as well, and then so are its pages. It gets a copy for each of them but
        // one: the place where the parent that it names lists it.
        if (entry instanceof PDFRef && kid.get(PARENT) === ref && !met.has(kid)) {
          met.add(kid);
          visit(entry);
        } else {
          const copy = PDFPageTree.fromMapWithContext(new Map(kid.entries()), context);
          copy.set(PARENT, ref);
          const own = context.register(copy);
          kids.set(index, own);
          visit(own);
        }
      } else if (kid instanceof PDFPageLeaf && repeated.has(kid)) {
        let page = PDFPage.of(kid, entry as PDFRef, doc);
        if (met.has(kid)) {
          page = duplicate(page);
          kids.set(index, page.ref);
          // This branch may be in several places itself, and then this page is met again.
          repeated.add(page.node);
        }
        met.add(page.node);
        moveUnder(page.node, ref);
      }
    }
  };
  // Whatever it lists has to name it, so it has to be an object of its own.
  if (!(catalog.get(PAGES) instanceof PDFRef)) catalog.set(PAGES, context.register(catalog.Pages()));
  visit(catalog.get(PAGES) as PDFRef);
  // The library remembers the pages it has found.
  doc['pageCache'].invalidate();
}

/**
 * What a page does not say itself, it takes from the branches above it. To stay the same under another
 * branch it has to say all of it, also what holds when nobody says anything: 612 by 792 points, not
 * cropped and not turned.
 */
function moveUnder(page: PDFPageLeaf, branch: PDFRef): void {
  if (page.get(PARENT) === branch) return;
  const said = (key: string) => {
    let nearest: PDFObject | undefined;
    // To pdf.js an empty entry counts too, so it stays one.
    page.ascend((node) => (nearest ??= node.get(name(key), true)));
    return nearest;
  };
  const { context } = page;
  const box = said('MediaBox') ?? context.obj([0, 0, 612, 792]);
  for (const [key, unsaid] of Object.entries({ MediaBox: box, CropBox: box, Rotate: context.obj(0), Resources: context.obj({}) })) {
    page.set(name(key), said(key) ?? unsaid);
  }
  page.set(PARENT, branch);
}
