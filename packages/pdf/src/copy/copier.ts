import {
  PDFArray, PDFCatalog, PDFDict, PDFName, PDFNull, PDFPageLeaf, PDFPageTree, PDFRawStream, PDFRef, PDFStream,
  type PDFContext, type PDFObject,
} from '@cantoo/pdf-lib';

const TYPE = PDFName.of('Type');
/**
 * Some writers' pages are not recognised as such while parsing. The structure
 * for screen readers describes every page of the document, the deleted ones too.
 */
const WHOLE_DOCUMENT = new Set<PDFObject | undefined>(['Page', 'StructTreeRoot', 'StructElem'].map(PDFName.of));

/**
 * Copies objects, and everything they refer to, into another document.
 *
 * pdf-lib has its own copier, but it follows references into pages that were
 * left out: a link or a form field was enough for a deleted page to stay
 * hidden in the new file. Here a reference to a page is either to a page that
 * was asked for, or null.
 */
export class Copier {
  private readonly copied = new Map<PDFRef, PDFRef>();
  private readonly pending: [PDFRef, PDFRef][] = [];

  constructor(
    private readonly from: PDFContext,
    private readonly to: PDFContext,
    /** Pages to keep, and where each one goes. */
    pages: ReadonlyMap<PDFRef, PDFRef>,
    /** What else belongs to the pages that are left out. A reference to any of it becomes null too. */
    private readonly leftOut: ReadonlySet<PDFRef>,
  ) {
    for (const [source, target] of pages) this.copied.set(source, target);
  }

  /** Where something went, if anything that was copied led to it. */
  copyOf(ref: PDFRef): PDFRef | undefined {
    return this.copied.get(ref);
  }

  copy(object: PDFObject): PDFObject {
    const result = this.convert(object);
    // A list instead of recursion: long chains of references would overflow the stack.
    for (let next = this.pending.pop(); next; next = this.pending.pop()) {
      this.to.assign(next[1], this.convert(this.from.lookup(next[0])!));
    }
    return result;
  }

  private convert(object: PDFObject): PDFObject {
    if (object instanceof PDFRef) return this.reference(object);
    if (object instanceof PDFArray) {
      const array = PDFArray.withContext(this.to);
      for (const item of object.asArray()) array.push(this.convert(item));
      return array;
    }
    if (object instanceof PDFStream) return PDFRawStream.of(this.dictionary(object.dict), object.getContents());
    if (object instanceof PDFDict) return this.dictionary(object);
    return object;
  }

  private dictionary(source: PDFDict): PDFDict {
    const dict = PDFDict.withContext(this.to);
    for (const [key, value] of source.entries()) dict.set(key, this.convert(value));
    return dict;
  }

  private reference(ref: PDFRef): PDFObject {
    const known = this.copied.get(ref);
    if (known) return known;
    if (this.leftOut.has(ref)) return PDFNull;
    const target = this.from.lookup(ref);
    if (!target || target instanceof PDFPageLeaf || target instanceof PDFPageTree || target instanceof PDFCatalog) return PDFNull;
    if (target instanceof PDFDict && WHOLE_DOCUMENT.has(target.lookup(TYPE))) return PDFNull;
    const copy = this.to.nextRef();
    this.copied.set(ref, copy);
    this.pending.push([ref, copy]);
    return copy;
  }
}
