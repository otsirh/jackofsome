import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream, type PDFObject, type PDFPageLeaf } from '@cantoo/pdf-lib';
import { Commands, joined, nameOf, unpacked } from '../content.ts';
import { around, inverse, isEmpty, moved, overlap, SAME, times, type Box, type Matrix, type Point } from './geometry.ts';

const name = PDFName.of;
const [RESOURCES, MATRIX, BBOX] = [name('Resources'), name('Matrix'), name('BBox')];

/** Something that hides a part of what is drawn. Which part nobody can say, but whether it is the same on another page. */
export interface Limit {
  /** How it is written, or what it is. */
  what: unknown;
  /** From its measures to those of the page, if it has a place there. */
  matrix?: Matrix;
}

/** What can be seen at some point in the drawing of a page. */
interface View {
  /** In the measures of the page: the page itself, and whatever it was cut to since. */
  box: Box;
  limits: Limit[];
}

/** Where a page draws something, and what can be seen of it there. */
export interface Drawn extends View {
  object: PDFRawStream;
  kind: 'content' | 'drawing' | 'pattern' | 'picture';
  /** From its own measures to those of the page. */
  matrix: Matrix;
  /** How far it goes, in its own measures. The content of a page has no end, and a pattern goes on and on. */
  edges?: Box;
  /** What it is a part of. */
  within?: Drawn;
  /** Where the names that are written in it come from: its own list if it has one, and those around it. */
  lists: PDFDict[];
}

/** What a command changes for all that come after it, until a Q takes it back. */
interface State extends View {
  matrix: Matrix;
  mask?: Limit;
  isClear: boolean;
  /** The letters that follow are not only drawn: what comes after them is cut to their shapes. */
  cutsToText: boolean;
  /** The patterns that are drawn with instead of a colour. */
  fill?: PDFObject;
  stroke?: PDFObject;
}

const FILLS = new Set(['f', 'F', 'f*', 'B', 'B*', 'b', 'b*']);
const STROKES = new Set(['S', 's', 'B', 'B*', 'b', 'b*']);
const WRITES = new Set(['Tj', 'TJ', '\'', '"']);
/** How many numbers these need. With fewer, readers pass over the command. */
const NEEDS: Readonly<Record<string, number>> = { cm: 6, re: 4, m: 2, l: 2, c: 6, v: 4, y: 4 };
/** Commands of these kinds take a colour that is no pattern. */
const [FILL_COLORS, STROKE_COLORS] = [new Set(['cs', 'sc', 'scn', 'g', 'rg', 'k']), new Set(['CS', 'SC', 'SCN', 'G', 'RG', 'K'])];
const latin1 = new TextDecoder('latin1');

/** Whether there is anything to see in a content, besides the drawings and pictures that are drawn in it. There may be, if it cannot be read. */
export function paints(content: PDFRawStream): boolean {
  try {
    const commands = new Commands(unpacked(content));
    for (let command = commands.next(); command; command = commands.next()) {
      if (FILLS.has(command) || STROKES.has(command) || WRITES.has(command) || command === 'sh' || command === 'ID') return true;
    }
    return false;
  } catch {
    return true;
  }
}

/**
 * What a page draws, and what of it can be seen: its content, every picture and drawing in that, and the looks of its notes.
 * What is in those drawings is found by `inside`. Throws if the content cannot be read.
 */
export function* drawnOn(page: PDFPageLeaf): Generator<Drawn> {
  const resources = resourcesOf(page);
  const start = { box: shownBox(page), limits: [], matrix: SAME, lists: resources ? [resources] : [] };
  const parts = contentsOf(page);
  yield* follow(parts.map((part) => unpacked(part)), start, parts as PDFRawStream[]);

  for (const note of notesOf(page)) {
    const look = isHidden(note) ? undefined : lookOf(note);
    const rect = boxIn(note.lookup(name('Rect')));
    if (!look || !rect) continue;
    const drawing = drawingOf(look, SAME, start);
    // However large the look is, it is made to fill the place of the note (ISO 32000-2, 12.5.5).
    const own = moved(drawing.edges ?? [0, 0, 1, 1], drawing.matrix);
    const [width, height] = [own[2] - own[0], own[3] - own[1]];
    const [x, y] = isEmpty(own) ? [1, 1] : [(rect[2] - rect[0]) / width, (rect[3] - rect[1]) / height];
    const place: Matrix = [x, 0, 0, y, rect[0] - own[0] * x, rect[1] - own[1] * y];
    yield { ...drawing, matrix: times(drawing.matrix, place) };
  }
}

