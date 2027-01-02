import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream, PDFStream, type PDFObject, type PDFPageLeaf } from '@cantoo/pdf-lib';
import { Commands, joined, nameOf, unpacked } from '../content.ts';
import { around, at, corners, inverse, isEmpty, moved, overlap, partIn, SAME, times, type Box, type Matrix, type Point, type Shape } from './geometry.ts';
import { filledBy, linesAlong, PATH } from './paths.ts';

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

/** What there is to say of anything that comes onto a page. */
interface Placed extends View {
  /** Where its command ends in the content that it is in. What comes after it there lies on top of it. */
  at: number;
  /** From its own measures to those of the page. */
  matrix: Matrix;
  /** What it is a part of. */
  within?: Drawn;
  /** How it comes onto what is there, if it does not simply hide that: how much of it, how it is blended, and with which pattern it is painted. */
  how: readonly unknown[];
}

/** Where a page draws something, and what can be seen of it there. */
export interface Drawn extends Placed {
  object: PDFRawStream;
  kind: 'content' | 'drawing' | 'pattern' | 'picture';
  /** How far it goes, in its own measures. The content of a page has no end, and a pattern goes on and on. */
  edges?: Box;
  /** Where the names that are written in it come from: its own list if it has one, and those around it. */
  lists: PDFDict[];
  /** If it is a mask, it is not painted itself. What has this limit shows where it is light. */
  mask?: Limit;
}

/** Something else than a drawing: a shape, a line, a picture, colours that run into one another, or letters. Those leave in sight what is around them. */
export interface Painted extends Placed {
  kind: 'paint' | 'letters';
  /** What it is, or how it is written. */
  what: () => unknown;
  /** Where on the page there may be something of it. */
  shapes: () => Shape[];
  /** The color as it is written, and what kind of color its numbers are for if they do not say it themselves. */
  color?: readonly [as?: PDFObject | string, kind?: PDFObject];
  /** It takes up all of these shapes, and nothing shines through it. That is said only where it is sure: of upright rectangles and pictures. */
  isSolid?: boolean;
}

/** Anything that comes onto a page. */
export type Step = Drawn | Painted;

/** What a command changes for all that come after it, until a Q takes it back. */
interface State extends View {
  matrix: Matrix;
  mask?: Limit;
  /** How much a shape hides of what is under it, and how much a line does, from 0 to 1. */
  opacity: Record<Tool, number>;
  /** How its colours are blended with those under it. */
  blend: string;
  /** How wide a line is, what its ends look like, and in which parts it is drawn if it is a broken one, as it is written. */
  width: number;
  ends: number;
  dashes?: string;
  /** The letters that follow are not only drawn: what comes after them is cut to their shapes. */
  cutsToText: boolean;
  /** How large they are, how far they stand above their line, and how far it is to the next one. */
  size: number;
  rise: number;
  leading: number;
  /** What is painted with: a pattern, or a colour as it is written. */
  fill?: PDFObject | string;
  stroke?: PDFObject | string;
  /** What kind of colours the numbers of an `sc` are for. */
  kinds: Partial<Record<Tool, PDFObject>>;
}
type Tool = 'fill' | 'stroke';

/** What is painted simply lies over what was there. */
const PLAIN = '/Normal';

const FILLS = new Set(['f', 'F', 'f*', 'B', 'B*', 'b', 'b*']);
const STROKES = new Set(['S', 's', 'B', 'B*', 'b', 'b*']);
const WRITES = new Set(['Tj', 'TJ', '\'', '"']);
/** How many numbers these need. With fewer, readers pass over the command. */
const NEEDS: Readonly<Record<string, number>> = { cm: 6, w: 1, J: 1, Tf: 1, Ts: 1, TL: 1, Td: 2, TD: 2, Tm: 6, ...PATH };
/** Commands of these kinds take a colour that is no pattern. */
const [FILL_COLORS, STROKE_COLORS] = [new Set(['cs', 'sc', 'scn', 'g', 'rg', 'k']), new Set(['CS', 'SC', 'SCN', 'G', 'RG', 'K'])];
/** Of these, the numbers are for the kind of colour that was named before. */
const COMPONENTS = new Set(['sc', 'scn', 'SC', 'SCN']);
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
export const drawnOn = (page: PDFPageLeaf): Generator<Drawn> => drawnAmong(stepsOn(page));

