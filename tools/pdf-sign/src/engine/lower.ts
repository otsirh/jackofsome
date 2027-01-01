import {
  AcroButtonFlags, AcroChoiceFlags, clip, closePath, endPath, lineTo, moveTo, PDFDict, PDFName, PDFRawStream, rectangle,
  type PDFDocument, type PDFPageLeaf, type PDFRef,
} from '@cantoo/pdf-lib';
import { Commands, joined, nameOf, unpacked } from '@jackofsome/pdf/content';
import {
  alikeAtFirst, areOver, boxIn, hides, isHidden, isIn, isPaintedOver, isPicture, isSolidMark, looksOn, markIn, notesOf, PEN,
  seenUnder, spotsOf, withDrawing, type Box, type Look, type Shape,
} from '@jackofsome/pdf/over';
import { entry, inherited, text } from './entries.ts';
import { drawnStates, flagsOf, kindOf, valueIn } from './fields.ts';
import { draw, frameOf, toDraw } from './frame.ts';
import { closed, repack } from './settle.ts';
import type { Matrix } from './types.ts';

const name = PDFName.of;
const LAYER = name('OC');
const WIDGET = name('Widget');
const OFF = name('Off');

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
 * all of this stays as it is. Nor can what a button shows in one of its states only, above all its mark: it would still be there
 * once somebody has changed that.
 */
export function lower(page: PDFPageLeaf, places: Box[], { isOnSeveral, isSecret }: Known): Lowered {
  const looks = [...looksOn(page, { everywhere: true })];
  const hiding = new Set(looks.filter((look) => hides(page, look, places)));
  const harmless = looks.filter((look) => !hiding.has(look) && places.some((place) => areOver(look.box, place)));
  const hasPictures = harmless.some(({ drawing }) => drawing && hasPicture(drawing));

  const staysUp = ({ note, drawing }: Look) =>
    note.has(LAYER) || (!drawing && entry(note, 'Subtype') !== WIDGET) || isHidden(note) || isOnSeveral(note);
  const up = new Set<Look>();
  const buttons = new Map<Look, Button>();
  // What lies over something that stays cannot go either.
  const staying: Box[] = [];
  if (hiding.size > 0) for (const look of looks) {
    if (staysUp(look) || staying.some((box) => areOver(box, look.box))) {
      up.add(look);
      staying.push(look.box);
      continue;
    }
    const button = apart(page, look);
    if (!button) continue;
    buttons.set(look, button);
    staying.push(...spotsOf(page, button.left));
  }
  /** What goes onto the page, the topmost first. */
  const down: Look[] = [];
  for (const look of [...looks].reverse()) {
    if ((hiding.has(look) && !up.has(look)) || down.some(({ box }) => areOver(box, look.box))) down.push(look);
  }
  const isCovered = [...hiding].some((look) => up.has(look) || (buttons.has(look) && isPaintedOver(page, buttons.get(look)!.left, places, PEN)))
    || notesOf(page).some((note) => isIn(note, places) && (showsChosenLines(note) || showsSolidMark(note, places)));

  const grounds: Ground[] = [];
  /** How that looks there. */
  const laid: Look[] = [];
  for (const look of down) {
    const ground = putDown(page, look, laid.filter(({ box }) => areOver(box, look.box)), isSecret(look.note), buttons.get(look));
    if (!ground) continue;
    grounds.unshift(ground);
    laid.push(withDrawing(look, look.note.context.lookup(ground.drawing) as PDFRawStream));
  }
  return { isCovered, grounds, hasPictures };
}

/** Whether it is a box that is ticked, or the one of several round buttons that is chosen. */
function isOn(note: PDFDict): boolean {
  const state = entry(note, 'AS');
  return state instanceof PDFName && state !== OFF && kindOf(note) === 'button';
}

/**
 * Whether a button that is on has a mark over one of these places that nobody can read through. Readers may write it themselves.
 * If the file does not say which one it is, a round button has a dot, and a box a tick.
 */
function showsSolidMark(note: PDFDict, places: Box[]): boolean {
  const mark = text(entry(entry(note, 'MK'), 'CA')) || (flagsOf(note) & AcroButtonFlags.Radio ? 'l' : '4');
  if (!isSolidMark(mark) || !isOn(note) || isHidden(note)) return false;
  const middle = markIn(boxIn(entry(note, 'Rect'))!);
  return places.some((place) => areOver(middle, place));
}

/** A button that has a drawing for each of its states, taken apart. */
interface Button {
  /** What all of them begin with, for the page: its ground and its frame. Undefined if there is no such thing. */
  ground?: Uint8Array;
  /** What each of them has besides. That stays in it, and says which state it is in. */
  rests: Map<PDFName, PDFRawStream>;
  /** How it looks with what is left for its state. */
  left: Look;
}

