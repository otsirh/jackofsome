import {
  PDFArray, PDFDict, PDFInvalidObject, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFStream, type PDFObject, type PDFPageLeaf,
} from '@cantoo/pdf-lib';
import { Commands, isSpace, joined, nameOf, unpacked } from '@jackofsome/pdf/content';
import { entry } from './entries.ts';

const CONTENTS = PDFName.of('Contents');
const RESOURCES = PDFName.of('Resources');
const STRUCT_PARENTS = PDFName.of('StructParents');
/** Where pdf-lib puts the names of what it draws, and the command that asks for something in there. */
const DRAWN_WITH = [['Font', 'Tf'], ['XObject', 'Do'], ['ExtGState', 'gs']].map(([kind, command]) => ({ kind: PDFName.of(kind!), command: command! }));

/**
 * Makes a page safe to draw on. pdf-lib puts the content of the page between a q and a Q, so that
 * no transformation, colour or clip of the page is still in force for what is drawn after it. That
 * holds only if the content itself closes all it opens, and closes nothing else. Readers show a
 * page that does not all the same, so nobody notices until something is added to it.
 *
 * `isCutShort` is for a page that pdf.js gives up on halfway: it never comes to what is drawn last, and that is all that is added.
 * Returns whether all that the page draws by itself is in a drawing of its own now.
 */
export function settle(page: PDFPageLeaf, isCutShort = false): boolean {
  const { context } = page;
  const contents = page.lookup(CONTENTS);
  // A part that is not there is nothing to most readers, but Preview then shows an empty page.
  const parts = (contents instanceof PDFArray ? contents.asArray() : [page.get(CONTENTS)])
    .filter((part) => context.lookup(part) instanceof PDFStream);
  // The list is always a new one. Pages may share theirs, and what is drawn on one would be on all of them.
  page.set(CONTENTS, context.obj(parts));

  let content: Uint8Array | undefined;
  try {
    content = joined(parts.map((part) => unpacked(context.lookup(part), { upToDamage: true })));
  } catch {
    // It is packed in a way pdf-lib does not know. All that can be done is to take it for well made.
  }
  const read = content && followed(content);
  const settled = content && closed(content, read);
  if (settled !== content) page.set(CONTENTS, context.obj([context.register(context.flateStream(settled!))]));

  const resources = context.lookup(page.getInheritableAttribute(RESOURCES));
  pairWithin(page, read?.asked ?? [], resources);
  const listIn = (kind: PDFName) => (resources instanceof PDFDict ? resources.lookup(kind) : resources);
  const wrong = DRAWN_WITH.filter(({ kind }) => listIn(kind) && !(listIn(kind) instanceof PDFDict));
  if (wrong.length === 0 && !isCutShort) return false;
  // pdf.js gives up on a content where it asks for something in a list that is none, and at once if there is no telling
  // what is in the list. What comes after that nobody has seen, and with a list of its own the page would show it.
  const written = new TextDecoder('latin1').decode(settled);
  const hasToBe = wrong.some(({ kind, command }) => listIn(kind) instanceof PDFInvalidObject || written.includes(command));
  if ((hasToBe || isCutShort) && enclose(page, settled)) return true;
  if (hasToBe) throw new Error('Nobody can tell what this page draws');
  // Some programs write `/Font []` when there is none, and nothing asks for one.
  const own = resources instanceof PDFDict ? resources.clone(context) : context.obj({});
  for (const { kind } of wrong) own.delete(kind);
  page.set(RESOURCES, own);
  return false;
}

const ANNOTS = PDFName.of('Annots');
const FORM = PDFName.of('Form');
const FILTER = PDFName.of('Filter');

/**
 * Takes each Q that has no q out of the drawings on a page, and out of the looks of the notes on it. A pattern is a drawing as
 * well, and in some fonts so is each letter. Other readers pass over it. pdf.js goes back to what was kept outside of the
 * drawing, and where that ends it goes back once more. As long as the page had kept nothing by then, it did no harm. Now there
 * is a q in front of it all, and the rest of the page would come out in another place, or not at all. A note may even need a
 * font that the page had set, and without one pdf.js gives up the page.
 *
 * `asked` are the names that the page draws with. A list may have the drawings of all the pages of a file, so only those that
 * are drawn are looked at.
 */
