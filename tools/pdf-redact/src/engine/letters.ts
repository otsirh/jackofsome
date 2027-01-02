import { AnnotationMode, normalizeUnicode, OPS, Util, type PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { around, clipTo, overlap, rectFrom, type Point, type Rect } from '../boxes.ts';
import { asLetters, GAP, UNREAD } from './same.ts';

/** Where the drawing of a page has a letter: in which of the texts that are drawn one after another, and as which piece of that text. */
export type Drawn = readonly [text: number, piece: number];

/** A letter where the page shows it. A space, or the end of a line, stands where the letter before it does. */
export interface Letter {
  text: string;
  /** In points of the page as the reader sees it, and with room to spare. The letter is in the middle, or what the page shows of it. */
  rect: Rect;
  /** The page is cut to something else there. What it says can be copied all the same. */
  isCutAway: boolean;
  /** More than one, if the page has the letter there more than once. A space has none. */
  drawn: Drawn[];
}

/**
 * How far a letter may reach, in parts of the font size: below its line, above it, and out of its own
 * width on either side, where slanted letters lean. Measured on the letters of documents in over
 * thirty languages: with less, an accent or a tail stayed in sight.
 */
const [BELOW, ABOVE, BESIDE] = [0.3, 1, 0.15];
/** The same where marks are drawn on their own, or one over another as in Thai. Around every letter it would be too much: into the line above. */
const [BELOW_MARKS, ABOVE_MARKS] = [0.35, 1.25];
const MARKS = /^\p{M}|\p{M}.*\p{M}/u;

/** A matrix of a PDF: six numbers. `Util.transform(outer, inner)` applies the inner one first. */
type Matrix = number[];
const SAME: Matrix = [1, 0, 0, 1, 0, 0];

/** One character of the text, where it is. */
interface Spot {
  text: string;
  /** On the line, at its left end. */
  start: Point;
  rect: Rect;
  isCutAway: boolean;
  /** Not known of a letter that is not among what was drawn, or is in a pattern. */
  drawn?: Drawn;
}

/** One character where it was drawn. */
export interface Place extends Spot {
  /** Enough of it is on the page to be read. */
  isOnPage: boolean;
  line: Line;
  /** How far it is to the next one, in font sizes. */
  width: number;
  /** What lies on the page and has it, such as a field. */
  note?: string;
}

/** What the letters of a text have in common. */
interface Line {
  /** From font sizes to the page as the reader sees it. */
  matrix: Matrix;
  /** How high the letters are, in font sizes. */
  height: number;
  vertical: boolean;
}

/** A letter as pdf.js hands it over to be drawn. Its measures are in thousandths of the font size. */
interface Glyph {
  unicode: string;
  /** In a font whose letters are drawings: the name of this one. */
  operatorListId?: string;
  width: number;
  isSpace: boolean;
  /** Only in vertical writing: how far it is to the next letter, and where in the letter the line goes through. */
  vmetric?: [number, number, number];
}

type Steps = Pick<Awaited<ReturnType<PDFPageProxy['getOperatorList']>>, 'fnArray' | 'argsArray'>;

/** A font as pdf.js gives it, as far as it matters to where its letters are. */
interface Font {
  /** From the measures of its letters to font sizes. */
  fontMatrix?: Matrix;
  vertical?: boolean;
  /** If each letter is a drawing of its own: how it is drawn, by its name. */
  charProcOperatorList?: ReadonlyMap<string, Steps>;
}
type Items = Awaited<ReturnType<PDFPageProxy['getTextContent']>>['items'];
type Item = Extract<Items[number], { str: string }>;

/** A piece of text that was drawn in one go, or what stands between two of them. */
interface Piece {
  str: string;
  item?: Item;
  /** The same text once more in the same place. It is not read twice. */
  again?: Item[];
  /**
   * What it is for the order of reading: R for letters of Arabic and Hebrew, L for any others, N for digits, a point for other
   * signs, and a space for what is between them. Where the next piece is further back on the line, that is a |.
   */
  kind: string;
}

/** From this many font sizes on, pdf.js sees a space between two letters, and from the other one on it starts a new piece. */
const [SPACE, WIDE] = [0.102, 0.6];
/** Past ten letters it does not matter how many more there are, and beside a tiny letter it could be millions. */
const MOST_TABS = 10;

/**
 * The text of a page in pieces, in the order they are read, with what stands between them, for that decides whether their
 * letters are one word. After a change of font a word just goes on. A wide space is a tab for every letter there is room for,
 * so that the letters in the boxes of a form can be told from words. A '\f' is on either side of a small raised number, a '\n'
 * where the line is gone over once more, and a '\v' where a piece is out of place in any other way.
 *
 * All of it is measured here: pdf.js does not say the last three, and the width it has for a space leaves out the scale of
 * what is drawn.
 */
function piecesOf(items: Items): Piece[] {
  const lines: Piece[][] = [[]];
  let last: Item | null = null;
  let lastPiece: Piece | undefined;
  let isNote = false;
  for (const item of items) {
    if (!('str' in item)) continue;
    const line = lines.at(-1)!;
    if (item.str.trim()) {
      const kind = kindOf(item);
      const { gap, off, isBack, isAgain } = last ? stepBetween(last, item) : NO_STEP;
      // A mark belongs to its letter, wherever it is drawn.
      const isMark = /^\p{M}+$/u.test(item.str);
      if (last && !isMark && !isAgain) {
        const space = gap < SPACE ? '' : gap < WIDE ? ' ' : '\t'.repeat(Math.min(Math.round(gap), MOST_TABS));
        // Words that were recognized on a scanned page are not in line either, but they have a space between them.
        const isOut = off && !space && !/\s$/.test(last.str);
        const isTurn = isNote ? off : isOut && /[N.]/.test(kind) && sizeOf(item) <= sizeOf(last);
        if (isTurn) isNote = !isNote;
        const between = gap < -1 ? '\n' : isTurn ? `\f${space}` : isOut || gap < -0.2 ? '\v' : space;
        if (between || isBack) line.push({ str: between, kind: isBack ? '|' : ' ' });
      }
      const piece: Piece = isAgain ? lastPiece! : { str: item.str, item, kind, again: [] };
      if (isAgain) piece.again!.push(item);
      else line.push(piece);
      if (!isMark || (!off && gap > -0.2)) [last, lastPiece] = [item, piece];
    }
    if (item.hasEOL) {
      line.push({ str: '\n', kind: '|' });
      lines.push([]);
      [last, lastPiece, isNote] = [null, undefined, false];
    }
  }
  return lines.flatMap(inReadingOrder);
}

const kindOf = ({ str, dir }: Item) => (/\p{L}/u.test(str) ? (dir === 'rtl' ? 'R' : 'L') : /\p{N}/u.test(str) ? 'N' : '.');
const sizeOf = ({ transform }: Item) => Math.hypot(transform[2], transform[3]) || 1;

interface Step {
  /** From the end of the one piece to the start of the other, in parts of the font size. Below zero they overlap. */
  gap: number;
  /** The other is not on the same line, but above or below it. */
  off: boolean;
  /** And so far that it is on another one, and not only a little higher, like the number of a note. */
  isApart: boolean;
  isBack: boolean;
  /** The same text once more in the same place, as some programs do to make it bold. */
  isAgain: boolean;
}
const NO_STEP: Step = { gap: 0, off: false, isApart: false, isBack: false, isAgain: false };

function stepBetween(last: Item, next: Item): Step {
  const size = sizeOf(next);
  const [a, b, , , x, y] = last.transform;
  const [dx, dy] = [next.transform[4] - x, next.transform[5] - y];
  const unit = (Math.hypot(a, b) || 1) * size;
  let [along, above, own, its] = [(dx * a + dy * b) / unit, (dy * a - dx * b) / unit, last.width / size, next.width / size];
  // Written from the top down.
  if (last.dir === 'ttb') [along, above, own, its] = [-above, along, last.height / size, next.height / size];
  const isBack = along < 0;
  return {
    // Arabic and Hebrew are drawn from either side.
    gap: isBack && (last.dir === 'rtl' || next.dir === 'rtl') ? -along - its : along - own,
    off: Math.abs(above) > 0.1,
    isApart: Math.abs(above) > 0.5,
    isBack,
    isAgain: last.str === next.str && Math.hypot(along, above) < Math.min(0.1, own / 2),
  };
}

/**
 * Arabic and Hebrew are read from the right, but mostly drawn from the left. pdf.js puts the letters of a piece in order and
 * leaves the pieces as they were drawn, and where Chromium prints Arabic, every letter is a piece. So the same is done here
 * with the pieces of a line, by the rules that pdf.js has for the letters of a piece.
 */
function inReadingOrder(line: Piece[]): Piece[] {
  const lettersOfKind = (wanted: string) => line.reduce((sum, { str, kind }) => sum + (kind === wanted ? str.length : 0), 0);
  const [right, left] = [lettersOfKind('R'), lettersOfKind('L')];
  if (right === 0) return line;
  // Words of other letters in there, and the digits of a number, go on from the left.
  const fromTheLeft = (pieces: Piece[]) => turned(pieces, /L(?:[^R|]*[LN])?|N(?:\.*N)*/g);
  return turned(line, right < 0.3 * (right + left) ? /R(?:[^L|]*R)?/g : /[^|]+/g, fromTheLeft);
}

/** The pieces with each of these stretches turned around, and then changed once more. */
function turned(pieces: Piece[], stretches: RegExp, change = (stretch: Piece[]) => stretch): Piece[] {
  const parts: Piece[][] = [];
  let done = 0;
  for (const { 0: { length }, index } of pieces.map(({ kind }) => kind).join('').matchAll(stretches)) {
    parts.push(pieces.slice(done, index), change(pieces.slice(index, index + length).reverse()));
    done = index + length;
  }
  return [...parts, pieces.slice(done)].flat();
}

/** A part of a line with no wide gap in it: a line of a column, or one of a cell in a table. */
interface Stretch {
  pieces: Piece[];
  /** Where it begins and ends along its line, and how high that line is, all in the direction it is written in. */
  from: number;
  to: number;
  at: number;
  size: number;
  direction: string;
}

/** In font sizes, how far below a line the next one of the same column may be. That is a little more than where every other line is left empty. */
const NEXT_LINE = 2.5;
/** No table has as many cells side by side, and a broken page may have all it says in one place. */
const MOST_CELLS = 1000;

/**
 * The same pieces a column after the other, or nothing if they come like that anyway. Many a statement of a bank is printed a
 * line at a time, right across the table. If a name goes on in the next line of its cell, what stands in the other cells is
 * between its two parts then. In a text in two columns it can be the same.
 */
function byColumns(pieces: Piece[]): Piece[] | undefined {
  const stretches: Stretch[] = [];
  let isOpen = false;
  for (const piece of pieces) {
    const { item, str } = piece;
    const last = stretches.at(-1);
    if (!item) {
      // In a narrow column with straight edges there may be room for a letter between two words, but hardly for two.
      if (/[\n\v]|\t\t/.test(str)) isOpen = false;
      else if (isOpen) last!.pieces.push(piece);
      continue;
    }
    const [a, b, , , x, y] = item.transform as Matrix;
    const unit = Math.hypot(a!, b!) || 1;
    const from = (x! * a! + y! * b!) / unit;
    const to = from + item.width;
    if (last && isOpen) {
      last.pieces.push(piece);
      last.from = Math.min(last.from, from);
      last.to = Math.max(last.to, to);
    } else {
      const direction = item.dir === 'ttb' ? item.dir : [a!, b!].map((along) => (along / unit).toFixed(1)).join(' ');
      stretches.push({ pieces: [piece], from, to, at: (y! * a! - x! * b!) / unit, size: sizeOf(item), direction });
      isOpen = true;
    }
  }

  // Where Chinese is written from the top down, its lines are the columns.
  const fromTheTop = stretches.filter(({ direction }) => direction !== 'ttb').sort((one, other) => other.at - one.at);
  const below = new Map<Stretch, Stretch>();
  const isBelow = new Set<Stretch>();
  for (const [index, one] of fromTheTop.entries()) {
    let nearest: Stretch | undefined;
    for (const other of fromTheTop.slice(index + 1, index + MOST_CELLS)) {
      const down = (one.at - other.at) / one.size;
      if (down > NEXT_LINE || (nearest && nearest.at - other.at > 0.5 * one.size)) break;
      const shared = Math.min(one.to, other.to) - Math.max(one.from, other.from);
      if (down < 0.5 || other.direction !== one.direction || shared < 0.5 * Math.min(one.to - one.from, other.to - other.from)) continue;
      if (!nearest || other.from < nearest.from) nearest = other;
    }
    if (!nearest || isBelow.has(nearest)) continue;
    below.set(one, nearest);
    isBelow.add(nearest);
  }

  const columns = stretches.filter((stretch) => !isBelow.has(stretch)).map((top) => {
    const column: Stretch[] = [];
    for (let next: Stretch | undefined = top; next; next = below.get(next)) column.push(next);
    return column;
  });
  if (columns.flat().every((stretch, index) => stretch === stretches[index])) return undefined;
  // What is at the end of a column does not go on at the top of whichever comes next here.
  return columns.flatMap((column) => [...column.flatMap(({ pieces }) => [...pieces, { str: '\n', kind: '|' }]), { str: GAP, kind: '|' }]);
}

/** The letters that pdf.js gives. Where a font does not name one, there is a character that nobody writes. */
const named = (text: string) => asLetters(text.replace(/[\0-\x08\x0e-\x1f\x7f-\x9f]/g, UNREAD));

/** Left as it was drawn: an "ﬁ" that is one letter on the page would otherwise be two. */
const itemsOf = async (page: PDFPageProxy): Promise<Items> => (await page.getTextContent({ disableNormalization: true })).items;

/** The pieces of a page line by line, as they are drawn, and once more by columns if that is another order. */
function readingsOf(items: Items): Piece[][] {
  const pieces = piecesOf(items);
  const columns = byColumns(pieces);
  return columns ? [pieces, columns] : [pieces];
}

/** What a page says, letter for letter as `lettersOf` has it, and how many letters of it pdf.js has read. */
export async function textOn(page: PDFPageProxy): Promise<{ text: string; count: number }> {
  const items = await itemsOf(page);
  // Where the letters are takes a reading of all that the page draws. In Arabic there is no way around it: "لا" is one shape
  // in many fonts, and pdf.js turns its letters around with the rest of the line.
  const mayBeTurned = items.some((item) => 'str' in item && item.dir === 'rtl' && item.str.trim().length > 1);
  const texts = mayBeTurned
    ? (await lettersFrom(page, items)).map((letters) => letters.map(({ text }) => text).join(''))
    : readingsOf(items).map((pieces) => withUnread(pieces.map(({ str, item }) => (item ? named(str) : str)).join('')));
  return { text: texts.join(`\n${GAP}`), count: items.reduce((sum, item) => sum + ('str' in item ? countOf(item.str) : 0), 0) };
}

/** How many letters there are in a text. pdf.js drops two signs from one that has Arabic or Hebrew in it. */
function countOf(text: string): number {
  let count = text.length;
  for (let at = 0; at < text.length; at++) {
    // There can be millions of them, and nearly all are told by their number.
    const code = text.charCodeAt(at);
    if (code === 0x20 || code === 0x3c || code === 0x3e || (code > 0x08 && code < 0x0e) || (code >= 0xa0 && /\s/.test(text[at]!))) count--;
  }
  return count;
}

/** All the letters that a page draws, in short. Whoever has read fewer has not read them all. */
export interface Summary {
  /** How many are written on the page itself. */
  count: number;
  /** What the fields and notes on it show, by their names. */
  notes: Map<string, string>;
}

export async function summaryOf(page: PDFPageProxy, steps: Steps): Promise<Summary> {
  let count = 0;
  const notes = new Map<string, string>();
  for (const { text, note, isOnPage } of await drawnOn(page, steps, true)) {
    if (note !== undefined) notes.set(note, (notes.get(note) ?? '') + text);
    else if (isOnPage) count += countOf(text);
  }
  return { count, notes };
}

/** What belongs to no writing, only to a font. Adobe has given some of these a meaning: pieces of large brackets, accents, and signs such as ©. */
const NO_LETTER = String.raw`(?![\uf6c9-\uf6fe\uf8e5-\uf8ff])[\p{Co}\p{NChar}]`;
const NO_LETTERS = new RegExp(NO_LETTER, 'gu');
/**
 * A word with such letters in it is as unknown as one in a font that does not name its letters. But a single sign of this kind,
 * or one again and again, is mostly the dot before a line, or a little picture.
 */
const withUnread = (text: string) => (/[\p{Co}\p{NChar}]/u.test(text)
  ? text.replace(/[\p{L}\p{M}\p{N}\p{Co}\p{NChar}\ufffd]{2,}/gu, (word) => (new Set(word).size > 1 ? word.replace(NO_LETTERS, (sign) => UNREAD.repeat(sign.length)) : word))
  : text);

/** What draws only the text of a page. pdf.js does not give the text of what lies on it either. */
const readPlaces = async (page: PDFPageProxy) => drawnOn(page, await page.getOperatorList({ annotationMode: AnnotationMode.DISABLE }));

/**
 * The text of a page, letter by letter, in the order it is read. pdf.js puts the text together, but
 * then says only where each piece of it starts and how long it is. Where every letter goes is in the
 * operations that draw the page, and they come in the same order as the pieces. If the page has columns
 * that are not drawn one after another, the same letters come once more, in the order of those.
 *
 * What is drawn and can be seen is all here, also where pdf.js leaves it out of the text: a line that the edge of the page
 * goes through, a drawing that it has met outside the page before, the letters in a pattern or in a mask.
 */
export const lettersOf = async (page: PDFPageProxy, read = () => readPlaces(page)): Promise<Letter[][]> => lettersFrom(page, await itemsOf(page), read);

const lettersFrom = async (page: PDFPageProxy, items: Items, read = () => readPlaces(page)): Promise<Letter[][]> =>
  lettersAt(page, (await read()).filter(({ note }) => note === undefined), items);

/** The letters that are drawn in these places, in the order they are read. `items` is what pdf.js has read of them. */
export function lettersAt(page: PDFPageProxy, places: Place[], items: Items = []): Letter[][] {
  const view = page.getViewport({ scale: 1 });
  const back: Matrix = Util.inverseTransform(view.transform);
  const drawnIn = new Map<Item, Letter[]>();
  const letterAt = (char: string, { rect, isCutAway, drawn }: Spot): Letter =>
    ({ rect: clipTo(rect, view), isCutAway, text: named(normalizeUnicode(char)), drawn: drawn ? [drawn] : [] });

  /** All the pieces in the order they are drawn, also those that pdf.js has not read. */
  const all: Items = [];
  let [last, isOwn, isOpen]: [Item | undefined, boolean, boolean] = [undefined, false, false];
  const add = (item: Items[number], own: boolean) => {
    if (!('str' in item)) return;
    if (item.str.trim()) {
      if (last && isOpen && (own || isOwn) && stepBetween(last, item).isApart) all.push({ ...item, str: '', hasEOL: true });
      [last, isOwn, isOpen] = [item, own, true];
    }
    if (item.hasEOL) isOpen = false;
    all.push(item);
  };
  let next = 0;
  /** What is drawn from here up to this place was not read. */
  const passOver = (end: number) => {
    while (next < end) {
      const glyph = [places[next++]!];
      while (next < end && places[next]!.start === glyph[0]!.start) glyph.push(places[next++]!);
      if (!glyph[0]!.isOnPage || glyph.every(({ text }) => countOf(text) === 0)) continue;
      const own = pieceOf(glyph, back);
      drawnIn.set(own, glyph.map((place) => letterAt(place.text, place)));
      add(own, true);
    }
  };

  for (const item of items) {
    if (!('str' in item) || !item.str.trim()) {
      add(item, false);
      continue;
    }
    const { str, dir, transform, width } = item;
    // A text in Arabic or Hebrew is put in the order it is read. From its end, it is as it was drawn: from left to right.
    const chars = dir === 'rtl' ? Array.from(str).reverse() : Array.from(str);
    const visible = chars.filter((char) => char.trim());
    const matrix: Matrix = Util.transform(view.transform, transform);

    let first = next;
    // What was drawn outside the page is not in the text, so the two are matched again at every piece.
    if (visible.length > 0) while (first < places.length && !startsAt(places[first]!, matrix)) first++;
    if (visible.length > 0 && first === places.length) first = nearestWith(visible, places, next, matrix);
    let own: Spot[];
    if (first < places.length) {
      passOver(first);
      const drawn: Place[] = [];
      for (; next < places.length && drawn.length < visible.length; next++) {
        // pdf.js drops these from a text that has Arabic or Hebrew in it.
        if (/[<>]/.test(places[next]!.text) && !/[<>]/.test(str)) continue;
        drawn.push(places[next]!);
      }
      own = inOrder(visible, drawn);
    } else {
      // Not among what was drawn, for whatever reason: then its length, shared out evenly.
      const share = width / (Math.hypot(transform[0], transform[1]) || 1) / visible.length;
      own = visible.map((text, index) => ({ text, start: { x: index, y: 0 }, rect: roomFor(matrix, index * share, (index + 1) * share), isCutAway: false }));
    }
    add(item, false);

    // The letters that are one shape stay in their order.
    const line: Letter[][] = [];
    let start: Point | undefined;
    for (const char of chars) {
      const spot = char.trim() ? own.shift() : undefined;
      const before = line.at(-1)?.[0];
      if (!spot && !before) continue;
      const letter = spot ? letterAt(char, spot) : { ...before!, text: named(normalizeUnicode(char)), drawn: [] };
      if (spot && spot.start === start) line.at(-1)!.push(letter);
      else line.push([letter]);
      start = spot?.start;
    }
    drawnIn.set(item, (dir === 'rtl' ? line.reverse() : line).flat());
  }
  passOver(places.length);

  const readings = readingsOf(all);
  for (const { item, again } of readings[0]!) {
    for (const copy of again ?? []) drawnIn.get(copy)!.forEach(({ drawn }, index) => drawnIn.get(item!)![index]?.drawn.push(...drawn));
  }
  return readings.map((pieces) => {
    const letters: Letter[] = [];
    for (const { str, item } of pieces) {
      const before = letters.at(-1);
      if (item) letters.push(...drawnIn.get(item)!);
      else if (before) letters.push(...Array.from(str, (text) => ({ ...before, text, drawn: [] })));
    }
    const text = letters.map(({ text }) => text).join('');
    const known = withUnread(text);
    let from = 0;
    return known === text ? letters : letters.map((letter) => ({ ...letter, text: known.slice(from, (from += letter.text.length)) }));
  });
}

/** A letter that pdf.js has not read, as it gives those that it has: a piece of text, in the measures of the file. */
function pieceOf(glyph: Place[], back: Matrix): Item {
  const { start, width, line: { matrix: [a, b, c, d], height, vertical } } = glyph[0]!;
  const transform: Matrix = Util.transform(back, [a!, b!, c! * height, d! * height, start.x, start.y]);
  const str = glyph.map(({ text }) => text).join('');
  const high = Math.hypot(transform[2]!, transform[3]!);
  return {
    str, transform, fontName: '', hasEOL: false, dir: vertical ? 'ttb' : /[\p{scx=Arab}\p{scx=Hebr}\p{scx=Syrc}\p{scx=Thaa}]/u.test(str) ? 'rtl' : 'ltr',
    width: vertical ? high : Math.abs(width) * Math.hypot(transform[0]!, transform[1]!), height: vertical ? Math.abs(width) * high / height : high,
  };
}

const startsAt = ({ start }: Spot, matrix: Matrix) => Math.hypot(start.x - matrix[4]!, start.y - matrix[5]!) < 0.01;

/**
 * From which place on the letters of a piece were drawn whose line begins outside the page. pdf.js leaves out the letters
 * there, and the space between them as well, so the rest begins a little off for it. But it is on the same line, and says the same.
 */
function nearestWith(letters: string[], places: Spot[], from: number, [a, b, c, d, x, y]: Matrix): number {
  let [nearest, least] = [places.length, Infinity];
  for (let index = from; index < places.length; index++) {
    const [across, down] = [places[index]!.start.x - x!, places[index]!.start.y - y!];
    const far = Math.hypot(across, down);
    // Along the line, or down it if it is written like that.
    const off = Math.min(Math.abs(across * b! - down * a!) / Math.hypot(a!, b!), Math.abs(across * d! - down * c!) / Math.hypot(c!, d!));
    if (far < least && off < 0.01 && letters.every((letter, at) => places[index + at]?.text === letter)) [nearest, least] = [index, far];
  }
  return nearest;
}

/**
 * What was drawn, in the order of the text. The two are the same, but for what runs against the rest
 * of its line: a number in Arabic, or a Hebrew name in English. There the text is what was drawn, from
 * its other end.
 */
function inOrder(chars: string[], drawn: Spot[]): Spot[] {
  if (drawn.every(({ text }, index) => text === chars[index])) return drawn;
  const order: Spot[] = [];
  while (order.length < drawn.length) {
    const from = order.length;
    const isTurned = (to: number) => {
      for (let index = from; index <= to; index++) if (chars[index] !== drawn[from + to - index]!.text) return false;
      return true;
    };
    // The longest there is: a number that starts and ends with the same digit would do with less.
    let to = drawn.length - 1;
    while (to > from && !isTurned(to)) to--;
    order.push(...drawn.slice(from, to + 1).reverse());
  }
  return order;
}

/** The part of the page around a letter that takes up this much of its line. */
const roomFor = (matrix: Matrix, left: number, right: number): Rect => onPage([left - BESIDE, -BELOW, right + BESIDE, ABOVE], matrix);

/** The part of the page around a box in what is being drawn: left, bottom, right, top. */
function onPage(box: ArrayLike<number>, matrix: Matrix): Rect {
  const bounds = [Infinity, Infinity, -Infinity, -Infinity] as [number, number, number, number];
  Util.axialAlignedBoundingBox(Array.from(box) as [number, number, number, number], matrix, bounds);
  return rectFrom({ x: bounds[0], y: bounds[1] }, { x: bounds[2], y: bounds[3] });
}

/** With less of it left than this, nobody can read a letter: most of its room is the room to spare. */
const LEAST = 1 / 3;

/** Left, bottom, right and top, as a PDF counts. */
type Box = [left: number, bottom: number, right: number, top: number];

/** What paints a picture or a stencil. Each of them is one wide and one high, in what is being drawn. */
const PICTURES = new Set<number>([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject, OPS.paintSolidColorImageMask]);
const PICTURE: Box = [0, 0, 1, 1];

/** What draws the line of a path. Half of it is outside the path. */
const STROKES = new Set<number>([OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);

/** The box around all that these steps paint, but for letters. */
function inkOf({ fnArray, argsArray }: Steps, start: Matrix): Box | undefined {
  const bounds: Box = [Infinity, Infinity, -Infinity, -Infinity];
  const saved: Matrix[] = [];
  let space = start;
  let line = 1;
  for (const [index, operation] of fnArray.entries()) {
    const args = argsArray[index];
    if (operation === OPS.setLineWidth) line = args[0];
    if (operation === OPS.save || operation === OPS.paintFormXObjectBegin) saved.push(space);
    if (operation === OPS.restore || operation === OPS.paintFormXObjectEnd) space = saved.pop() ?? space;
    const change = operation === OPS.transform ? args : operation === OPS.paintFormXObjectBegin ? args[0] : undefined;
    if (change) space = Util.transform(space, change);
    // Of a small stencil pdf.js makes a path, and says with it how many dots the stencil had.
    const isPicture = PICTURES.has(operation) || (operation === OPS.constructPath && args[0] === OPS.rawFillPath);
    const box: ArrayLike<number> | undefined = isPicture ? PICTURE : operation === OPS.constructPath ? args[2] : undefined;
    const beside = operation === OPS.constructPath && STROKES.has(args[0]) ? line / 2 : 0;
    if (box) Util.axialAlignedBoundingBox([box[0]! - beside, box[1]! - beside, box[2]! + beside, box[3]! + beside], space, bounds);
  }
  return bounds[0] < bounds[2] || bounds[1] < bounds[3] ? bounds : undefined;
}

/** How large the letters of a font are that are drawings, in font sizes. */
interface Shapes {
  below: number;
  above: number;
  /** What each of them paints, by its name. A space paints nothing. */
  ink: Map<string, Box>;
}
const measured = new WeakMap<Font, Shapes>();

/**
 * In most fonts a letter is about as large as the font size says. But where the letters are drawings, as in the fonts of little
 * pictures that TeX uses, the size may be 0.12 and the letter a hundred times as large. So there it goes by what is drawn.
 */
function shapesOf(font: Font): Shapes | undefined {
  const { charProcOperatorList: drawings, fontMatrix } = font;
  if (!drawings) return undefined;
  const known = measured.get(font);
  if (known) return known;
  const ink = new Map<string, Box>();
  for (const [name, steps] of drawings) {
    const box = inkOf(steps, fontMatrix ?? [0.001, 0, 0, 0.001, 0, 0]);
    if (box) ink.set(name, box);
  }
  // As high as the highest of them, so that a comma has the same room on the line as the letter before it.
  const [lowest, highest] = Array.from(ink.values()).reduce(([low, high], [, bottom, , top]) => [Math.min(low, bottom), Math.max(high, top)], [Infinity, -Infinity]);
  const isUsual = ink.size === 0 || (lowest > -1 && highest > BELOW && highest < 2);
  const own: Shapes = { below: isUsual ? BELOW : -lowest, above: isUsual ? ABOVE : highest, ink };
  measured.set(font, own);
  return own;
}

/** A pattern as pdf.js gives it: what it draws in a cell, and where the cells are. */
type Pattern = [kind: string, color: unknown, cell: Steps, matrix: Matrix, box: Box, across: number, down: number, ...unknown[]];
/**
 * What is drawn in a pattern comes again in each of its cells, and there can be patterns in patterns. After so many steps and
 * letters on one page it is enough, and all that is there counts as not read. Tiny print all over a page has a tenth of it.
 */
const MOST_INSIDE = 1_000_000;
/** What fills a path, and not only draws its line. */
const FILLS = new Set<number>([OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);

const withText = new WeakMap<Steps, boolean>();
/** Whether any of these steps draws letters, or fills something with a pattern that does. */
function drawsText(steps: Steps): boolean {
  const known = withText.get(steps);
  if (known !== undefined) return known;
  const does = steps.fnArray.some((operation, index) => operation === OPS.showText || (operation === OPS.setFillColorN && isPattern(steps.argsArray[index]) && drawsText(steps.argsArray[index][2])));
  withText.set(steps, does);
  return does;
}
const isPattern = (args: unknown[]): args is Pattern => args[0] === 'TilingPattern';

/** What the operations of a page change as they go, as far as it matters to where a letter lands. */
interface State {
  /** From what is being drawn to the page as the reader sees it. */
  space: Matrix;
  /** The same for a pattern, which stays in its place whatever it fills. */
  base: Matrix;
  /** What paths are filled with, if that has letters in it. */
  pattern?: Pattern;
  /** Where the next letter goes, and where its line started. */
  pen: Matrix;
  line: Matrix;
  size: number;
  font: Font;
  /** How much the letters are squeezed or stretched along the line. */
  stretch: number;
  /** Added after each letter, and after each space besides. */
  spacing: number;
  wordSpacing: number;
  leading: number;
  rise: number;
  /** All that can be seen of what is drawn now is in here. It may have any shape, and then there is less to see. */
  cut?: Rect;
}

/**
 * Where these steps draw each character of a text on a page, in the order they do. A reader draws text by the same
 * rules (PDF 32000-1, 9.4). Letters are also in the cells of a pattern, and in letters that are drawings themselves.
 *
 * `inShort`, a text that begins and ends on the page is one place. That is enough to count letters, and takes a fraction of the time.
 */
export async function drawnOn(page: PDFPageProxy, steps: Steps, inShort = false): Promise<Place[]> {
  const places: Place[] = [];
  const view = page.getViewport({ scale: 1 });
  const atFirst: State = {
    space: view.transform, base: view.transform, pen: SAME, line: SAME, size: 0, font: {}, stretch: 1, spacing: 0, wordSpacing: 0, leading: 0, rise: 0,
  };
  let now = atFirst;
  let texts = 0;
  let note: string | undefined;

  const isIn = ({ x, y }: Point) => x >= 0 && y >= 0 && x <= view.width && y <= view.height;
  const startLine = (line: Matrix) => {
    now = { ...now, line, pen: line };
  };
  const cutTo = (next: Rect) => {
    const { cut } = now;
    now = { ...now, cut: cut ? { x: Math.max(cut.x, next.x), y: Math.max(cut.y, next.y), ...overlap(cut, next) } : next };
  };
  const setFont = async (name: string, size: number) => {
    // A font that could not be read is only the reason why.
    const font = await new Promise<Font | string>((resolve) => page.commonObjs.get(name, resolve));
    now = { ...now, size, font: typeof font === 'string' ? {} : font };
  };

  /** The same few letters come thousands of times. */
  const known = new Map<string, { text: string; said: string[]; isMarked: boolean }>();
  const lookUp = (unicode: string) => {
    // The text has no marks that only tell how to lay it out, and where its spaces are is not needed.
    const text = /^\p{Cf}+$/u.test(unicode) ? '' : unicode.replace(/\s/g, '');
    const letter = { text, said: Array.from(text), isMarked: MARKS.test(unicode.normalize('NFKD')) };
    known.set(unicode, letter);
    return letter;
  };

  /** Puts down where the letters of a text are. What is returned are those with letters in them, and where these are drawn. */
  const show = (glyphs: (Glyph | number)[], outer: Drawn | null | undefined): [inside: Steps, space: Matrix, drawn: Drawn | null][] => {
    const { space, pen, size, font, stretch, spacing, wordSpacing, rise, cut, pattern } = now;
    const { fontMatrix, vertical = false, charProcOperatorList } = font;
    const unit = fontMatrix?.[0] ?? 0.001;
    const shapes = shapesOf(font);
    const drawings: ReturnType<typeof show> = [];
    const way: Matrix = Util.transform(space, pen);
    const matrix: Matrix = Util.transform(way, [size * stretch, 0, 0, size, 0, rise]);
    const [a, b, c, d, x, y] = matrix as [number, number, number, number, number, number];
    const [alongX, alongY] = vertical ? [way[2]!, way[3]!] : [way[0]! * stretch, way[1]! * stretch];
    const height = shapes ? (shapes.above + shapes.below) / (ABOVE + BELOW) : 1;
    const line: Line = { matrix, height, vertical };
    /** So far along the line, from the start of the text. */
    const at = (far: number): Point => ({ x: x + far * alongX, y: y + far * alongY });
    const moveOn = (far: number) => {
      now = { ...now, pen: Util.transform(pen, vertical ? [1, 0, 0, 1, 0, far] : [1, 0, 0, 1, far * stretch, 0]) };
    };
    if (inShort && !shapes && !pattern) {
      let [text, end] = ['', 0];
      for (const glyph of glyphs) {
        if (typeof glyph === 'number') {
          end -= glyph / 1000 * size;
          continue;
        }
        text += (known.get(glyph.unicode) ?? lookUp(glyph.unicode)).text;
        end += (vertical ? glyph.vmetric?.[0] ?? 0 : glyph.width) * unit * size + spacing + (glyph.isSpace ? wordSpacing : 0);
      }
      const [start, stop] = [at(0), at(end)];
      if (isIn(start) && isIn(stop)) {
        places.push({ text, start, rect: rectFrom(start, stop), isCutAway: false, isOnPage: true, line, width: 0, note });
        moveOn(end);
        return [];
      }
    }
    /** From the start of the text to the next letter. */
    let far = 0;
    for (const [piece, glyph] of glyphs.entries()) {
      // A number among the letters of a line brings the next one that much closer.
      if (typeof glyph === 'number') {
        far -= glyph / 1000 * size;
        continue;
      }
      const width = glyph.width * unit;
      const [down, across] = [(glyph.vmetric?.[0] ?? 0) * unit, (glyph.vmetric?.[1] ?? 0) * unit];
      const start = at(far);
      const { said, isMarked } = known.get(glyph.unicode) ?? lookUp(glyph.unicode);
      const ink = shapes?.ink.get(glyph.operatorListId!);
      const drawn = outer === undefined ? [texts, piece] as const : outer ?? undefined;
      // A letter that says it is a space, and is none.
      const letters = said.length === 0 && ink ? [UNREAD] : said;
      if (letters.length > 0) {
        let [left, bottom, right, top] = vertical
          ? [-across - BESIDE, down - BESIDE, width - across + BESIDE, BESIDE]
          : [-BESIDE * height, isMarked ? -BELOW_MARKS * height : -(shapes?.below ?? BELOW), width + BESIDE * height, isMarked ? ABOVE_MARKS * height : shapes?.above ?? ABOVE];
        if (ink) [left, bottom, right, top] = [Math.min(left, ink[0]), Math.min(bottom, ink[1]), Math.max(right, ink[2]), Math.max(top, ink[3])];
        const rect = {
          x: start.x + Math.min(a * left, a * right) + Math.min(c * bottom, c * top), y: start.y + Math.min(b * left, b * right) + Math.min(d * bottom, d * top),
          width: Math.abs(a * (right - left)) + Math.abs(c * (top - bottom)), height: Math.abs(b * (right - left)) + Math.abs(d * (top - bottom)),
        };
        const isMostlyIn = (area: Rect) => {
          const left = overlap(area, rect);
          return left.width >= rect.width * LEAST && left.height >= rect.height * LEAST;
        };
        const isOnPage = isIn(start) || isMostlyIn({ x: 0, y: 0, width: view.width, height: view.height });
        const isCutAway = cut !== undefined && !isMostlyIn(cut);
        for (const text of letters) places.push({ text, start, rect, isCutAway, isOnPage, line, width: vertical ? down : width, drawn, note });
      }
      const drawing = charProcOperatorList?.get(glyph.operatorListId!);
      if (drawing && drawsText(drawing)) {
        drawings.push([drawing, Util.transform([a, b, c, d, start.x, start.y], fontMatrix ?? [0.001, 0, 0, 0.001, 0, 0]), drawn ?? null]);
      }
      far += (vertical ? down : width) * size + spacing + (glyph.isSpace ? wordSpacing : 0);
    }
    moveOn(far);
    return drawings;
  };

  let inside = 0;
  /** Goes through what is drawn inside of something else. */
  const goInto = async (steps: Steps, space: Matrix, outer: Drawn | null) => {
    if (inside > MOST_INSIDE) return;
    inside += steps.fnArray.length;
    if (inside > MOST_INSIDE) {
      const rect = { x: 0, y: 0, width: view.width, height: view.height };
      places.push({ text: UNREAD, start: { x: 0, y: 0 }, rect, isCutAway: false, isOnPage: true, line: { matrix: view.transform, height: 1, vertical: false }, width: 1, note });
      return;
    }
    const before = now;
    now = { ...atFirst, space, base: space, cut: before.cut };
    await walk(steps, outer);
    now = before;
  };
  /** Every cell of a pattern that is in this part of the page. */
  const fill = async ([, , cell, matrix, [left, bottom, right, top], across, down]: Pattern, area: Rect) => {
    const before = now;
    cutTo(area);
    cutTo({ x: 0, y: 0, width: view.width, height: view.height });
    const { x, y, width, height } = now.cut!;
    const space: Matrix = Util.transform(now.base, matrix);
    const seen: Box = [Infinity, Infinity, -Infinity, -Infinity];
    if (width > 0 && height > 0) Util.axialAlignedBoundingBox([x, y, x + width, y + height], Util.inverseTransform(space), seen);
    const [wide, high] = [Math.abs(across) || right - left, Math.abs(down) || top - bottom];
    for (let row = Math.ceil((seen[1] - top) / high); row * high < seen[3] - bottom && inside <= MOST_INSIDE; row++) {
      for (let column = Math.ceil((seen[0] - right) / wide); column * wide < seen[2] - left && inside <= MOST_INSIDE; column++) {
        await goInto(cell, Util.transform(space, [1, 0, 0, 1, column * wide, row * high]), null);
      }
    }
    now = before;
  };

  /** `outer` is the letter that has all of this in it, or nothing if it is in a pattern. */
  const walk = async ({ fnArray, argsArray }: Steps, outer?: Drawn | null): Promise<void> => {
    const saved: State[] = [];
    let cutsToPath = false;
    for (const [index, operation] of fnArray.entries()) {
      const args = argsArray[index];
      switch (operation) {
        case OPS.save:
          saved.push(now);
          break;
        case OPS.paintFormXObjectBegin:
          saved.push(now);
          if (args[0]) now = { ...now, space: Util.transform(now.space, args[0]) };
          now = { ...now, base: now.space };
          if (args[1]) cutTo(onPage(args[1], now.space));
          break;
        case OPS.restore:
        case OPS.paintFormXObjectEnd:
          now = saved.pop() ?? now;
          break;
        case OPS.transform:
          now = { ...now, space: Util.transform(now.space, args) };
          break;
        case OPS.clip:
        case OPS.eoClip:
          cutsToPath = true;
          break;
        case OPS.constructPath:
          // After the path comes the box around it, if there is any path.
          if (now.pattern && args[2] && FILLS.has(args[0])) await fill(now.pattern, onPage(args[2], now.space));
          if (cutsToPath && args[2]) cutTo(onPage(args[2], now.space));
          cutsToPath = false;
          break;
        case OPS.setFillColorN:
          now = { ...now, pattern: isPattern(args) && drawsText(args[2]) ? args : undefined };
          break;
        case OPS.paintImageMaskXObject:
          if (now.pattern) await fill(now.pattern, onPage(PICTURE, now.space));
          break;
        case OPS.setFillRGBColor:
        case OPS.setFillTransparent:
          if (now.pattern) now = { ...now, pattern: undefined };
          break;
        case OPS.setGState:
          for (const [key, value] of args[0]) if (key === 'Font') await setFont(value[0], value[1]);
          break;
        case OPS.setFont:
          await setFont(args[0], args[1]);
          break;
        case OPS.setHScale:
          now = { ...now, stretch: args[0] / 100 };
          break;
        case OPS.setCharSpacing:
          now = { ...now, spacing: args[0] };
          break;
        case OPS.setWordSpacing:
          now = { ...now, wordSpacing: args[0] };
          break;
        case OPS.setLeading:
          now = { ...now, leading: args[0] };
          break;
        case OPS.setTextRise:
          now = { ...now, rise: args[0] };
          break;
        case OPS.beginText:
          startLine(SAME);
          break;
        case OPS.setTextMatrix:
          startLine(args[0]);
          break;
        case OPS.setLeadingMoveText:
          now = { ...now, leading: -args[1] };
          startLine(Util.transform(now.line, [1, 0, 0, 1, args[0], args[1]]));
          break;
        case OPS.moveText:
          startLine(Util.transform(now.line, [1, 0, 0, 1, args[0], args[1]]));
          break;
        case OPS.nextLine:
          startLine(Util.transform(now.line, [1, 0, 0, 1, 0, -now.leading]));
          break;
        case OPS.showText: {
          const first = places.length;
          if (outer !== undefined) inside += args[0].length;
          for (const [drawing, space, drawn] of show(args[0], outer)) await goInto(drawing, space, drawn);
          if (outer === undefined) texts++;
          // The letters themselves can be filled like that, too.
          if (now.pattern && places.length > first) await fill(now.pattern, places.slice(first).map(({ rect }) => rect).reduce(around));
          break;
        }
        case OPS.beginAnnotation:
          // Whatever the page has left behind, this begins anew: cut to its own edges, and then moved to where it belongs.
          saved.length = 0;
          now = atFirst;
          if (args[1]) cutTo(onPage(args[1], now.space));
          now = { ...now, space: Util.transform(Util.transform(now.space, args[2]), args[3]) };
          now = { ...now, base: now.space };
          note = args[0];
          break;
        case OPS.endAnnotation:
          note = undefined;
          break;
      }
    }
  };
  await walk(steps);

  if (!places.some(({ isCutAway }) => isCutAway)) return places;
  // Letters in two colours are drawn twice over, each time with another part of them cut away.
  const placeOf = ({ text, start: { x, y } }: Place) => `${text} ${Math.round(x)} ${Math.round(y)}`;
  const seen = new Set(places.filter(({ isCutAway }) => !isCutAway).map(placeOf));
  return places.map((place) => (place.isCutAway && seen.has(placeOf(place)) ? { ...place, isCutAway: false } : place));
}
