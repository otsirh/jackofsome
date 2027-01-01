import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream, PDFRef, type PDFDocument, type PDFObject } from '@cantoo/pdf-lib';
import { Commands, joined, unpacked } from '@jackofsome/pdf/content';
import { contentsOf, isPicture, notesOf, resourcesOf, shownBox } from '@jackofsome/pdf/drawn';
import { unitOnSheet } from '@jackofsome/pdf/sheet';
import { everyObject } from '@jackofsome/pdf/write';

const name = PDFName.of;
const [RESOURCES, LETTERS] = [name('Resources'), name('CharProcs')];

/** How large a picture is shown, in inches. */
export interface Shown {
  width: number;
  height: number;
}

/** Where one step to the right and one step up end after a transformation. Where it moves things does not matter here. */
type Matrix = [number, number, number, number];
/** The first one applied first. */
const times = ([a, b, c, d]: Matrix, [e, f, g, h]: Matrix): Matrix => [a * e + b * g, a * f + b * h, c * e + d * g, c * f + d * h];

/** A drawing may show drawings that show drawings. Of those that are deeper than this, or come after so many others, nobody measures how large they are. */
const DEEPEST = 12;
const MOST = 20_000;

/**
 * The largest size each picture is shown at. That is measured where a page draws it, also within another drawing. Everywhere
 * else it is taken to fill a sheet: in a note or a field, in a pattern, in a letter of a font, and on a page that cannot be
 * read. A picture that is missing from the answer was found nowhere.
 */
export function shownSizes(doc: PDFDocument): Map<PDFRef, Shown> {
  const walk = new Walk();
  for (const page of doc.getPages()) {
    const [left, bottom, right, top] = shownBox(page.node);
    const unit = unitOnSheet(right - left, top - bottom);
    const resources = resourcesOf(page.node);
    follow(contentsOf(page.node), resources, [unit, 0, 0, unit], [], walk);
    for (const note of notesOf(page.node)) for (const look of looksOf(note)) walk.addUnmeasured(look, resources);
  }
  for (const font of everyObject(doc)) {
    const letters = font instanceof PDFDict && font.lookup(LETTERS);
    if (letters instanceof PDFDict) for (const letter of drawingsIn(letters)) walk.addUnmeasured(letter, listIn(font as PDFDict));
  }
  return walk.finish();
}

/** Every picture that these drawings show, also in the drawings and patterns within them. */
export function picturesIn(drawings: PDFRawStream[]): Iterable<PDFRef> {
  const walk = new Walk();
  for (const drawing of drawings) walk.addUnmeasured(drawing);
  return walk.finish().keys();
}

class Walk {
  readonly shown = new Map<PDFRef, Shown>();
  /** How many more drawings will be measured. */
  left = MOST;
  private readonly unmeasured: [drawing: PDFRawStream, around?: PDFDict][] = [];
  private readonly added = new Set<PDFRawStream>();

  /** For a drawing of which nobody knows how large it is shown. `around`: where its names come from if it has no list of its own. */
  addUnmeasured(drawing: PDFRawStream, around?: PDFDict): void {
    // Once is enough, however often it is shown.
    if (this.added.has(drawing)) return;
    this.added.add(drawing);
    this.unmeasured.push([drawing, around]);
  }

  finish(): Map<PDFRef, Shown> {
    for (let next = this.unmeasured.pop(); next; next = this.unmeasured.pop()) {
      const [drawing, around] = next;
      follow([drawing], listIn(drawing.dict) ?? around, undefined, [drawing], this);
    }
    return this.shown;
  }
}

/**
 * Goes through drawing commands for the five that count here: remember the transformation (q), go back to the remembered
 * one (Q), transform (cm), show a picture or another drawing (Do), and paint with a pattern (scn).
 * Without a transformation to start from, nothing that is shown is measured.
 */
