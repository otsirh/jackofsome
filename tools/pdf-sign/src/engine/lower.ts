import { AcroButtonFlags, AcroChoiceFlags, PDFDict, PDFName, PDFRawStream, type PDFDocument, type PDFPageLeaf, type PDFRef } from '@cantoo/pdf-lib';
import { Commands, joined, unpacked } from '@jackofsome/pdf/content';
import { areOver, hides, isHidden, isIn, isPicture, looksOn, notesOf, type Box, type Look } from '@jackofsome/pdf/over';
import { entry, inherited } from './entries.ts';
import { drawnStates, flagsOf, kindOf, valueIn } from './fields.ts';
import { draw, frameOf, toDraw } from './frame.ts';
import { closed, repack } from './settle.ts';
import type { Matrix } from './types.ts';

const name = PDFName.of;
const LAYER = name('OC');
const WIDGET = name('Widget');

/** What is drawn on a page before anything is added to it, and what puts it in its place. */
interface Ground {
  drawing: PDFRef;
  matrix: Matrix;
}

interface Lowered {
  /** One after the other. */
  grounds: Ground[];
  /** Whether something that has to stay hides one of the places. */
  isCovered: boolean;
  /** Whether any that lies over one of the places and stays there may have a picture in its drawing. */
  hasPictures: boolean;
}

/** What a page does not say of its fields and notes itself. */
interface Known {
  /** Whether several pages have it. */
  isOnSeveral: (note: PDFDict) => boolean;
  /** Whether it is a field for a password. */
  isSecret: (note: PDFDict) => boolean;
}

/**
 * Makes sure that nothing hides what is added to a page. Readers draw the fields of a form and the notes over their page, and
 * so over all that is added to it as well. On the screen a signature stands on a white field, or across a stamp. In the file
 * it would lie under them, and nobody would see it. So what hides one of these `places` goes onto the page itself, to be drawn
 * there first, and all that lies under it goes along, or it would come to light.
 *
 * It cannot go there if the file leaves it to readers how it looks or whether it is there, or if another page has it too. Then
 * all of this stays as it is.
 */
export function lower(page: PDFPageLeaf, places: Box[], { isOnSeveral, isSecret }: Known): Lowered {
  const looks = [...looksOn(page, { everywhere: true })];
  const hiding = new Set(looks.filter((look) => hides(page, look, places)));
  const harmless = looks.filter((look) => !hiding.has(look) && places.some((place) => areOver(look.box, place)));
  const hasPictures = harmless.some(({ drawing }) => drawing && hasPicture(drawing));

  const staysUp = ({ note, drawing }: Look) =>
    note.has(LAYER) || (!drawing && entry(note, 'Subtype') !== WIDGET) || isHidden(note) || isOnSeveral(note);
  // What lies over one that stays cannot go either.
  const staying: Look[] = [];
  if (hiding.size > 0) for (const look of looks) if (staysUp(look) || staying.some(({ box }) => areOver(box, look.box))) staying.push(look);
  const up = new Set(staying);
  const down: { look: Look; isUnder: boolean }[] = [];
  for (const look of [...looks].reverse()) {
    const isUnder = down.some(({ look: { box } }) => areOver(box, look.box));
    if (isUnder || (hiding.has(look) && !up.has(look))) down.push({ look, isUnder });
  }
  return {
    grounds: down.reverse().flatMap(({ look, isUnder }) => putDown(look, isUnder, isSecret(look.note)) ?? []),
    isCovered: [...hiding].some((look) => up.has(look)) || notesOf(page).some((note) => isIn(note, places) && showsChosenLines(note)),
    hasPictures,
  };
}

/** Some readers draw a list anew, and the lines that are chosen in it on a ground of their own. Nothing in the file keeps them from it. */
function showsChosenLines(note: PDFDict): boolean {
  const isList = kindOf(note) === 'choice' && !(flagsOf(note) & AcroChoiceFlags.Combo);
  return isList && !isHidden(note) && valueIn({ kind: 'choice', isPassword: false }, note).some(Boolean);
}

/** Whether there is a picture in a drawing, or among what it can draw. It may be anywhere in there, and need not be seen. */
function hasPicture(drawing: PDFRawStream, met = new Set<PDFRawStream>()): boolean {
  if (isPicture(drawing)) return true;
  if (met.has(drawing)) return false;
  met.add(drawing);
  try {
    const commands = new Commands(unpacked(drawing, { upToDamage: true }));
    for (let command = commands.next(); command; command = commands.next()) if (command === 'ID') return true;
  } catch {
    return true;
  }
  const others = entry(entry(drawing.dict, 'Resources'), 'XObject');
  return others instanceof PDFDict && others.keys().map((key) => others.lookup(key)).some((one) => one instanceof PDFRawStream && hasPicture(one, met));
}

