import {
  PDFArray, PDFDict, PDFHexString, PDFInvalidObject, PDFName, PDFRawStream, PDFString, type PDFObject, type PDFPageLeaf,
} from '@cantoo/pdf-lib';
import { Commands, isSpace, nameOf, unpacked } from '../content.ts';
import { contentsOf, isPicture, masksOf, resourcesOf } from './drawn.ts';

const name = PDFName.of;
const [RESOURCES, OF_FORM] = [name('Resources'), name('DR')];
const [DRAWING, FONT, STATE, PATTERN, SHADING, MARK] = [name('XObject'), name('Font'), name('ExtGState'), name('Pattern'), name('Shading'), name('Properties')];
/** The kinds of resources that content asks for by name, and nothing else does. */
const BY_NAME = [DRAWING, FONT, STATE, PATTERN, SHADING, MARK];
/**
 * Of these everything stays. Some colour spaces stand in for others without being
 * named, and a picture may name one from its own description. A form lists encodings.
 */
const NOT_BY_NAME = new Set(['ColorSpace', 'ProcSet', 'Encoding'].map(name));

/** Something that is drawn on a page. The same letters may be in several fonts, so it is a content together with the list that it has there. */
interface Drawing {
  content: PDFObject;
  own?: List;
  /** The lists of all that it is drawn in. */
  around: Set<List>;
}

/** What a page brings along. */
export interface Use {
  /** Its list of resources, without what nothing asks for. None if it has no list, and still one that cannot be read. */
  resources?: PDFObject;
  /** All that is asked for, by the page itself and by whatever it draws, however deep: pictures, drawings, patterns, fonts. */
  objects: ReadonlySet<PDFObject>;
  /** False if some of the content, or its list, cannot be read. Nobody knows what it asks for then, and the lists that it has stay whole. */
  isRead: boolean;
}

/**
 * Finds out what pages ask for of their lists of resources, for the rest to stay
 * behind. Many programs give every page of a file the same list, and a page that
 * is kept would then carry the pictures of all the pages that were deleted. The
 * same list may hang on whatever the page shows, a drawing, a pattern, a mask or
 * the look of a note, and it may be the one of the form, for all of its fields.
 */
export class UsedResources {
  /** What each content asks for, or nothing if it cannot be read. All the pages may draw the same. */
  private readonly read = new Map<PDFObject, Asked | undefined>();
  /** The lists of the form, its fields, drawings, patterns and fonts, by what each of them hangs on. */
  private readonly owned = new Map<PDFDict, List>();
  private forAnyField?: PDFName[];

  /** `form` is the one that the fields on the pages belong to, if there are any. */
  constructor(private readonly form: PDFDict | undefined) {}