/** What is drawn in a drawing or a pattern. Throws if that cannot be read. */
export const inside = (drawn: Drawn): Generator<Drawn> => drawnAmong(stepsIn(drawn));

function* drawnAmong(steps: Iterable<Step>): Generator<Drawn> {
  for (const step of steps) if (isDrawn(step)) yield step;
}

export const isDrawn = (step: Step): step is Drawn => 'object' in step;

/** All that comes onto a page, one after another. */
export function* stepsOn(page: PDFPageLeaf): Generator<Step> {
  const parts = contentsOf(page);
  const contents = parts.map((part) => unpacked(part));
  yield* follow(contents, startOn(page), parts as PDFRawStream[]);
  for (const { step } of looksOn(page, { from: contents.reduce((sum, { length }) => sum + length + 1, 0) })) yield step;
}

function startOn(page: PDFPageLeaf) {
  const resources = resourcesOf(page);
  return { box: shownBox(page), limits: [], matrix: SAME, how: [], lists: resources ? [resources] : [] };
}

/** How a field of a form or a note looks on its page. */
export interface Look {
  note: PDFDict;
  /** Where it is, as far as the page shows it. */
  box: Box;
  /** How large the drawing is, in its own measures. */
  edges: Box;
  /** What makes the drawing fill the place of the note, however large it is (ISO 32000-2, 12.5.5). */
  fit: Matrix;
  /** Undefined if there is none in the file, and readers draw the note as they like. */
  drawing?: PDFRawStream;
  step: Step;
}

/**
 * All that lies over what a page draws by itself: its fields and its notes, one after another. `from` is where that ends.
 * `everywhere`: with those that are not on the screen but on paper, and the fields of which only some readers show their frame.
 */
export function* looksOn(page: PDFPageLeaf, { from = 0, everywhere = false } = {}): Generator<Look> {
  const start = startOn(page);
  const notes = notesOf(page);
  const isField = (note: PDFDict) => note.lookup(name('Subtype')) === name('Widget');
  // pdf.js and Chrome draw all fields last, wherever they stand in the list. Preview goes by the list.
  for (const [index, note] of [...notes.filter((note) => !isField(note)), ...notes.filter(isField)].entries()) {
    const rect = boxIn(note.lookup(name('Rect')));
    if (!rect || (isHidden(note) && !(everywhere && isPrinted(note)))) continue;
    const box = overlap(start.box, rect);
    const view = { ...start, box, at: from + index + 1 };
    const drawing = lookOf(note);
    if (drawing) {
      yield lookWith(note, rect, drawing, view);
    } else if (isDrawnByReader(note, everywhere ? ['BG', 'BC'] : ['BG'])) {
      const step: Step = { ...view, kind: 'paint', what: () => note, shapes: () => [corners(box)] };
      yield { note, box, edges: [0, 0, rect[2] - rect[0], rect[3] - rect[1]], fit: [1, 0, 0, 1, rect[0], rect[1]], step };
    }
  }
}

function lookWith(note: PDFDict, rect: Box, drawing: PDFRawStream, view: Parameters<typeof drawingOf>[2]): Look & { drawing: PDFRawStream; step: Drawn } {
  const [width, height] = [rect[2] - rect[0], rect[3] - rect[1]];
  let edges: Box = [0, 0, width, height];
  let fit: Matrix = [1, 0, 0, 1, rect[0], rect[1]];
  const drawn = drawingOf(drawing, SAME, view);
  const said = drawn.edges ?? edges;
  const own = moved(said, drawn.matrix);
  // One that says of itself that it has no size is drawn by pdf.js all the same, neither larger nor smaller than it is.
  if (!isEmpty(own)) {
    const [x, y] = [width / (own[2] - own[0]), height / (own[3] - own[1])];
    edges = said;
    fit = [x, 0, 0, y, rect[0] - own[0] * x, rect[1] - own[1] * y];
  }
  return { note, box: view.box, edges, fit, drawing, step: { ...drawn, edges, matrix: times(drawn.matrix, fit) } };
}

/** What a page would show if this note on it was to be seen, and looked like this drawing. Nothing if the note has no place. */
export function shownWith(page: PDFPageLeaf, note: PDFDict, drawing: PDFRawStream): Drawn | undefined {
  const [start, rect] = [startOn(page), boxIn(note.lookup(name('Rect')))];
  return rect && lookWith(note, rect, drawing, { ...start, box: overlap(start.box, rect), at: 0 }).step;
}