function follow(contents: PDFObject[], resources: PDFDict | undefined, start: Matrix | undefined, within: PDFRawStream[], walk: Walk): void {
  const [named, patterns] = ['XObject', 'Pattern'].map((kind) => resources?.lookup(name(kind))).map((list) => (list instanceof PDFDict ? list : undefined));
  // Many a page is only text.
  if (!named && !patterns) return;
  const draw = (key: PDFName, matrix: Matrix | undefined) => show(named?.get(key), named?.lookup(key), resources, matrix, within, walk);
  try {
    let matrix = start;
    const remembered: (Matrix | undefined)[] = [];
    const commands = new Commands(joined(contents.map((part) => unpacked(part))));
    for (let command = commands.next(); command; command = commands.next()) {
      if (commands.lacks) continue;
      if (command === 'q') {
        remembered.push(matrix);
      } else if (command === 'Q') {
        matrix = remembered.length > 0 ? remembered.pop() : matrix;
      } else if (command === 'cm' && commands.numbers.length >= 6) {
        matrix &&= times(commands.numbers.slice(-6, -2) as Matrix, matrix);
      } else if (command === 'Do') {
        draw(name(commands.name), matrix);
      } else if (command === 'scn' || command === 'SCN') {
        const pattern = commands.name && patterns?.lookup(name(commands.name));
        if (pattern instanceof PDFRawStream) walk.addUnmeasured(pattern, resources);
      }
    }
  } catch {
    // Another reader may show what cannot be read here.
    for (const key of named?.keys() ?? []) draw(key, undefined);
  }
}

function show(ref: PDFObject | undefined, object: PDFObject | undefined, resources: PDFDict | undefined, matrix: Matrix | undefined, within: PDFRawStream[], walk: Walk): void {
  if (!(ref instanceof PDFRef) || !(object instanceof PDFRawStream)) return;
  if (isPicture(object)) {
    // A picture fills a square of one by one, so the transformation alone says how large it comes out.
    const { width, height } = matrix ? { width: Math.hypot(matrix[0], matrix[1]), height: Math.hypot(matrix[2], matrix[3]) } : onSheet(object);
    const known = walk.shown.get(ref);
    walk.shown.set(ref, { width: Math.max(known?.width ?? 0, width), height: Math.max(known?.height ?? 0, height) });
    return;
  }
  // No reader shows a drawing within itself.
  if (object.dict.lookup(name('Subtype')) !== name('Form') || within.includes(object)) return;
  const own = object.dict.lookup(name('Matrix'));
  const values = own instanceof PDFArray ? own.asArray().map((value) => (value instanceof PDFNumber ? value.asNumber() : NaN)) : [1, 0, 0, 1];
  if (!matrix || values.slice(0, 4).some(Number.isNaN) || within.length >= DEEPEST || walk.left-- <= 0) return walk.addUnmeasured(object, resources);
  // An old file may leave a drawing without a list of its own, and mean the list of the page it is on.
  follow([object], listIn(object.dict) ?? resources, times(values.slice(0, 4) as Matrix, matrix), [...within, object], walk);
}

/** As large as a picture is shown that has a sheet to itself. */
function onSheet({ dict }: PDFRawStream): Shown {
  const [width, height] = ['Width', 'Height'].map((key) => dict.lookup(name(key))).map((side) => (side instanceof PDFNumber ? side.asNumber() : 0)) as [number, number];
  const unit = unitOnSheet(width, height);
  return { width: width * unit, height: height * unit };
}

/** All the ways a note or a field may look, also while it is pressed, and a box to tick with its tick and without. */
function looksOf(note: PDFDict): PDFRawStream[] {
  const looks = note.lookup(name('AP'));
  if (!(looks instanceof PDFDict)) return [];
  return [...drawingsIn(looks), ...looks.keys().map((key) => looks.lookup(key)).flatMap((states) => (states instanceof PDFDict ? drawingsIn(states) : []))];
}

const drawingsIn = (list: PDFDict): PDFRawStream[] => list.keys().map((key) => list.lookup(key)).filter((object) => object instanceof PDFRawStream);

/** What something on a page means by the names in it. */
function listIn(dict: PDFDict): PDFDict | undefined {
  const list = dict.lookup(RESOURCES);
  return list instanceof PDFDict ? list : undefined;
}