  /** What a page asks for, and those of its notes that go with it. `looksOf` gives the drawings of a note that count. */
  on(page: PDFPageLeaf, notes: PDFDict[], looksOf = allLooksOf): Use {
    const all = resourcesOf(page);
    const ofPage = new List(all ?? page.context.obj({}));
    const objects = new Set<PDFObject>();
    const drawings = new Map<PDFObject, Drawing[]>();
    /** Those to look at, once more if they were found inside of something else since. */
    const open = new Set<Drawing>();

    /** `lists` are those of whatever the content is drawn in, up to that of the page. */
    const draw = (content: PDFObject | undefined, own: List | undefined, lists: List[]) => {
      if (!content) return;
      objects.add(content);
      // Most letters of a font, for example, ask for nothing, and there may be very many of them.
      if (this.askedIn(content)?.length === 0) return;
      const known = drawings.get(content) ?? [];
      let drawing = known.find((one) => one.own === own);
      if (!drawing) {
        drawing = { content, own, around: new Set() };
        drawings.set(content, [...known, drawing]);
        open.add(drawing);
      }
      for (const list of lists) {
        if (list === own || drawing.around.has(list)) continue;
        drawing.around.add(list);
        open.add(drawing);
      }
    };
    const follow = (kind: PDFName, object: PDFObject | undefined, lists: List[]): void => {
      if (!object) return;
      objects.add(object);
      const dict = object instanceof PDFRawStream ? object.dict : object;
      if (!(dict instanceof PDFDict)) return;
      if (kind === FONT) {
        // The letters of some fonts are small drawings.
        for (const letter of valuesOf(dict.lookup(name('CharProcs')))) draw(letter, this.listOn(dict, RESOURCES), lists);
      } else if (kind === STATE) {
        const [mask, font] = [dict.lookup(name('SMask')), dict.lookup(FONT)];
        const group = mask instanceof PDFDict ? mask.lookup(name('G')) : undefined;
        if (group instanceof PDFRawStream) draw(group, this.listOn(group.dict, RESOURCES), lists);
        if (font instanceof PDFArray && font.size() > 0) follow(FONT, font.lookup(0), lists);
      } else if (!(object instanceof PDFRawStream)) {
        if (kind === PATTERN) follow(STATE, dict.lookup(STATE), lists);
      } else if (isPicture(object)) {
        for (const mask of masksOf(object)) objects.add(mask);
      } else if (kind === PATTERN || dict.lookup(name('Subtype')) === name('Form')) {
        draw(object, this.listOn(dict, RESOURCES), lists);
      }
    };

    for (const content of contentsOf(page)) draw(content, ofPage, []);
    const ofForm = this.form && this.listOn(this.form, OF_FORM);
    for (const look of notes.flatMap(looksOf)) {
      if (!(look instanceof PDFRawStream)) continue;
      if (isPicture(look)) follow(DRAWING, look, []);
      else draw(look, this.listOn(look.dict, RESOURCES), ofForm ? [ofPage, ofForm] : [ofPage]);
    }
    // Whoever fills in a field may need any of the fonts that it has a list of itself, and some of those that the form has.
    for (const list of notes.flatMap(withParents).map((field) => this.listOn(field, OF_FORM))) {
      for (const font of list?.all(FONT) ?? []) follow(FONT, font, [list!]);
    }
    if (ofForm) {
      this.forAnyField ??= fontsForAnyField(ofForm.dict);
      for (const one of [...this.forAnyField, ...notes.flatMap((note) => fontsFor(note, this.form))]) follow(FONT, ofForm.ask(FONT, one), [ofForm]);
    }

    for (const drawing of open) {
      open.delete(drawing);
      const { content, own, around } = drawing;
      const lists = own ? [own, ...around] : [...around];
      const asked = this.askedIn(content);
      // Nobody knows what this one asks for. It may be all that there is.
      for (const list of asked ? [] : lists) {
        list.isWhole = true;
        for (const kind of BY_NAME) for (const object of list.all(kind)) follow(kind, object, lists);
      }
      for (const [kind, one] of asked ?? []) {
        const found = own?.ask(kind, one);
        // For what its own list lacks, and for everything if it has none, some readers turn to the page and others to the drawing around it.
        for (const object of found ? [found] : [...around].map((list) => list.ask(kind, one))) follow(kind, object, lists);
      }
    }
    const listed = page.getInheritableAttribute(RESOURCES);
    // Without it a page of which nothing could be shown would show its text, in some other font.
    const isUnreadable = page.context.lookup(listed) instanceof PDFInvalidObject;
    const isRead = !isUnreadable && [...drawings.keys()].every((content) => this.askedIn(content));
    // A list that all the pages use as it is stays one list.
    return { resources: ofPage.fewer() ?? (all || isUnreadable ? listed : undefined), objects, isRead };
  }

  /** Cuts down all lists but those of the pages, where they are. Only after the last page has been read: several may draw the same. */
  cut(): void {
    for (const [owner, list] of this.owned) {
      const fewer = list.fewer();
      if (fewer) owner.set(list.key, fewer);
    }
  }

  private listOn(owner: PDFDict, key: PDFName): List | undefined {
    const known = this.owned.get(owner);
    const own = known ? undefined : owner.lookup(key);
    if (!(own instanceof PDFDict)) return known;
    const list = new List(own, key);
    this.owned.set(owner, list);
    return list;
  }