function pairWithin(page: PDFPageLeaf, asked: Iterable<PDFName>, resources: PDFObject | undefined): void {
  const { context } = page;
  /** What is drawn, and the list of whatever it is drawn on. It takes that if it has none of its own. */
  const drawings = new Map<PDFRawStream, PDFObject | undefined>();
  const add = (drawing: PDFObject | undefined, around: PDFObject | undefined) => {
    if (!(drawing instanceof PDFRawStream) || drawings.has(drawing)) return;
    const kind = entry(drawing.dict, 'Subtype');
    // The bytes of a picture are no commands.
    if (!kind || kind === FORM) drawings.set(drawing, around);
  };
  const addNamed = (names: Iterable<PDFName>, list: PDFObject | undefined) => {
    for (const name of names) {
      const [drawing, pattern, state, font] = ['XObject', 'Pattern', 'ExtGState', 'Font'].map((kind) => {
        const all = entry(list, kind);
        return all instanceof PDFDict ? all.lookup(name) : undefined;
      });
      for (const one of [drawing, pattern, entry(entry(state, 'SMask'), 'G')]) add(one, list);
      // In some fonts each letter is a small drawing.
      const letters = entry(font, 'CharProcs');
      for (const letter of letters instanceof PDFDict ? letters.values() : []) add(context.lookup(letter), entry(font, 'Resources') ?? list);
    }
  };
  addNamed(asked, resources);
  const notes = page.lookup(ANNOTS);
  for (const note of notes instanceof PDFArray ? notes.asArray() : []) {
    const look = entry(entry(context.lookup(note), 'AP'), 'N');
    // A box to tick has a look for each of its states.
    for (const one of look instanceof PDFDict ? look.values() : [look]) add(context.lookup(one), resources);
  }

  // The list gets longer on the way.
  for (const [drawing, around] of drawings) {
    if (!askedIn.has(drawing)) askedIn.set(drawing, pairInside(drawing));
    addNamed(askedIn.get(drawing)!, drawing.dict.lookup(RESOURCES) ?? around);
  }
}

/** What each drawing asks for that has been put right. A letterhead or a font may be on every page, and once is enough. */
const askedIn = new WeakMap<PDFRawStream, Iterable<PDFName>>();

function pairInside(drawing: PDFRawStream): Iterable<PDFName> {
  let content: Uint8Array;
  try {
    content = unpacked(drawing, { upToDamage: true });
  } catch {
    return [];
  }
  const { paired, asked } = followed(content);
  if (paired !== content) repack(drawing, paired);
  return asked;
}

/** Gives a drawing another content. */
export function repack(drawing: PDFRawStream, content: Uint8Array): void {
  const packed = drawing.dict.context.flateStream(content);
  for (const key of PACKING) drawing.dict.delete(key);
  drawing.dict.set(FILTER, packed.dict.get(FILTER)!);
  drawing.updateContents(packed.getContents());
}

/** What says how a stream is packed. pdf.js goes by the short names as well. */
const PACKING = ['Filter', 'DecodeParms', 'F', 'DP'].map((key) => PDFName.of(key));

/**
 * Puts all that the page draws into a drawing of its own, with everything that it is drawn with. Whatever goes wrong in
 * there ends there, as it did before, and what is drawn after it has lists to be named in. Returns whether that could be done.
 * There is no `content` if a part of it is packed in a way that nobody here knows.
 */
function enclose(page: PDFPageLeaf, content: Uint8Array | undefined): boolean {
  const { context } = page;
  const parts = page.lookup(CONTENTS, PDFArray).asArray().map((part) => context.lookup(part));
  const says = {
    Type: 'XObject', Subtype: 'Form',
    // A drawing without any would take those of the page, and find what is added in there.
    Resources: page.getInheritableAttribute(RESOURCES) ?? {},
    // Nothing is cut off here. That is up to the page.
    BBox: [-32768, -32768, 32767, 32767],
  };
  let drawing: PDFRawStream;
  if (parts.length === 1 && parts[0] instanceof PDFRawStream) {
    // It stays packed as it is. That takes no more room, and nobody has to know how to unpack it.
    const { contents, dict } = parts[0];
    drawing = context.stream(contents, says);
    // Also what says that there is nothing: pdf.js goes by the short names first, whatever they say.
    for (const key of PACKING) if (dict.get(key, true)) drawing.dict.set(key, dict.get(key, true)!);
  } else if (content) {
    drawing = context.flateStream(content, says);
  } else {
    return false;
  }
  const ref = context.register(drawing);
  if (page.lookup(STRUCT_PARENTS) instanceof PDFNumber) {
    drawing.dict.set(STRUCT_PARENTS, page.get(STRUCT_PARENTS)!);
    nameDrawing(page, ref);
  }
  page.set(RESOURCES, context.obj({ XObject: { Page: ref } }));
  page.set(CONTENTS, context.obj([context.register(context.flateStream('/Page Do'))]));
  return true;
}

const KIDS = PDFName.of('K');
const ON_PAGE = PDFName.of('Pg');
const NUMBER = PDFName.of('MCID');
const IN_DRAWING = PDFName.of('Stm');