/** How the same field or note would look with another drawing: a box to tick has one for each of its states. */
export const withDrawing = ({ note, step }: Look, drawing: PDFRawStream) => lookWith(note, boxIn(note.lookup(name('Rect')))!, drawing, { lists: [], ...step });

// Whatever is not what it should be is passed over, as readers do. The library would throw.
export function resourcesOf(page: PDFPageLeaf): PDFDict | undefined {
  const resources = page.context.lookup(page.getInheritableAttribute(RESOURCES));
  return resources instanceof PDFDict ? resources : undefined;
}

/**
 * Whether it has what a page has, or a list of pages. That it says to be one, or is where one should be, is not enough: in
 * a damaged file that may be a field, or a font that another page needs.
 */
export function isPage(dict: PDFDict): boolean {
  const has = (key: string) => dict.has(name(key));
  // Of a note this is a text.
  const contents = dict.lookup(name('Contents'));
  if (contents instanceof PDFStream || contents instanceof PDFArray || ['MediaBox', 'Annots'].some(has)) return true;
  // Some programs give a field this number too. What has a kind, a name or a value is no list of pages.
  if (has('Count') && !['Subtype', 'FT', 'T', 'V'].some(has)) return true;
  // What its letters are drawn with is the one other thing that a dictionary may have this for.
  return has('Resources') && !has('CharProcs');
}

export function contentsOf(page: PDFDict): PDFObject[] {
  const contents = page.lookup(name('Contents'));
  return (contents instanceof PDFArray ? contents.asArray().map((_, index) => contents.lookup(index)) : [contents]).filter((part) => part !== undefined);
}

export function notesOf(page: PDFPageLeaf): PDFDict[] {
  const notes = page.lookup(name('Annots'));
  return notes instanceof PDFArray ? notes.asArray().map((_, index) => notes.lookup(index)).filter((note) => note instanceof PDFDict) : [];
}

/** The same for a drawing or a pattern. */
export function* stepsIn(drawn: Drawn): Generator<Step> {
  const { object, kind, matrix, edges, how, lists } = drawn;
  if (kind === 'content' || kind === 'picture') return;
  const own = object.dict.lookup(RESOURCES);
  const start = kind === 'pattern' ? tileOf(drawn) : { matrix, ...(edges ? cutTo(drawn, matrix, edges) : drawn) };
  yield* follow([unpacked(object)], { ...start, how, lists: own instanceof PDFDict ? [own, ...lists] : lists }, [], drawn);
}

