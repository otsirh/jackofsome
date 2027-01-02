import { PDFArray, PDFBool, PDFDict, PDFHexString, PDFName, PDFNull, PDFNumber, PDFRawStream, PDFRef, PDFString, type PDFContext, type PDFObject } from '@cantoo/pdf-lib';
import { unpacked } from '../content.ts';
import { integerIn } from '../objects.ts';
import type { Copier } from './copier.ts';
import { languageIn, textIn } from './names.ts';

const name = PDFName.of;
const names = (words: string): PDFName[] => words.split(' ').filter(Boolean).map((word) => name(word));

/** What is said of an element of the structure, in the words of the standard, for the new document. */
export interface Said {
  kind: PDFName;
  /** The list that this kind is from, by its address, if it is not the first one of the standard. */
  space?: string;
  /** Whether a reader can know what this kind is. Otherwise some program made it up. */
  isKnown: boolean;
  /** Empty if none is said. */
  language: string;
  attributes: Attributes[];
  /** What is there to be read in place of all that is in it, or is about all of it. */
  words: [PDFName, PDFObject][];
  /** The one that other elements call it by. */
  id?: string;
}

/** What one list of attributes says. */
export interface Attributes {
  /** What holds for any part of the element, and together with what is about all of it. */
  some: PDFDict;
  all: PDFDict;
  /** How many rows a cell of a table takes up, and the ids of the cells that are its heading. */
  rows?: number;
  heads?: string[];
}

/** The kinds that the standard has had from the beginning (ISO 32000-1, 14.8.4). */
const KINDS = new Set(names(
  'Document Part Art Sect Div BlockQuote Caption TOC TOCI Index NonStruct Private P H H1 H2 H3 H4 H5 H6 L LI Lbl LBody Table TR TH TD THead TBody TFoot '
  + 'Span Quote Note Reference BibEntry Code Link Annot Ruby RB RT RP Warichu WT WP Figure Formula Form',
));
/** Those that came with PDF 2.0. There may be a heading of any level there, too. */
const NEW_KINDS = new Set(names('DocumentFragment Aside Title FENote Sub Em Strong Artifact'));
const HEADING = /^\/H\d+$/;
/** Where PDF 2.0 has its kinds, and those for the parts of a formula. Any other list is one that a program has for itself. */
const [NEW, MATH] = ['http://iso.org/pdf2/ssn', 'http://www.w3.org/1998/Math/MathML'];

/**
 * What is taken, out of all that a program may say of an element. Everything else stays behind: what a program keeps for itself
 * (`R`, `UserProperties`, `Metadata`, `Info`), files (`AF`, except for how a formula is to be read), what leads to other elements
 * (`Ref`), and whatever a later standard may add. Nobody can say what is in that.
 */
const WORDS = names('T Alt ActualText E Phoneme PhoneticAlphabet');
/** The same for the attributes, by what they are for: those that hold for any part of an element, and those that are about all of it. */
const ATTRIBUTES = new Map(Object.entries({
  Layout: [
    'Placement WritingMode BackgroundColor BorderColor BorderStyle BorderThickness Color Padding SpaceBefore SpaceAfter StartIndent EndIndent TextIndent TextAlign '
    + 'BlockAlign InlineAlign TBorderStyle TPadding LineHeight BaselineShift TextPosition TextDecorationType TextDecorationColor TextDecorationThickness RubyAlign '
    + 'RubyPosition GlyphOrientationVertical ColumnCount ColumnGap ColumnWidths',
    'BBox Width Height',
  ],
  List: ['ListNumbering', ''],
  Table: ['ColSpan Scope', 'Summary Short'],
  PrintField: ['Role Checked checked', 'Desc'],
  Artifact: ['Type Subtype', 'BBox'],
  FENote: ['NoteType', ''],
  MSFT_Office: ['', 'MSFT_MathML'],
}).map(([owner, lists]) => [name(owner), lists.map((list) => names(list))]));

const [KIND, SPACE, LIST, OWNER, FORMULA, NON_STRUCT, TABLE] = [name('S'), name('NS'), name('NS'), name('O'), name('Formula'), name('NonStruct'), name('Table')];
/** How many rows a cell takes up, and which cells are its heading. */
export const [ROWS, HEADS] = [name('RowSpan'), name('Headers')];

/** No element has as many attributes or files, and no attribute as many numbers. In a file made for it each of very many elements could lead to one endless list. */
const FEW = 100;
/** What a program calls a kind may stand for something that stands for something else. In a damaged file that may go round and round. */
const LONGEST = 50;