/** Undefined for all that is no button, and for one that looks the same whether it is on or off. */
function apart(page: PDFPageLeaf, look: Look): Button | undefined {
  const { note, drawing } = look;
  const states = kindOf(note) === 'button' ? drawnStates(note) : undefined;
  if (!states || !drawing) return undefined;
  const drawings = states.keys().map((state) => [state, states.lookup(state)] as const)
    .filter((one): one is readonly [PDFName, PDFRawStream] => one[1] instanceof PDFRawStream);
  // If there is none for Off, readers show nothing then, and so there is nothing that it shows in every state.
  const isDrawnOff = drawings.some(([state]) => state === OFF);
  const ends = isDrawnOff ? alikeAtFirst(page, drawings.map(([, one]) => withDrawing(look, one))) : [];
  const rests = new Map(drawings.map(([state, one], index) => [state, ends[index] ? without(one, ends[index]) : one]));
  const state = entry(note, 'AS') as PDFName;
  const end = ends[drawings.findIndex(([one]) => one === state)];
  return { ground: end ? closed(unpacked(drawing).subarray(0, end)) : undefined, rests, left: withDrawing(look, rests.get(state)!) };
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

/** Takes what goes onto the page out of a field or a note. What was `over` it is on the page by now, and what that hid must not come to light. */
function putDown(page: PDFPageLeaf, look: Look, over: Look[], isSecret: boolean, button?: Button): Ground | undefined {
  const { note, drawing, edges, fit } = look;
  const { context } = note;
  let ground: PDFRef | undefined;
  const put = (drawing: PDFRawStream, content?: Uint8Array) => {
    const own = toDraw(drawing);
    own.dict.set(name('BBox'), context.obj(edges));
    if (content) repack(own, content);
    ground = context.register(own);
  };
  if (button) {
    if (button.ground) {
      put(drawing!, button.ground);
      const states = drawnStates(note)!.clone();
      for (const [state, rest] of button.rests) states.set(state, context.register(rest));
      setLooks(note, states);
    }
  } else if (drawing) {
    const kind = kindOf(note);
    const { below, above } = parted(drawing, kind !== 'text' && kind !== 'choice', isSecret);
    put(drawing, below);
    const isCut = above.length > 0 && over.length > 0;
    const rest = context.register(withContent(drawing, isCut ? joined([cutTo(seenUnder(page, look, over)), above]) : above));
    const states = drawnStates(note)?.clone();
    states?.set(entry(note, 'AS') as PDFName, rest);
    setLooks(note, states ?? rest);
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

function setLooks(note: PDFDict, normal: PDFDict | PDFRef): void {
  const looks = (entry(note, 'AP') as PDFDict).clone();
  looks.set(name('N'), normal);
  note.set(name('AP'), looks);
}

/** The same drawing with something else in it. */
function withContent({ dict, contents }: PDFRawStream, content: Uint8Array): PDFRawStream {
  const copy = PDFRawStream.of(dict.clone(), contents);
  repack(copy, content);
  return copy;
}

/** The commands after which nothing is seen but what is in one of these shapes. */
function cutTo(shapes: Shape[]): Uint8Array {
  const path = shapes.flatMap((shape) => [...shape.map(([x, y], index) => (index === 0 ? moveTo(x, y) : lineTo(x, y))), closePath()]);
  return new TextEncoder().encode([...(path.length > 0 ? path : [rectangle(0, 0, 0, 0)]), clip(), endPath()].join(' '));
}

const WRITING: ReadonlySet<string> = new Set(['Tj', 'TJ', '\'', '"']);
/** The commands that paint a path. What it was cut to stays, also if nothing is painted. */
const PATHS: ReadonlySet<string> = new Set(['S', 's', 'f', 'F', 'f*', 'B', 'B*', 'b', 'b*']);
const PAINTING: ReadonlySet<string> = new Set([...PATHS, 'Do', 'sh', 'ID']);
const NOT_PAINTED = Uint8Array.of(0x6e);
/** The commands that are only about letters, and those that say what a part of a drawing is. */
const ABOUT_LETTERS: ReadonlySet<string> = new Set([
  ...WRITING, 'BT', 'ET', 'Tf', 'Td', 'TD', 'Tm', 'T*', 'Tc', 'Tw', 'Tz', 'TL', 'Ts', 'Tr', 'BMC', 'BDC', 'EMC', 'MP', 'DP',
]);

/**
 * What a drawing shows besides its letters. Undefined if that is nothing, or if there is no telling: this one may leave its
 * letters to another drawing.
 */
export function withoutLetters(drawing: PDFRawStream): Uint8Array | undefined {
  const others = entry(entry(drawing.dict, 'Resources'), 'XObject');
  const said: Uint8Array[] = [];
  /** How much of it there is up to the last thing that is painted. */
  let end = 0;
  try {
    const commands = new Commands(unpacked(drawing, { upToDamage: true }));
    for (let command = commands.next(); command; command = commands.next()) {
      if (commands.lacks || ABOUT_LETTERS.has(command)) continue;
      const other = command === 'Do' && others instanceof PDFDict ? others.lookup(nameOf(commands.name)) : undefined;
      if (command === 'Do' && !(other instanceof PDFRawStream && isPicture(other))) return undefined;
      said.push(commands.said);
      if (PAINTING.has(command)) end = said.length;
    }
  } catch {
    return undefined;
  }
  return end > 0 ? closed(joined(said.slice(0, end))) : undefined;
}

/** The same drawing without all that is painted up to there. What comes after it finds everything as it was. */
function without(drawing: PDFRawStream, end: number): PDFRawStream {
  const rest: Uint8Array[] = [];
  let isEmpty = true;
  const commands = new Commands(unpacked(drawing));
  for (let command = commands.next(); command; command = commands.next()) {
    if (commands.lacks) continue;
    const isPainted = PAINTING.has(command);
    if (!isPainted || commands.to > end) rest.push(commands.said);
    else if (PATHS.has(command)) rest.push(NOT_PAINTED);
    isEmpty &&= commands.to <= end || !(isPainted || WRITING.has(command));
  }
  return withContent(drawing, isEmpty ? new Uint8Array() : joined(rest));
}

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