/** Tells of a note whether several pages have it. That is looked up once for all of them, and only if somebody asks. */
export function notesOnSeveral(doc: PDFDocument): (note: PDFDict) => boolean {
  let all: Set<PDFDict> | undefined;
  return (note) => {
    if (!all) {
      all = new Set();
      const met = new Set<PDFDict>();
      for (const page of new Set(doc.getPages().map(({ node }) => node))) {
        for (const one of new Set(notesOf(page))) (met.has(one) ? all : met).add(one);
      }
    }
    return all.has(note);
  };
}

function putDown({ note, drawing, edges, fit }: Look, isUnder: boolean, isSecret: boolean): Ground | undefined {
  const { context } = note;
  let ground: PDFRef | undefined;
  if (drawing) {
    const kind = kindOf(note);
    const { below, above } = parted(drawing, isUnder || (kind !== 'text' && kind !== 'choice'), isSecret);
    const own = toDraw(drawing);
    own.dict.set(name('BBox'), context.obj(edges));
    if (below) repack(own, below);
    ground = context.register(own);

    const rest = PDFRawStream.of(drawing.dict.clone(), drawing.contents);
    repack(rest, above);
    const looks = (entry(note, 'AP') as PDFDict).clone();
    const states = drawnStates(note)?.clone();
    states?.set(entry(note, 'AS') as PDFName, context.register(rest));
    looks.set(name('N'), states ?? context.register(rest));
    note.set(name('AP'), looks);
  } else if (inherited(note, 'FT') !== name('Sig')) {
    // Readers draw the frame that the file describes. They do so for all but a field for a signature, which nobody sees.
    const frame = frameOf(note, (flagsOf(note) & AcroButtonFlags.Radio) !== 0);
    ground = frame && draw(context, frame.operators, { BBox: [0, 0, frame.width, frame.height], Matrix: frame.turn });
  }
  const says = entry(note, 'MK');
  if (says instanceof PDFDict) {
    // Some readers draw the field anew, or make a box of it to type in. With the colors of its ground and its frame that would
    // hide everything again. So it says that it has none. If it said nothing, Preview would give it a black frame.
    const own = says.clone();
    for (const key of ['BG', 'BC'].map(name)) if (own.has(key)) own.set(key, context.obj([]));
    note.set(name('MK'), own);
  }
  return ground && { drawing: ground, matrix: fit };
}

const WRITING: ReadonlySet<string> = new Set(['Tj', 'TJ', '\'', '"']);
/** The commands that paint a path. What it was cut to stays, also if nothing is painted. */
const PATHS: ReadonlySet<string> = new Set(['S', 's', 'f', 'F', 'f*', 'B', 'B*', 'b', 'b*']);
const PAINTING: ReadonlySet<string> = new Set([...PATHS, 'Do', 'sh', 'ID']);
const NOT_PAINTED = Uint8Array.of(0x6e);

/**
 * What of a look goes onto the page, and what stays. Most of them go as a whole. But of a field that people write in, the
 * letters stay: some readers write them anew, at once or as soon as somebody clicks there, and then they would be there twice.
 * If anything is painted after them, though, it may be what hides them, and then they go too. What cannot be read here goes
 * just as it is stored. Of a password no letters go at all, also none that a drawing in the look may have: readers do not show
 * them in their field, and on the page they would.
 */
function parted(drawing: PDFRawStream, isWhole: boolean, isSecret: boolean): { below?: Uint8Array; above: Uint8Array } {
  const nothing = new Uint8Array();
  let content: Uint8Array;
  try {
    content = unpacked(drawing, { upToDamage: true });
  } catch {
    return { below: isSecret ? nothing : undefined, above: nothing };
  }
  const below: Uint8Array[] = [];
  const above: Uint8Array[] = [];
  const commands = new Commands(content);
  let hasLetters = false;
  for (let command = commands.next(); command; command = commands.next()) {
    if (commands.lacks) continue;
    const isWriting = WRITING.has(command);
    if (!isWriting && !(isSecret && command === 'Do')) below.push(commands.said);
    if (!PAINTING.has(command)) above.push(commands.said);
    else if (PATHS.has(command)) above.push(NOT_PAINTED);
    isWhole ||= hasLetters && PAINTING.has(command);
    hasLetters ||= isWriting;
  }
  return { below: closed(isWhole && !isSecret ? content : joined(below)), above: hasLetters && !isWhole ? joined(above) : nothing };
}
