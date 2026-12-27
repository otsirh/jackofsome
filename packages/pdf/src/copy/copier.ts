import {
  PDFArray, PDFCatalog, PDFDict, PDFInvalidObject, PDFName, PDFNull, PDFPageLeaf, PDFPageTree, PDFRawStream, PDFRef, PDFStream,
  type PDFContext, type PDFObject,
} from '@cantoo/pdf-lib';
import { unreadable } from '../objects.ts';
import { withoutNotes } from './notes.ts';

const name = PDFName.of;
const TYPE = name('Type');
/**
 * Some writers' pages are not recognised as such while parsing. The structure
 * for screen readers describes every page of the document, the deleted ones too.
 */
const WHOLE_DOCUMENT = new Set<PDFObject | undefined>(['Page', 'StructTreeRoot', 'StructElem'].map(name));

/**
 * What programs hang on anything in a file, on a drawing, a picture, a font, a note or a field, for themselves and for
 * other programs. Whoever reads the document does not get to see it, and it may hold the very pages that are left out.
 */
const NOT_SHOWN = new Set([
  // What a program keeps for itself. A drawing that was placed in another document brings the whole of Illustrator's own
  // document along here, packed so that no search sees into it. Preview on a Mac has its own copy of every note in the others.
  'PieceInfo', 'AAPL:AKExtras', 'AAPL:PaperKit',
  // Files attached to it, such as the spreadsheet behind a chart. The second name is for a part of what a page draws.
  'AF', 'MCAF',
  // What it is about: a title, an author, the files it was put together from, often a small picture of the first page.
  'Metadata',
  // The file it was taken from: where that is on somebody's computer and, from LaTeX, its title and author too.
  'OPI', 'Ref', 'PTEX.FileName', 'PTEX.InfoDict',
  // Other pictures for the same place, for a printer to choose from. Nobody has seen what is on them.
  'Alternates',
  // Where a button goes in the structure for screen readers or among the parts of a print run. Both are left behind, and lead to all pages.
  'SD', 'Dp',
].map(name));

/**
 * Below these entries the keys are not words of the standard but names that somebody chose: of a picture, of what a box
 * looks like once it is ticked, of a letter, of an ink. A picture may well be called "Metadata", and "AF" stand for
 * Afghanistan. The number says how many steps below.
 */
const NAMES_BELOW = new Map<PDFName, number>([
  [name('Resources'), 2], [name('DR'), 2], [name('AP'), 2], [name('CharProcs'), 1],
  [name('Colorants'), 1], [name('Solidities'), 1], [name('DotGain'), 1],
]);

/**
 * The entries by which one thing in a document leads to another: a note to its page, to its window and to the one that it
 * answers, a button to what it clears, hides, plays or goes to. If that is left out, they lead nowhere.
 */
const LEADS = new Set<PDFName | undefined>([
  'P', 'Parent', 'Popup', 'IRT', 'Kids', 'Dest', 'D', 'B', 'T', 'Fields', 'State', 'Annotation', 'AN', 'TA',
].map(name));

/**
 * Copies objects, and everything they refer to, into another document.
 *
 * pdf-lib has its own copier, but it follows references into pages that were
 * left out: a link or a form field was enough for a deleted page to stay
 * hidden in the new file. Here a reference to a page is either to a page that
 * was asked for, or to nothing. And what programs keep in a file for themselves
 * stays behind, whatever it hangs on.
 *
 * In a damaged file a page may be where a font should be, or a colour, or the
 * layer that something is on. To a reader it is not the same whether there is
 * something of no use or nothing at all: it may take some other font, and then a
 * text is there to read that nobody has seen, or not draw a picture that was
 * there. So in such a place there still is something, but it is empty.
 */
export class Copier {
  private readonly copied = new Map<PDFRef, PDFRef>();
  private readonly pending: [from: PDFRef, to: PDFRef, entry: PDFName | undefined, steps: number][] = [];
  private readonly notTaken: ReadonlySet<PDFName>;
  /** What is there in place of a dictionary that is left out, and in place of a stream. */
  private emptyDict?: PDFRef;
  private emptyStream?: PDFRef;