// Whatever is not what it should be is passed over, as readers do. The library would throw.
export function resourcesOf(page: PDFPageLeaf): PDFDict | undefined {
  const resources = page.context.lookup(page.getInheritableAttribute(RESOURCES));
  return resources instanceof PDFDict ? resources : undefined;
}

export function contentsOf(page: PDFPageLeaf): PDFObject[] {
  const contents = page.lookup(name('Contents'));
  return (contents instanceof PDFArray ? contents.asArray().map((_, index) => contents.lookup(index)) : [contents]).filter((part) => part !== undefined);
}

export function notesOf(page: PDFPageLeaf): PDFDict[] {
  const notes = page.lookup(name('Annots'));
  return notes instanceof PDFArray ? notes.asArray().map((_, index) => notes.lookup(index)).filter((note) => note instanceof PDFDict) : [];
}

/** What is drawn in a drawing or a pattern. Throws if that cannot be read. */
export function* inside(drawn: Drawn): Generator<Drawn> {
  const { object, kind, matrix, edges, lists } = drawn;
  if (kind === 'content' || kind === 'picture') return;
  const own = object.dict.lookup(RESOURCES);
  const start = kind === 'pattern' ? tileOf(drawn) : { matrix, ...(edges ? cutTo(drawn, matrix, edges) : drawn) };
  yield* follow([unpacked(object)], { ...start, lists: own instanceof PDFDict ? [own, ...lists] : lists }, [], drawn);
}

/** Reads the commands of a content. Of each of its `parts` it says as well where it is drawn. */
function* follow(contents: Uint8Array[], start: View & Pick<Drawn, 'matrix' | 'lists'>, parts: PDFRawStream[], within?: Drawn): Generator<Drawn> {
  const { lists } = start;
  const find = (kind: string, key: string): PDFObject | undefined => {
    for (const list of lists) {
      const entries = list.lookup(name(kind));
      const found = entries instanceof PDFDict && entries.lookup(nameOf(key));
      if (found) return found;
    }
    return undefined;
  };

  let now: State = { box: start.box, limits: start.limits, matrix: start.matrix, isClear: false, cutsToText: false };
  const saved: State[] = [];
  /** The layers that are open: each of them is there or not, as whoever reads the file likes. */
  const layers: Limit[][] = [];
  let path = new Path();
  let cuts = false;
  let wroteCut = false;
  const here = (view: View = now) => ({
    box: view.box, limits: [...view.limits, ...(now.mask ? [now.mask] : []), ...(now.isClear ? [UNKNOWN()] : []), ...layers.flat()], matrix: now.matrix, lists, within,
  });
  /** A pattern lies on the page, or in the drawing it is used in, and not where the thing is that is filled with it. */
  const tiles = function* (object: PDFObject | undefined, view: View): Generator<Drawn> {
    if (object instanceof PDFRawStream) yield { ...here(view), object, kind: 'pattern', matrix: times(matrixIn(object), start.matrix) };
  };

  const content = joined(contents);
  const commands = new Commands(content);
  const written = () => latin1.decode(content.subarray(commands.from, commands.to)).trim();
  let begin = 0;
  for (let command = commands.next(); command; command = commands.next()) {
    while (parts.length > 0 && begin < commands.to) {
      begin += contents[contents.length - parts.length]!.length + 1;
      yield { ...here(), object: parts[0]!, kind: 'content' };
      parts = parts.slice(1);
    }
    const { numbers } = commands;
    if (numbers.length < (NEEDS[command] ?? 0)) continue;
    if (command === 'q') {
      saved.push(now);
    } else if (command === 'Q') {
      now = saved.pop() ?? now;
    } else if (command === 'cm') {
      now = { ...now, matrix: times(numbers.slice(-6) as Matrix, now.matrix) };
    } else if (command === 'm' || command === 'l') {
      path.add(commands.from, numbers.slice(-2));
    } else if (command === 're') {
      const [x, y, width, height] = numbers.slice(-4) as Box;
      path.add(commands.from, [x, y, x + width, y, x + width, y + height, x, y + height]);
    } else if (command === 'c' || command === 'v' || command === 'y') {
      path.add(commands.from, numbers.slice(-NEEDS[command]!));
      path.isCurved = true;
    } else if (command === 'W' || command === 'W*') {
      cuts = true;
    } else if (command === 'n' || FILLS.has(command) || STROKES.has(command)) {
      if (FILLS.has(command) || cuts) {
        const shape = latin1.decode(content.subarray(path.from, commands.to)).trim();
        const inPath = path.box ? cutTo(now, now.matrix, path.box, path.isBox ? undefined : shape) : { ...now, limits: [...now.limits, UNKNOWN()] };
        if (FILLS.has(command)) yield* tiles(now.fill, inPath);
        if (cuts) now = { ...now, ...inPath };
      }
      if (STROKES.has(command)) yield* tiles(now.stroke, { ...now, limits: [...now.limits, UNKNOWN()] });
      path = new Path();
      cuts = false;
    } else if (WRITES.has(command)) {
      for (const pattern of [now.fill, now.stroke]) yield* tiles(pattern, { ...now, limits: [...now.limits, UNKNOWN()] });
      wroteCut ||= now.cutsToText;
    } else if (command === 'ET') {
      if (wroteCut) now = { ...now, limits: [...now.limits, UNKNOWN()] };
      wroteCut = false;
    } else if (command === 'Tr') {
      now = { ...now, cutsToText: (numbers.at(-1) ?? 0) >= 4 };
    } else if (FILL_COLORS.has(command) || STROKE_COLORS.has(command)) {
      const pattern = command.toLowerCase() === 'scn' && written().includes('/') ? find('Pattern', commands.name) : undefined;
      now = { ...now, [FILL_COLORS.has(command) ? 'fill' : 'stroke']: pattern };
    } else if (command === 'gs') {
      const settings = find('ExtGState', commands.name);
      if (!(settings instanceof PDFDict)) continue;
      const [mask, opacity] = [settings.lookup(name('SMask')), settings.lookup(name('ca'))];
      if (opacity instanceof PDFNumber) now = { ...now, isClear: opacity.asNumber() <= 0 };
      if (mask) now = { ...now, mask: undefined };
      if (mask instanceof PDFDict) {
        const group = mask.lookup(name('G'));
        if (group instanceof PDFRawStream) yield drawingOf(group, now.matrix, here());
        now = { ...now, mask: { what: String(mask), matrix: now.matrix } };
      }
    } else if (command === 'BMC' || command === 'BDC') {
      layers.push(command === 'BDC' && /^\/OC\b/.test(written()) ? [{ what: find('Properties', commands.name) ?? {} }] : []);
    } else if (command === 'EMC') {
      layers.pop();
    } else if (command === 'Do') {
      const object = find('XObject', commands.name);
      if (!(object instanceof PDFRawStream)) continue;
      const layer = object.dict.lookup(name('OC'));
      const view = { ...here(), ...(layer ? { limits: [...here().limits, { what: layer }] } : {}) };
      if (!isPicture(object)) {
        yield drawingOf(object, now.matrix, view);
        continue;
      }
      // What is see-through in a picture is a picture of its own.
      for (const one of [object, object.dict.lookup(name('SMask')), object.dict.lookup(name('Mask'))]) {
        if (one instanceof PDFRawStream) yield { ...view, object: one, kind: 'picture', edges: [0, 0, 1, 1] };
      }
    }
  }
}