  /** All that a content asks for. Undefined if it cannot be read. */
  askedIn(content: PDFObject): Asked | undefined {
    if (!this.read.has(content)) this.read.set(content, readNames(content));
    return this.read.get(content);
  }
}

/** A list of resources, and what was asked for in it. */
class List {
  /** Set if there is no telling what is asked for. Then nothing may be left out. */
  isWhole = false;
  private readonly asked = new Map(BY_NAME.map((kind) => [kind, new Set<PDFName>()]));

  /** `key` is the entry that it stands under. */
  constructor(readonly dict: PDFDict, readonly key = RESOURCES) {}

  ask(kind: PDFName, one: PDFName): PDFObject | undefined {
    const entries = this.dict.lookup(kind);
    const found = entries instanceof PDFDict ? entries.lookup(one) : undefined;
    if (found) this.asked.get(kind)!.add(one);
    return found;
  }

  all(kind: PDFName): (PDFObject | undefined)[] {
    const entries = this.dict.lookup(kind);
    return entries instanceof PDFDict ? entries.keys().map((one) => this.ask(kind, one)) : [];
  }

  /** The list with only what was asked for. Undefined when that is all of it. */
  fewer(): PDFDict | undefined {
    if (this.isWhole) return undefined;
    const { context } = this.dict;
    const result = context.obj({});
    let isFewer = false;
    for (const [kind, value] of this.dict.entries()) {
      const entries = this.dict.lookup(kind);
      const asked = this.asked.get(kind);
      if (asked && entries instanceof PDFDict) {
        const kept = context.obj({});
        for (const one of asked) kept.set(one, entries.get(one)!);
        result.set(kind, kept);
        isFewer ||= asked.size < entries.keys().length;
      } else if (asked || NOT_BY_NAME.has(kind)) {
        // Also one that should be a list and is none. pdf.js gives up on the content where it asks for something in there.
        // Without it a text that nobody has seen on the page would be shown, in some other font.
        result.set(kind, value);
      } else {
        // No reader knows this kind, so nothing can ask for what is in it.
        isFewer = true;
      }
    }
    return isFewer ? result : undefined;
  }
}

/** Whether the file has the letters of this font itself. */
export function isInside(font: PDFDict): boolean {
  const below = font.lookup(name('DescendantFonts'));
  const own = below instanceof PDFArray ? below.lookup(0) : font;
  const descriptor = own instanceof PDFDict ? own.lookup(name('FontDescriptor')) : undefined;
  return font.lookup(name('Subtype')) === name('Type3') || (descriptor instanceof PDFDict && FONT_FILES.some((key) => descriptor.has(key)));
}
export const FONT_FILES = ['FontFile', 'FontFile2', 'FontFile3'].map(name);

/**
 * What the fonts are called in the list of a form that are for any of its fields, whichever font the field names: those that are
 * not in the file themselves. A reader may turn to them for letters that the other one lacks, and they do not tell any. One that is
 * in the file often has only the letters of some field, and would tell them if this is on a page that stays behind. Chrome takes
 * nothing from such a font for a field that does not name it.
 */
export function fontsForAnyField(list: PDFDict): PDFName[] {
  const fonts = list.lookup(FONT);
  return fonts instanceof PDFDict ? fonts.keys().filter((one) => {
    const font = fonts.lookup(one);
    return !(font instanceof PDFDict && isInside(font));
  }) : [];
}

/**
 * What the fonts are called that a text may be set in which somebody types into this field, or into another note with a text. They
 * are in how it looks now, or in the list of the form.
 */
export function fontsFor(note: PDFDict, form: PDFDict | undefined): PDFName[] {
  const line = note.lookup(name('Subtype')) === name('Widget') ? [...withParents(note), ...(form ? [form] : [])] : [note];
  const style = line.map((one) => one.lookup(name('DA'))).find(Boolean);
  const commands = new Commands(style instanceof PDFString || style instanceof PDFHexString ? style.asBytes() : new Uint8Array());
  const names: PDFName[] = [];
  for (let command = commands.next(); command; command = commands.next()) if (command === 'Tf') names.push(nameOf(commands.name));
  // A text with styles in it says what its fonts are called themselves. That may be any of the list.
  const all = line.some((one) => one.has(name('RV'))) ? line.at(-1)!.lookup(OF_FORM) : undefined;
  const fonts = all instanceof PDFDict ? all.lookup(FONT) : undefined;
  return fonts instanceof PDFDict ? [...names, ...fonts.keys()] : names;
}