/** Reads what a document says of its elements. Nothing that it gives back leads to that document. */
export class Describer {
  private readonly kinds?: PDFDict;
  private readonly classes?: PDFDict;
  /** What was read of each list of attributes, and of each file. Many elements may share one. */
  private readonly read = new Map<PDFDict, Attributes | undefined>();
  private readonly files = new Map<PDFRawStream, PDFRef | undefined>();

  /** `root` is that of the structure. */
  constructor(root: PDFDict, private readonly copier: Copier, private readonly to: PDFContext, private readonly hasLockedFiles: boolean) {
    const [kinds, classes] = [root.lookup(name('RoleMap')), root.lookup(name('ClassMap'))];
    if (kinds instanceof PDFDict) this.kinds = kinds;
    if (classes instanceof PDFDict) this.classes = classes;
  }

  describe(element: PDFDict): Said {
    const what = this.kindOf(element);
    const words = WORDS.flatMap((key): Said['words'] => {
      const value = element.lookup(key);
      return isText(value) || value instanceof PDFName ? [[key, this.copier.copy(element.get(key)!)]] : [];
    });
    const files = what.kind === FORMULA ? this.filesOf(element) : [];
    if (files.length > 0) words.push([name('AF'), this.to.obj(files)]);
    const [language, id] = [element.lookup(name('Lang')), element.lookup(name('ID'))];
    return { ...what, attributes: this.attributesOf(element), words, language: languageIn(isShort(language) ? language : undefined).filter(Boolean).join('-'), id: shortTextIn(id) };
  }

  /**
   * What kind of thing it is. A program may have a name of its own for it, and says in a list what that stands for. Two documents
   * can mean different things by one name, and it may tell more than a stranger should know. So here it is called what it stands for.
   */
  private kindOf(element: PDFDict): Pick<Said, 'kind' | 'space' | 'isKnown'> {
    const given = element.lookup(KIND);
    const own = given instanceof PDFName ? given : NON_STRUCT;
    let [kind, space]: [PDFName, PDFObject | undefined] = [own, element.lookup(SPACE)];
    for (let step = 0; step < LONGEST; step++) {
      // Since PDF 2.0 each list of kinds says itself what those stand for. Most documents say it in the old way too, for readers that know no other.
      const rules = space instanceof PDFDict ? space.lookup(name('RoleMapNS')) : undefined;
      let next = this.kinds?.lookup(kind) ?? (rules instanceof PDFDict ? rules.lookup(kind) : undefined);
      let list: PDFObject | undefined;
      if (next instanceof PDFArray) [next, list] = [next.lookup(0), next.lookup(1)];
      if (!(next instanceof PDFName)) return inSpace(kind, space);
      [kind, space] = [next, list];
      if (KINDS.has(kind)) return inSpace(kind);
    }
    return inSpace(own);
  }

  /** Those of its classes, and after them its own, which count for more. */
  private attributesOf(element: PDFDict): Attributes[] {
    const classes = listOf(element.lookup(name('C'))).flatMap((one) => (one instanceof PDFName ? listOf(this.classes?.lookup(one)) : []));
    const lists = [...classes.slice(0, FEW), ...listOf(element.lookup(name('A')))].flatMap((list) => {
      const dict = list instanceof PDFRawStream ? list.dict : list;
      if (!(dict instanceof PDFDict)) return [];
      if (!this.read.has(dict)) this.read.set(dict, this.readAttributes(dict));
      return this.read.get(dict) ?? [];
    });
    // Where two of them say the same thing, some readers go by the first and others by the last. So only the one that counts says it.
    const met = new Map<PDFObject | undefined, Set<PDFName>>();
    return lists.toReversed().map((list) => {
      const owner = list.all.get(OWNER);
      const taken = met.get(owner);
      const left = taken ? this.without(list, taken) : list;
      met.set(owner, new Set([...(taken ?? []), ...saidIn(left)]));
      return left;
    }).toReversed();
  }

  private without({ some, all, rows, heads }: Attributes, keys: ReadonlySet<PDFName>): Attributes {
    const rest = (dict: PDFDict) => {
      const own = dict.clone(this.to);
      for (const key of keys) own.delete(key);
      return own;
    };
    return { some: rest(some), all: rest(all), ...(!keys.has(ROWS) && { rows }), ...(!keys.has(HEADS) && { heads }) };
  }