/** Never the same as another one. */
const UNKNOWN = (): Limit => ({ what: {} });

export const isPicture = ({ dict }: PDFRawStream): boolean => dict.lookup(name('Subtype')) === name('Image');

const drawingOf = (object: PDFRawStream, matrix: Matrix, view: View & Pick<Drawn, 'lists' | 'within'>): Drawn => ({
  ...view, object, kind: 'drawing', matrix: times(matrixIn(object), matrix), edges: boxIn(object.dict.lookup(BBOX)),
});

/** What is left to see of it in a shape. Of one that is not an upright rectangle, all that is known is how far it goes and how it is written. */
function cutTo({ box, limits }: View, matrix: Matrix, shape: Box, written = isUpright(matrix) ? undefined : `box ${shape}`): View {
  return { box: overlap(box, moved(shape, matrix)), limits: written === undefined ? limits : [...limits, { what: written, matrix }] };
}

/** Whether what is upright stays that way. A quarter turn is written with numbers that are almost zero. */
const isUpright = ([a, b, c, d]: Matrix) => Math.abs(b) + Math.abs(c) < 1e-6 * (Math.abs(a) + Math.abs(d)) || Math.abs(a) + Math.abs(d) < 1e-6 * (Math.abs(b) + Math.abs(c));

/** What is being drawn or cut out, as far as it was written: how far it goes, and whether it is an upright rectangle. */
class Path {
  box?: Box;
  isCurved = false;
  /** Where it begins among the commands. */
  from = 0;
  private count = 0;
  private readonly first: Point[] = [];

  add(from: number, values: number[]): void {
    if (!this.box) this.from = from;
    for (let index = 0; index + 1 < values.length; index += 2) {
      const [x, y] = [values[index]!, values[index + 1]!];
      const [left, bottom, right, top] = this.box ?? [x, y, x, y];
      this.box = [Math.min(left, x), Math.min(bottom, y), Math.max(right, x), Math.max(top, y)];
      if (++this.count <= 5) this.first.push([x, y]);
    }
  }