/**
 * For screen readers a file can say what on a page is a heading, for example, or a cell of a table. There each thing goes by its
 * number on the page. Now that all of them are in a drawing, it has to say in which one.
 */
function nameDrawing(page: PDFPageLeaf, drawing: PDFRef): void {
  const { context } = page;
  const own = context.getObjectRef(page);
  for (const [, element] of context.enumerateIndirectObjects()) {
    if (!(element instanceof PDFDict)) continue;
    const named = (kid: PDFObject): PDFObject => {
      const thing = context.lookup(kid);
      const [on, number] = thing instanceof PDFDict ? [thing.get(ON_PAGE) ?? element.get(ON_PAGE), thing.get(NUMBER)] : [element.get(ON_PAGE), thing];
      const isMoved = on instanceof PDFRef && on === own && number instanceof PDFNumber && !(thing instanceof PDFDict && thing.has(IN_DRAWING));
      return isMoved ? context.obj({ Type: 'MCR', Pg: on, Stm: drawing, MCID: number }) : kid;
    };
    const kids = element.lookup(KIDS);
    if (kids instanceof PDFArray) kids.asArray().forEach((kid, index) => kids.set(index, named(kid)));
    else if (kids) element.set(KIDS, named(element.get(KIDS)!));
  }
}

/** What ends each thing that a command begins. */
const ENDS: Readonly<Record<string, string>> = { q: 'Q', BT: 'ET', BMC: 'EMC', BDC: 'EMC', BX: 'EX' };
const ENDING: ReadonlySet<string> = new Set(Object.values(ENDS));
/** The commands that add to a path, and those that are done with it, whether they paint it or not. */
const PATH: ReadonlySet<string> = new Set(['m', 'l', 'c', 'v', 'y', 'h', 're', 'W', 'W*']);
const PATH_DONE: ReadonlySet<string> = new Set(['S', 's', 'f', 'F', 'f*', 'B', 'B*', 'b', 'b*', 'n']);

/** The commands that ask for something by its name: a drawing, a state, a font, or a pattern to fill or to draw lines with. */
const ASKING: ReadonlySet<string> = new Set(['Do', 'gs', 'Tf', 'scn', 'SCN']);

/** Goes through the commands of a drawing. */
function followed(content: Uint8Array) {
  const commands = new Commands(content);
  /** What will end the things that are open, the first one opened first. */
  const open: string[] = [];
  /** The names of all that it asks for. */
  const asked = new Set<PDFName>();
  let inPath = false;
  /** The same drawing, with a blank for each Q that has no q. */
  let paired = content;
  for (let command = commands.next(); command; command = commands.next()) {
    const end = ENDS[command];
    if (end) {
      // All but a text may hold another one of their kind.
      if (end !== 'ET' || !open.includes(end)) open.push(end);
    } else if (PATH.has(command)) {
      inPath = true;
    } else if (PATH_DONE.has(command)) {
      inPath = false;
    } else if (ENDING.has(command)) {
      const last = open.lastIndexOf(command);
      if (last >= 0) {
        open.splice(last, 1);
      } else if (command === 'Q') {
        // Readers pass over it. With a q in front of the content it would find something to give back. What is written before it
        // stays: pdf.js and Preview give that to the next command if it lacks something, and step over it if not.
        if (paired === content) paired = content.slice();
        paired[commands.to - 1] = 0x20;
      }
    } else if (ASKING.has(command)) {
      asked.add(nameOf(commands.name));
    }
  }
  if (inPath) open.push('n');
  return { paired, open, asked, from: commands.from, joints: commands.joints };
}

/**
 * The same drawing, with everything that it leaves open closed at the end, and without a Q that has no q. Words that stand
 * together, as in `fQ`, are put apart. pdf.js tells them from each other, but Chrome and Preview take them for one that
 * means nothing. For them the Q would be missing, and what is added would come out under all that the page has set.
 */
export function closed(content: Uint8Array, { paired, open, from, joints } = followed(content)): Uint8Array {
  // Whatever is written after the last command would become a part of the next one, or swallow it. A
  // small picture without its end does so as well: readers take what is missing from what follows.
  if (paired === content && open.length === 0 && joints.length === 0 && content.subarray(from).every(isSpace)) return content;
  return joined([apart(paired.subarray(0, from), joints.filter((at) => at < from)), new TextEncoder().encode(open.reverse().join(' '))]);
}

/** The same content with a line break at each of these places. */
function apart(content: Uint8Array, places: number[]): Uint8Array {
  const result = new Uint8Array(content.length + places.length).fill(10);
  let from = 0;
  places.forEach((to, breaks) => {
    result.set(content.subarray(from, to), from + breaks);
    from = to;
  });
  result.set(content.subarray(from), from + places.length);
  return result;
}