  private readAttributes(dict: PDFDict): Attributes | undefined {
    const owner = dict.lookup(OWNER);
    const [some, more] = ATTRIBUTES.get(owner as PDFName) ?? [];
    if (!some || !more) return undefined;
    const found: Attributes = { some: this.to.obj({ O: owner }), all: this.to.obj({ O: owner }) };
    for (const key of some) {
      const value = this.plain(dict.lookup(key));
      for (const list of value ? [found.some, found.all] : []) list.set(key, value!);
    }
    for (const key of more) {
      const value = isText(dict.lookup(key)) ? this.copier.copy(dict.get(key)!) : this.plain(dict.lookup(key));
      if (value) found.all.set(key, value);
    }
    if (owner === TABLE) {
      found.rows = integerIn(dict.lookup(ROWS));
      found.heads = listOf(dict.lookup(HEADS)).flatMap((id) => shortTextIn(id) ?? []);
    }
    return found;
  }

  /** A number, a word of the standard, or a few of them in a list. Nothing else, for instance no text. */
  private plain(object: PDFObject | undefined, depth = 2): PDFObject | undefined {
    if (object instanceof PDFName || object instanceof PDFNumber || object instanceof PDFBool) return object;
    if (!(object instanceof PDFArray) || object.size() > FEW || depth === 0) return undefined;
    const parts = listOf(object).map((part) => (part === PDFNull ? part : this.plain(part, depth - 1)));
    return parts.every(Boolean) ? this.to.obj(parts) : undefined;
  }

  /** How a formula is to be read. That is written in a language for formulas, and attached to it as a file, which has a name and a date of its own. */
  private filesOf(element: PDFDict): PDFRef[] {
    if (this.hasLockedFiles) return [];
    return listOf(element.lookup(name('AF'))).flatMap((file) => {
      if (!(file instanceof PDFDict) || file.lookup(name('AFRelationship')) !== name('Supplement')) return [];
      const files = file.lookup(name('EF'));
      const stream = files instanceof PDFDict ? (files.lookup(name('UF')) ?? files.lookup(name('F'))) : undefined;
      if (!(stream instanceof PDFRawStream) || stream.dict.lookup(name('Subtype')) !== MATH_FILE) return [];
      if (!this.files.has(stream)) this.files.set(stream, this.fileLike(stream));
      return this.files.get(stream) ?? [];
    });
  }

  private fileLike(stream: PDFRawStream): PDFRef | undefined {
    try {
      const own = this.to.register(this.to.flateStream(unpacked(stream), { Type: 'EmbeddedFile', Subtype: MATH_FILE }));
      const called = PDFString.of('formula.xml');
      return this.to.register(this.to.obj({ Type: 'Filespec', AFRelationship: 'Supplement', F: called, UF: called, EF: { F: own, UF: own } }));
    } catch {
      return undefined;
    }
  }
}

const MATH_FILE = name('application/mathml+xml');

/** What a list of attributes says something of. */
const saidIn = ({ all, rows, heads = [] }: Attributes): PDFName[] =>
  [...all.keys().filter((key) => key !== OWNER), ...(rows === undefined ? [] : [ROWS]), ...(heads.length > 0 ? [HEADS] : [])];

/** A kind, and the list that it is from, if that is one that readers know, and this is not in the first one as well. */
function inSpace(kind: PDFName, space?: PDFObject): Pick<Said, 'kind' | 'space' | 'isKnown'> {
  if (KINDS.has(kind)) return { kind, isKnown: true };
  const address = space instanceof PDFDict ? textIn(space.lookup(LIST)) : undefined;
  const isFormula = address === MATH;
  return { kind, isKnown: isFormula || NEW_KINDS.has(kind) || HEADING.test(String(kind)), ...((isFormula || address === NEW) && { space: address }) };
}

const isText = (object: PDFObject | undefined): object is PDFString | PDFHexString => object instanceof PDFString || object instanceof PDFHexString;
/** An id or a language. Each of very many elements could lead to one endless text here as well. */
const isShort = (object: PDFObject | undefined): boolean => isText(object) && object.sizeInBytes() < 1000;
const shortTextIn = (object: PDFObject | undefined): string | undefined => (isShort(object) ? textIn(object) : undefined);

/** What is in a list, or the only thing that stands in place of one. */
const listOf = (object: PDFObject | undefined): PDFObject[] =>
  (object instanceof PDFArray ? Array.from({ length: Math.min(object.size(), FEW) }, (_, index) => object.lookup(index)).filter((one) => one !== undefined) : object ? [object] : []);

/** Whether a program says something of an element that is to be read. */
export const isTold = (element: PDFDict): boolean => WORDS.some((key) => element.has(key));