  get isBox(): boolean {
    const [a, b, c, d, e = a] = this.first;
    if (this.isCurved || this.count < 4 || this.count > 5 || !a || !b || !c || !d || !e || e[0] !== a[0] || e[1] !== a[1]) return false;
    return (a[1] === b[1] && b[0] === c[0] && c[1] === d[1] && d[0] === a[0]) || (a[0] === b[0] && b[1] === c[1] && c[0] === d[0] && d[1] === a[1]);
  }
}

/**
 * A pattern is one tile, again and again. If there is room for a whole one, all that is in it can be seen. If only one of
 * them can be seen at all, that is the one. Of several that are all cut off, nobody can say what they show together.
 */
function tileOf({ object: { dict }, matrix, box, limits }: Drawn): View & { matrix: Matrix } {
  const tile = boxIn(dict.lookup(BBOX));
  const back = inverse(matrix);
  const [across, up] = ['XStep', 'YStep'].map((key) => dict.lookup(name(key))).map((step) => (step instanceof PDFNumber ? Math.abs(step.asNumber()) : 0)) as [number, number];
  if (!tile || !back || !across || !up || isEmpty(box)) return { matrix, box, limits: [...limits, UNKNOWN()] };
  const seen = moved(box, back);
  const [column, row] = [tilesAlong(seen[0], seen[2], tile[0], tile[2], across), tilesAlong(seen[1], seen[3], tile[1], tile[3], up)];
  const place = (x: number, y: number) => times([1, 0, 0, 1, x * across, y * up], matrix);
  if (column.first === column.last && row.first === row.last) {
    const only = place(column.first, row.first);
    return { matrix: only, ...cutTo({ box, limits }, only, tile) };
  }
  const whole = column.whole !== undefined && row.whole !== undefined && isUpright(matrix) ? place(column.whole, row.whole) : undefined;
  return whole ? { matrix: whole, box: moved(tile, whole), limits } : { matrix, box: moved(tile, matrix), limits: [...limits, UNKNOWN()] };
}

/** The numbers of the tiles from one place to another: the first and the last that can be seen, and one that is whole, if any is. */
function tilesAlong(from: number, to: number, start: number, end: number, step: number): { first: number; last: number; whole?: number } {
  // As good as whole is enough: these numbers were rounded more than once.
  const slack = (end - start) / 1000;
  const whole = Math.ceil((from - start - slack) / step);
  return {
    first: Math.floor((from - end + slack) / step) + 1,
    last: Math.ceil((to - start - slack) / step) - 1,
    whole: whole * step + end <= to + slack ? whole : undefined,
  };
}

/** What of its sheet a page shows, by the same rules as pdf.js. */
export function shownBox(page: PDFPageLeaf): Box {
  const said = (key: string) => {
    const box = boxIn(page.context.lookup(page.getInheritableAttribute(name(key))));
    return box && !isEmpty(box) ? box : undefined;
  };
  const sheet = said('MediaBox') ?? [0, 0, 612, 792];
  const shown = overlap(said('CropBox') ?? sheet, sheet);
  return isEmpty(shown) ? sheet : shown;
}

/** It is not drawn on the screen: of an unknown kind, hidden, or only for print. */
export function isHidden(note: PDFDict): boolean {
  const flags = note.lookup(name('F'));
  return flags instanceof PDFNumber && (flags.asNumber() & (1 | 2 | 32)) !== 0;
}

/** How a note looks as it lies there. A box to tick has a look for each of its states. */
export function lookOf(note: PDFDict): PDFRawStream | undefined {
  const looks = note.lookup(name('AP'));
  const normal = looks instanceof PDFDict ? looks.lookup(name('N')) : undefined;
  const state = note.lookup(name('AS'));
  const look = normal instanceof PDFDict && state instanceof PDFName ? normal.lookup(state) : normal;
  return look instanceof PDFRawStream ? look : undefined;
}

function matrixIn({ dict }: PDFRawStream): Matrix {
  const numbers = numbersIn(dict.lookup(MATRIX), 6);
  return (numbers as Matrix | undefined) ?? SAME;
}

function boxIn(object: PDFObject | undefined): Box | undefined {
  const numbers = numbersIn(object, 4) as Box | undefined;
  return numbers && around([[numbers[0], numbers[1]], [numbers[2], numbers[3]]]);
}

function numbersIn(object: PDFObject | undefined, count: number): number[] | undefined {
  if (!(object instanceof PDFArray) || object.size() < count) return undefined;
  const numbers = Array.from({ length: count }, (_, index) => object.lookup(index)).map((value) => (value instanceof PDFNumber ? value.asNumber() : NaN));
  return numbers.every(Number.isFinite) ? numbers : undefined;
}