  constructor(
    private readonly from: PDFContext,
    private readonly to: PDFContext,
    /** Pages to keep, and where each one goes. */
    pages: ReadonlyMap<PDFRef, PDFRef>,
    /** What else belongs to the pages that are left out. */
    private readonly leftOut: ReadonlySet<PDFRef>,
  ) {
    for (const [source, target] of pages) this.copied.set(source, target);
    // If the attached files are still locked, the lock does not come along, and nobody could open them without it.
    this.notTaken = from.trailerInfo.Encrypt ? new Set([...NOT_SHOWN, name('EF'), name('RF')]) : NOT_SHOWN;
  }

  /** Where something went, if anything that was copied led to it. */
  copyOf(ref: PDFRef): PDFRef | undefined {
    return this.copied.get(ref);
  }

  /** `entry` is the one that the object stands under, unless that is a name that somebody chose. */
  copy(object: PDFObject, entry?: PDFName): PDFObject {
    const result = this.convert(object, entry, entry && NAMES_BELOW.get(entry));
    // A list instead of recursion: long chains of references would overflow the stack.
    for (let next = this.pending.pop(); next; next = this.pending.pop()) {
      const [from, to, entry, steps] = next;
      this.to.assign(to, this.convert(this.from.lookup(from)!, entry, steps));
    }
    return result;
  }

  /** `steps` is how far below the object there are names that somebody chose. With 1 they are its own keys, with 0 there are none. */
  private convert(object: PDFObject, entry?: PDFName, steps = 0): PDFObject {
    if (object instanceof PDFRef) return this.reference(object, entry, steps);
    if (object instanceof PDFArray) {
      const array = PDFArray.withContext(this.to);
      for (const item of object.asArray()) array.push(this.convert(item, entry));
      return array;
    }
    if (object instanceof PDFStream) {
      const own = (object instanceof PDFRawStream && withoutNotes(object)) || object;
      // The keys of a stream are never such names. It may stand in their place: where a box to tick has a list of looks, a note has its only one.
      return PDFRawStream.of(this.dictionary(own.dict, 0), own.getContents());
    }
    if (object instanceof PDFDict) return this.dictionary(object, steps);
    // No reader can make anything of it, and that has to stay so: without it, the page may show more than it did. What is
    // written there does not come along, because nobody has seen it.
    if (object instanceof PDFInvalidObject) return unreadable();
    return object;
  }

  private dictionary(source: PDFDict, steps: number): PDFDict {
    const dict = PDFDict.withContext(this.to);
    for (const [key, value] of source.entries()) {
      const isChosen = steps === 1;
      if (!isChosen && this.notTaken.has(key)) continue;
      const copy = this.convert(value, isChosen ? undefined : key, steps > 0 ? steps - 1 : NAMES_BELOW.get(key));
      // To pdf.js a note that says it answers nothing still is an answer, and it does not draw every one of those.
      if (copy !== PDFNull || value === PDFNull) dict.set(key, copy);
    }
    return dict;
  }

  private reference(ref: PDFRef, entry: PDFName | undefined, steps: number): PDFObject {
    const known = this.copied.get(ref);
    if (known) return known;
    const target = this.from.lookup(ref);
    if (this.leftOut.has(ref) || isOfWholeDocument(target)) return LEADS.has(entry) ? PDFNull : this.emptyLike(target);
    const copy = this.to.nextRef();
    this.copied.set(ref, copy);
    // What leads nowhere leads nowhere here either. With null pdf.js would take the colours of a photo from the photo itself.
    if (target) this.pending.push([ref, copy, entry, steps]);
    return copy;
  }

  /** By a reference, as before: of several layers that all have to be shown, pdf.js counts only those. */
  private emptyLike(object: PDFObject | undefined): PDFRef {
    if (object instanceof PDFStream) return (this.emptyStream ??= this.to.register(this.to.stream('')));
    return (this.emptyDict ??= this.to.register(this.to.obj({})));
  }
}

const isOfWholeDocument = (object: PDFObject | undefined): boolean =>
  object instanceof PDFPageLeaf || object instanceof PDFPageTree || object instanceof PDFCatalog || (object instanceof PDFDict && WHOLE_DOCUMENT.has(object.lookup(TYPE)));