/** Reads the commands of a content. Of each of its `parts` it says as well where it is drawn. */
function* follow(contents: Uint8Array[], start: View & Pick<Drawn, 'matrix' | 'how' | 'lists'>, parts: PDFRawStream[], within?: Drawn): Generator<Step> {
  const { lists } = start;
  const find = (kind: string, key: string): PDFObject | undefined => {
    for (const list of lists) {
      const entries = list.lookup(name(kind));
      const found = entries instanceof PDFDict && entries.lookup(nameOf(key));
      if (found) return found;
    }
    return undefined;
  };

  let now: State = { box: start.box, limits: start.limits, matrix: start.matrix, opacity: { fill: 1, stroke: 1 }, blend: PLAIN, width: 1, ends: 0, cutsToText: false, size: 0, rise: 0, leading: 0, kinds: {} };
  const saved: State[] = [];
  /** The layers that are open: each of them is there or not, as whoever reads the file likes. */
  const layers: Limit[][] = [];
  const content = joined(contents);
  const commands = new Commands(content);
  let path = new Path(content);
  let cuts = false;
  let wroteCut = false;
  /** Where the line begins that is being written, in the measures of the moment. */
  let line = SAME;
  const go = (x: number, y: number) => {
    line = times([1, 0, 0, 1, x, y], line);
  };
  const how = (tool: Tool) => {
    const [opacity, ink] = [now.opacity[tool], asSaid(now[tool])];
    if (opacity === 1 && now.blend === PLAIN) return typeof now[tool] === 'object' ? [...start.how, ink] : start.how;
    return [...start.how, opacity, now.blend, ink];
  };
  const here = (view: View = now) => ({
    box: view.box, limits: [...view.limits, ...(now.mask ? [now.mask] : []), ...(now.opacity.fill < PALE ? [CLEAR] : []), ...layers.flat()],
    matrix: now.matrix, lists, within, at: commands.to, how: how('fill'),
  });
  /** A pattern lies on the page, or in the drawing it is used in, and not where the thing is that is filled with it. */
  const tiles = function* (object: PDFObject | string | undefined, view: View): Generator<Drawn> {
    if (object instanceof PDFRawStream) yield { ...here(view), object, kind: 'pattern', matrix: times(matrixIn(object), start.matrix) };
  };
  /** Whatever this command paints, by the shapes of it. `isFull`: it takes up all of them. */
  const paint = function* (tool: Tool, box: Box, what: () => unknown, shapes: () => Shape[], { matrix = now.matrix, isFull = false } = {}): Generator<Painted> {
    if (now.opacity[tool] < PALE || isEmpty(box)) return;
    const [step, means] = [here(), how(tool)];
    yield {
      ...step, kind: 'paint', box, how: means, what: once(what), color: [now[tool], now.kinds[tool]], isSolid: isFull && means.length === 0 && step.limits.length === 0,
      shapes: once(() => shapes().map((shape) => partIn(shape.map((corner) => at(corner, matrix)), box))),
    };
  };
  /** The same for a rectangle that is as large as the box. */
  const paintAll = (box: Box, what: () => unknown, isFull: boolean) => paint('fill', box, what, () => [corners(box)], { matrix: SAME, isFull });

  const written = () => latin1.decode(commands.said).trim();
  /** The same for later, when the next commands have been read. */
  const kept = () => {
    const own = commands.said;
    return () => latin1.decode(own).trim();
  };
  let begin = 0;
  for (let command = commands.next(); command; command = commands.next()) {
    while (parts.length > 0 && begin < commands.to) {
      begin += contents[contents.length - parts.length]!.length + 1;
      yield { ...here(), object: parts[0]!, kind: 'content', at: begin - 1 };
      parts = parts.slice(1);
    }
    const { numbers } = commands;
    if (commands.lacks || numbers.length < (NEEDS[command] ?? 0)) continue;
    if (command === 'q') {
      saved.push(now);
    } else if (command === 'Q') {
      now = saved.pop() ?? now;
    } else if (command === 'cm') {
      now = { ...now, matrix: times(numbers.slice(-6) as Matrix, now.matrix) };
    } else if (command === 'm' || command === 'l') {
      path.add(commands, numbers.slice(-2));
    } else if (command === 're') {
      const [x, y, width, height] = numbers.slice(-4) as Box;
      path.add(commands, [x, y, x + width, y, x + width, y + height, x, y + height]);
    } else if (command === 'c' || command === 'v' || command === 'y') {
      path.add(commands, numbers.slice(-NEEDS[command]!));
      path.isCurved = true;
    } else if (command === 'W' || command === 'W*') {
      cuts = true;
    } else if (command === 'n' || FILLS.has(command) || STROKES.has(command)) {
      const own = path.upTo(commands);
      const said = () => latin1.decode(own).trim();
      const { box, matrix, width, ends, dashes } = now;
      if (FILLS.has(command) || cuts) {
        const inPath = path.box ? cutTo(now, matrix, path.box, path.isBox ? undefined : said()) : { ...now, limits: [...now.limits, UNKNOWN()] };
        if (FILLS.has(command)) {
          yield* tiles(now.fill, inPath);
          // Most of what is filled are upright rectangles, and there is no need to read those once more.
          if (path.isBox && isUpright(matrix)) yield* paintAll(inPath.box, said, true);
          else if (path.box) yield* paint('fill', inPath.box, said, () => filledBy(own));
        }
        if (cuts) now = { ...now, ...inPath };
      }
      if (STROKES.has(command)) {
        yield* tiles(now.stroke, { ...now, limits: [...now.limits, UNKNOWN()] });
        const [left, bottom, right, top] = path.box ?? [0, 0, 0, 0];
        const wider: Box = [left - width, bottom - width, right + width, top + width];
        if (path.box) yield* paint('stroke', overlap(box, moved(wider, matrix)), () => `${dashes ?? ''} ${width} ${said()}`, () => linesAlong(own, width, ends > 0));
      }
      path = new Path(content);
      cuts = false;
    } else if (WRITES.has(command)) {
      for (const pattern of [now.fill, now.stroke]) yield* tiles(pattern, { ...now, limits: [...now.limits, UNKNOWN()] });
      wroteCut ||= now.cutsToText;
      if (command === '\'' || command === '"') go(0, -now.leading);
      const { box, size, rise } = now;
      const matrix = times(line, now.matrix);
      // Where they begin and end on their line depends on the font. So does how far they go above and below it, but no font goes as far as this.
      const [below, above] = [rise - Math.abs(size), rise + 2 * Math.abs(size)];
      yield {
        ...here(), kind: 'letters', what: kept(),
        shapes: () => [Number.isFinite(size) ? partIn(corners([-1e5, below, 1e5, above]).map((corner) => at(corner, matrix)), box) : corners(box)],
      };
    } else if (command === 'BT') {
      line = SAME;
    } else if (command === 'Tm') {
      line = numbers.slice(-6) as Matrix;
    } else if (command === 'Td' || command === 'TD') {
      const [x, y] = numbers.slice(-2) as Point;
      go(x, y);
      if (command === 'TD') now = { ...now, leading: -y };
    } else if (command === 'T*') {
      go(0, -now.leading);
    } else if (command === 'TL') {
      now = { ...now, leading: numbers.at(-1)! };
    } else if (command === 'Ts') {
      now = { ...now, rise: numbers.at(-1)! };
    } else if (command === 'Tf') {
      now = { ...now, size: writesInLines(find('Font', commands.name)) ? numbers.at(-1)! : NaN };
    } else if (command === 'ET') {
      if (wroteCut) now = { ...now, limits: [...now.limits, UNKNOWN()] };
      wroteCut = false;
    } else if (command === 'Tr') {
      now = { ...now, cutsToText: (numbers.at(-1) ?? 0) >= 4 };
    } else if (command === 'w') {
      now = { ...now, width: numbers.at(-1)! };
    } else if (command === 'J') {
      now = { ...now, ends: numbers.at(-1)! };
    } else if (command === 'd') {
      now = { ...now, dashes: written() };
    } else if (FILL_COLORS.has(command) || STROKE_COLORS.has(command)) {
      const colour = written();
      const tool: Tool = FILL_COLORS.has(command) ? 'fill' : 'stroke';
      const pattern = command.toLowerCase() === 'scn' && colour.includes('/') ? find('Pattern', commands.name) : undefined;
      const kind = command === 'cs' || command === 'CS' ? find('ColorSpace', commands.name) ?? nameOf(commands.name) : COMPONENTS.has(command) ? now.kinds[tool] : undefined;
      now = { ...now, [tool]: pattern ?? colour, kinds: { ...now.kinds, [tool]: kind } };
    } else if (command === 'gs') {
      const settings = find('ExtGState', commands.name);
      if (!(settings instanceof PDFDict)) continue;
      const [mask, blend] = [settings.lookup(name('SMask')), settings.lookup(name('BM'))];
      const number = (key: string, before: number) => {
        const value = settings.lookup(name(key));
        return value instanceof PDFNumber ? value.asNumber() : before;
      };
      now = {
        ...now, opacity: { fill: number('ca', now.opacity.fill), stroke: number('CA', now.opacity.stroke) }, blend: blend ? String(blend) : now.blend,
        width: number('LW', now.width), ends: number('LC', now.ends), dashes: settings.lookup(name('D'))?.toString() ?? now.dashes,
        size: settings.has(name('Font')) ? NaN : now.size,
      };
      if (mask) now = { ...now, mask: undefined };
      if (mask instanceof PDFDict) {
        const group = mask.lookup(name('G'));
        const limit = { what: String(mask), matrix: now.matrix };
        if (group instanceof PDFRawStream) yield { ...drawingOf(group, now.matrix, here()), mask: limit };
        now = { ...now, mask: limit };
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
      for (const one of [object, ...masksOf(object)]) yield { ...view, object: one, kind: 'picture', edges: PICTURE };
      const isFull = isUpright(now.matrix) && !SEE_THROUGH.some((key) => object.dict.has(key));
      yield* paint('fill', overlap(now.box, moved(PICTURE, now.matrix)), () => object, () => [corners(PICTURE)], { isFull });
    } else if (command === 'ID') {
      yield* paint('fill', overlap(now.box, moved(PICTURE, now.matrix)), kept(), () => [corners(PICTURE)]);
    } else if (command === 'sh') {
      const shading = find('Shading', commands.name);
      // Its colours may end before the box does.
      yield* paintAll(now.box, () => asSaid(shading), false);
    }
  }
}

/** Whether letters of a font stand on a line, one beside the other, and are about as high as it says. Those that are drawings of their own may be of any size. */
function writesInLines(font: PDFObject | undefined): boolean {
  if (!(font instanceof PDFDict)) return false;
  const [kind, order] = [font.lookup(name('Subtype')), font.lookup(name('Encoding'))];
  return kind === name('Type0') ? order instanceof PDFName && order.asString().endsWith('H') : kind !== name('Type3');
}

/** Asked for again and again, and found out only the first time. */
export function once<T>(find: () => T): () => T {
  let found: [T] | undefined;
  return () => (found ??= [find()])[0];
}

/** Many programs write the same small thing once more for every page. */
const asSaid = (object: PDFObject | string | undefined) => (object instanceof PDFDict ? String(object) : object);

/** A picture is one wide and one high, whatever the number of its pixels. */
export const PICTURE: Box = [0, 0, 1, 1];

/** With any of these, a picture may let through what is under it. */
const SEE_THROUGH = ['SMask', 'Mask', 'ImageMask', 'SMaskInData'].map(name);

/** Never the same as another one. */
const UNKNOWN = (): Limit => ({ what: {} });

/** Nobody sees anything of what hides less of the paper than this. */
const PALE = 0.05;
const CLEAR: Limit = { what: 'clear' };

export const isPicture = ({ dict }: PDFRawStream): boolean => dict.lookup(name('Subtype')) === name('Image');

/**
 * What is see-through in a picture is a picture of its own. That one has none in turn: whatever a damaged file says of it, even
 * that it is its own mask, no reader looks there.
 */
export const masksOf = ({ dict }: PDFRawStream): PDFRawStream[] =>
  ['SMask', 'Mask'].map((key) => dict.lookup(name(key))).filter((mask) => mask instanceof PDFRawStream);

const drawingOf = (object: PDFRawStream, matrix: Matrix, view: View & Pick<Drawn, 'at' | 'how' | 'lists' | 'within'>): Drawn => ({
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
  private from = 0;
  /** Its commands one by one, once any of them may take what is written elsewhere. */
  private parts?: Uint8Array[];
  private count = 0;
  private readonly first: Point[] = [];

  constructor(private readonly content: Uint8Array) {}

  /** As it is written, up to the command that is done with it. */
  upTo(last: Commands): Uint8Array {
    return this.parts ? joined([...this.parts, last.said]) : this.content.subarray(this.from, last.to);
  }

  add(command: Commands, values: number[]): void {
    if (!this.box) this.from = command.from;
    if (command.hasSpare) this.parts ??= [this.content.subarray(this.from, command.from)];
    this.parts?.push(command.said);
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
export const isHidden = (note: PDFDict): boolean => (flagsOf(note) & (1 | 2 | 32)) !== 0;
const isPrinted = (note: PDFDict): boolean => (flagsOf(note) & (1 | 2 | 4)) === 4;

function flagsOf(note: PDFDict): number {
  const flags = note.lookup(name('F'));
  return flags instanceof PDFNumber ? flags.asNumber() : 0;
}

/** Whether readers give a note a look of their own, if it has none. A link has nothing to look at, and an empty field only if it has one of these colors. */
function isDrawnByReader(note: PDFDict, colors: string[]): boolean {
  const [kind, field] = [note.lookup(name('Subtype')), note.lookup(name('MK'))];
  if (kind === name('Widget')) return colors.some((key) => hasColor(field, key));
  return kind !== name('Link') && kind !== name('Popup');
}

/** Whether there is a color under this name. An empty list says that there is none. */
export function hasColor(dict: PDFObject | undefined, key: string): boolean {
  const color = dict instanceof PDFDict ? dict.lookup(name(key)) : undefined;
  return color instanceof PDFArray && color.size() > 0;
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

export function boxIn(object: PDFObject | undefined): Box | undefined {
  const numbers = numbersIn(object, 4) as Box | undefined;
  return numbers && around([[numbers[0], numbers[1]], [numbers[2], numbers[3]]]);
}

/** The numbers in a list, if it has just so many. Of a longer one readers take none. */
export function numbersIn(object: PDFObject | undefined, count: number): number[] | undefined {
  if (!(object instanceof PDFArray) || object.size() !== count) return undefined;
  const numbers = Array.from({ length: count }, (_, index) => object.lookup(index)).map((value) => (value instanceof PDFNumber ? value.asNumber() : NaN));
  return numbers.every(Number.isFinite) ? numbers : undefined;
}