/** A note and, if it is the place of a field on a page, that field and those that it is a part of. */
export function withParents(note: PDFDict): PDFDict[] {
  const found: PDFDict[] = [];
  for (let dict: PDFObject | undefined = note; dict instanceof PDFDict && found.length < 50; dict = dict.lookup(name('Parent'))) found.push(dict);
  return found;
}

/**
 * How a note looks as it lies there, under the pointer and pressed, each perhaps by whether it is ticked, the icons of a
 * button, and what will be in the place of something that is marked to be blacked out.
 */
export const allLooksOf = (note: PDFDict): (PDFObject | undefined)[] =>
  [...valuesOf(note.lookup(name('AP'))).flatMap((look) => [look, ...valuesOf(look)]), ...valuesOf(note.lookup(name('MK'))), note.lookup(name('RO'))];

export const valuesOf = (object: PDFObject | undefined): (PDFObject | undefined)[] => (object instanceof PDFDict ? object.keys().map((key) => object.lookup(key)) : []);

export type Asked = (readonly [kind: PDFName, one: PDFName])[];

const SLASH = 0x2f;
/** A word ends at white space or at one of ( ) < > [ ] { } / % */
const ENDS_WORD = new Set([0, 9, 10, 12, 13, 32, 0x28, 0x29, 0x3c, 0x3e, 0x5b, 0x5d, 0x7b, 0x7d, SLASH, 0x25]);

/**
 * All the names in a content, each with the kinds that it may be of. This is more than what is asked for, and never
 * less: what is written in a text or inside an inline picture counts too. Undefined if the content cannot be read.
 */
function readNames(content: PDFObject): Asked | undefined {
  let bytes: Uint8Array;
  try {
    bytes = unpacked(content);
  } catch {
    return undefined;
  }
  const kinds = new Map<string, Set<PDFName>>();
  for (let index = bytes.indexOf(SLASH); index >= 0; index = bytes.indexOf(SLASH, index + 1)) {
    const written = wordAt(bytes, index + 1);
    const known = kinds.get(written) ?? new Set();
    for (const kind of kindsBefore(bytes, index + 1 + written.length)) known.add(kind);
    kinds.set(written, known);
  }
  return [...kinds].flatMap(([written, all]) => [...all].map((kind) => [kind, nameOf(written)] as const));
}

/** The commands that ask for something by name, and others that take a name of no resource, or of a colour space. */
const COMMANDS = new Map<string, readonly PDFName[]>([
  ['Do', [DRAWING]], ['Tf', [FONT]], ['gs', [STATE]], ['scn', [PATTERN]], ['SCN', [PATTERN]], ['sh', [SHADING]], ['BDC', [MARK]], ['DP', [MARK]],
  ['BMC', []], ['MP', []], ['cs', []], ['CS', []], ['ri', []],
]);

/** The kinds that a name may be of, by what is written after it: one list may call a font and a picture the same. When in doubt, all of them. */
function kindsBefore(bytes: Uint8Array, from: number): readonly PDFName[] {
  let at = from;
  let word = '';
  // After the name of a font comes its size.
  for (let count = 0; count < 2 && (count === 0 || /^[-+.\d]/.test(word)); count++) {
    at += word.length;
    while (isSpace(bytes[at]!)) at++;
    word = wordAt(bytes, at);
  }
  return COMMANDS.get(word) ?? BY_NAME;
}

function wordAt(bytes: Uint8Array, from: number): string {
  let word = '';
  for (let at = from; at < bytes.length && !ENDS_WORD.has(bytes[at]!); at++) word += String.fromCharCode(bytes[at]!);
  return word;
}
