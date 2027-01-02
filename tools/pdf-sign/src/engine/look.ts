import type { openPlainly } from '@jackofsome/pdf';
import { load } from '@jackofsome/pdf/write';
import { areOver, around, hide, isFrameOver, meet, PEN, type Box } from '@jackofsome/pdf/over';
import { AnnotationMode, getDocument, OPS, type PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { fieldText } from './characters.ts';
import { readStates } from './closer-look.ts';
import { idIn } from './fields.ts';
import { multiply, pointIn, type Point } from './geometry.ts';
import { PAINTING, paintedByNotes, type List } from './painted.ts';
import { findOn, isOn, optionFor, readPage, type Layers } from './read.ts';
import type { ButtonWidget, FieldValue, FieldValues, Matrix, Widget } from './types.ts';

/** What a single command draws. */
export interface Drawn {
  /** A drawing is what a field had under its letters. It had to go under all the rest. */
  what: 'letters' | 'lines' | 'picture' | 'drawing';
  /** How many letters, or how many dots the picture has. */
  size: number;
  /** Where on the page as it is seen: both ends of the line that the letters stand on, or two corners. */
  from: Point;
  to: Point;
}

/** A finished file, and what has to be seen in it. */
export interface Made {
  bytes: Uint8Array;
  /** For each page (zero-based) with something added to it all of that, one after the other. */
  drawn: ReadonlyMap<number, Drawn[]>;
  /** Where on these pages it is, in the measures of the file. Not for those where something is known to lie over it. */
  places: ReadonlyMap<number, Box[]>;
  /** Whether a field or a note that lies over such a place may have a picture in its drawing. */
  hasPictures: boolean;
  /** Those of these pages on which all that the page draws by itself is in a drawing of its own. */
  enclosed: ReadonlySet<number>;
  /** The places in the form that were filled in. */
  filled: Widget[];
  /** Those of them in which there is nothing to be seen. */
  blank: ReadonlySet<Widget>;
  /** The file leaves it to readers to draw what its fields hold. */
  isFormUndrawn: boolean;
}

/** The pages (zero-based) that got something, on the page itself or in its fields. */
export const touchedIn = ({ drawn, filled }: Made) => [...new Set([...drawn.keys(), ...filled.map(({ page }) => page)])];

/** The form as it was given to whoever filled it in, and what was entered. */
interface Form {
  widgets: Widget[];
  changes: FieldValues;
}

/**
 * Looks at a finished file as pdf.js shows it, and tells what is not to be seen there: the pages on which something of what
 * was added is missing or is not in its place, and the places in the form that do not show what was entered.
 */
export async function unseenIn(made: Made, form: Form, open: typeof openPlainly = openHere): Promise<{ pages: number[]; widgets: Widget[] }> {
  const { bytes, drawn, places, hasPictures, enclosed, filled } = made;
  const unseen: { pages: number[]; widgets: Widget[] } = { pages: [], widgets: [] };
  const touched = touchedIn(made);
  if (touched.length === 0) return unseen;
  const pictures = [...drawn.values()].flat().filter(({ what }) => what === 'picture');
  const { doc, close } = await open(bytes.slice(), null, {
    // Nothing is drawn here, so the browser does not need the fonts.
    disableFontFace: true, useSystemFonts: true,
    // To unpack a scan takes longer than all the rest. So whatever is larger than the pictures that were added is passed over.
    maxImageSize: hasPictures ? -1 : Math.max(0, ...pictures.map(({ size }) => size)),
  });
  try {
    const layers = await doc.getOptionalContentConfig();
    for (const index of touched) {
      const page = await doc.getPage(index + 1);
      const expected = drawn.get(index);
      const isThere = !expected || (await isSeen(expected, page, enclosed.has(index)) && await isOnTop(page, places.get(index) ?? []));
      if (!isThere) unseen.pages.push(index);
      if (filled.some((widget) => widget.page === index)) unseen.widgets.push(...await unfilledOn(page, index, made, form, layers));
      page.cleanup();
    }
    return unseen;
  } finally {
    close();
  }
}

/** Where there are no workers, as in the unit tests, pdf.js does all of its work right here. */
const openHere: typeof openPlainly = async (data, _, how) => {
  const task = getDocument({ data, verbosity: 0, ...how });
  return { doc: await task.promise, close: () => void task.destroy() };
};

/** Half a point is less than anybody sees, and more than what rounding comes to. */
const isNear = (one: Point, other: Point) => one.every((value, index) => Math.abs(value - other[index]!) < 0.5);

function same(some: Drawn[], others: Drawn[]): boolean {
  return some.length === others.length && some.every(({ what, size, from, to }, index) => {
    const other = others[index]!;
    return what === other.what && size === other.size && isNear(from, other.from) && isNear(to, other.to);
  });
}

/** Whether all that was added to a page is there and in its place, whatever layers of the file are switched on. */
async function isSeen(expected: Drawn[], page: PDFPageProxy, isEnclosed: boolean): Promise<boolean> {
  // Fields and notes do not belong to this. They have drawings of their own.
  const commands: List = await page.getOperatorList({ annotationMode: AnnotationMode.DISABLE });
  return (await lettersAndPatterns(page, commands)).every(isEven)
    && same(expected, await drawnOnTop(page, commands, isEnclosed))
    && same(expected, await drawnOnTop(page, withLayersOff(commands), isEnclosed));
}

/**
 * Whether no field and no note paints anything over what was added, on the screen or on paper. Readers draw them after all that
 * the page has. What there was of that has to be on the page itself by now. Whoever wrote the file has looked for it already,
 * but as pdf-lib reads such a drawing. This goes by what pdf.js reads.
 */
async function isOnTop(page: PDFPageProxy, places: Box[]): Promise<boolean> {
  const notes = await page.getAnnotations({ intent: 'any' }) as Note[];
  const over = notes.filter(({ rect }) => places.some((place) => areOver(rect, place)));
  if (over.length === 0) return true;
  if (over.some((note) => isBoxOver(note, places))) return false;
  const buttons = new Set(over.filter(({ checkBox, radioButton }) => checkBox || radioButton).map(({ id }) => id));
  for (const intent of ['display', 'print']) {
    const list = await page.getOperatorList({ intent, annotationMode: AnnotationMode.ENABLE });
    const painted = Array.from(paintedByNotes(list), ({ id, shape, isLetter }) => ({ shape, box: around(shape), isMark: buttons.has(id), isLetter }))
      .filter(({ isMark, isLetter }) => isMark || !isLetter);
    const isPaintedOver = (place: Box, isMark: boolean) =>
      hide(painted.filter((one) => one.isMark === isMark && meet(one.box, place)).map(({ shape }) => shape), place, isMark ? PEN : undefined);
    if (places.some((place) => isPaintedOver(place, false) || isPaintedOver(place, true))) return false;
  }
  return true;
}

/** What pdf.js tells of a field or a note, as far as it is needed here. */
interface Note {
  id: string;
  subtype: string;
  checkBox?: boolean;
  radioButton?: boolean;
  rect: Box;
  annotationFlags: number;
  backgroundColor?: unknown;
  borderColor?: unknown;
  borderStyle: { width: number };
}

/** The viewer of Firefox makes a box of a field, to type in, and gives it these colors. One that is hidden is not there at all. */
function isBoxOver({ subtype, rect, annotationFlags, backgroundColor, borderColor, borderStyle }: Note, places: Box[]): boolean {
  if (subtype !== 'Widget' || (annotationFlags & HIDDEN) !== 0) return false;
  return Boolean(backgroundColor) || (Boolean(borderColor) && isFrameOver(rect, borderStyle.width, places));
}

/** Any of these three marks: of an unknown kind, hidden, or not for the screen. */
const HIDDEN = 1 | 2 | 32;

/**
 * The same commands, but without those that pdf.js passes over while all layers are switched off: where a drawing or a group on
 * a layer begins and where it ends. A q and a Q it does not pass over. Whoever reads the file can switch each layer on and off,
 * and what is off on a screen may be on in print. How much is kept with only some of them on lies between the two.
 */
function withLayersOff({ fnArray, argsArray }: List): List {
  const rest: List = { fnArray: [], argsArray: [] };
  /** For each part that is marked and still open, whether that is a layer. */
  const marked: boolean[] = [];
  for (const [index, command] of fnArray.entries()) {
    if (command === OPS.beginMarkedContent) marked.push(false);
    else if (command === OPS.beginMarkedContentProps) marked.push(isLayer(argsArray[index]));
    else if (command === OPS.endMarkedContent) marked.pop();
    else if (STEPS.get(command)?.[0] === 'drawing' && marked.includes(true)) continue;
    rest.fnArray.push(command);
    rest.argsArray.push(argsArray[index]);
  }
  return rest;
}

const isLayer = (args: unknown) => (args as unknown[])[0] === 'OC';

/** What begins something (1), and what ends it again (-1). */
const STEPS: ReadonlyMap<number, [of: 'q' | 'drawing' | 'mark', step: 1 | -1]> = new Map([
  [OPS.save, ['q', 1]], [OPS.restore, ['q', -1]],
  [OPS.paintFormXObjectBegin, ['drawing', 1]], [OPS.paintFormXObjectEnd, ['drawing', -1]],
  [OPS.beginGroup, ['drawing', 1]], [OPS.endGroup, ['drawing', -1]],
  [OPS.beginMarkedContent, ['mark', 1]], [OPS.beginMarkedContentProps, ['mark', 1]], [OPS.endMarkedContent, ['mark', -1]],
]);

/** Where the drawing or the group ends that begins here. Undefined if it does not, or if anything in it is left open. */
function endOf(fnArray: number[], from: number): number | undefined {
  let open = 0;
  for (let index = from; index < fnArray.length; index++) {
    const [of, step] = STEPS.get(fnArray[index]!) ?? [];
    if (of === 'drawing' && (open += step!) === 0) return isEven({ fnArray: fnArray.slice(from, index + 1) }) ? index : undefined;
  }
  return undefined;
}

/** Whether these commands end all that they begin, and nothing else. */
function isEven({ fnArray }: Pick<List, 'fnArray'>): boolean {
  const open = { q: 0, drawing: 0, mark: 0 };
  for (const command of fnArray) {
    const [of, step] = STEPS.get(command) ?? [];
    if (of && (open[of] += step!) < 0) return false;
  }
  return Object.values(open).every((count) => count === 0);
}

/**
 * What the letters and the patterns on a page consist of, if that are commands, as in some fonts. They are not among the
 * commands of the page, and yet they can change how it goes on. pdf.js draws a letter with what the page has kept, and also a
 * pattern of which a single piece is seen: one that goes back too far takes that away. And if one leaves a layer open, all
 * the rest of the page is on that layer.
 */
async function lettersAndPatterns(page: PDFPageProxy, commands: List): Promise<List[]> {
  const letters: List[] = [];
  for (const [index, command] of commands.fnArray.entries()) {
    if (command !== OPS.dependency) continue;
    // These are all the fonts, also those that only a drawing, a pattern or a letter asks for.
    for (const name of commands.argsArray[index] as string[]) {
      const font = name.startsWith('g_') ? await thingOf(page, name) as { charProcOperatorList?: Map<string, List> } | string | null : null;
      if (font && typeof font === 'object' && font.charProcOperatorList) letters.push(...font.charProcOperatorList.values());
    }
  }
  // There get more of them on the way: a pattern may be drawn with another one.
  const all = new Set([commands, ...letters]);
  for (const { fnArray, argsArray } of all) {
    for (const [index, command] of fnArray.entries()) {
      if (command !== OPS.setFillColorN && command !== OPS.setStrokeColorN) continue;
      const [kind, , pattern] = argsArray[index] as [unknown, unknown, List];
      if (kind === 'TilingPattern') all.add(pattern);
    }
  }
  all.delete(commands);
  return [...all];
}

/**
 * What is drawn on a page once its own content is over. If everything comes out as it was meant to, that is all that was
 * added, and nothing else.
 *
 * The content of the page is between a q and its Q, and if the page `isEnclosed`, in a drawing of its own between the two. So
 * it is over as soon as less is kept than where it began. That can go wrong in two ways. pdf.js may begin a drawing on the page
 * and give it up without going back. Then the content is not over in time, and what was added is drawn as if it belonged to
 * it: smaller, for example, or cut off. Or something on the page goes back too far. Then some of the page comes after its end,
 * and in another place than before.
 */
async function drawnOnTop(page: PDFPageProxy, { fnArray, argsArray }: List, isEnclosed: boolean): Promise<Drawn[]> {
  const around = isEnclosed ? [OPS.save, OPS.paintFormXObjectBegin] : [OPS.save];
  if (around.some((command, index) => command !== fnArray[index])) return [];

  const drawn: Drawn[] = [];
  let toView = page.getViewport({ scale: 1 }).transform as Matrix;
  /** The same for each time that this was kept. */
  const kept = around.map(() => toView);
  /** The least that has been kept so far. */
  let least = around.length;
  /** How much was kept as each of the open groups began. */
  const groups: number[] = [];
  /** For each part that is marked and still open, whether that is a layer, which can be switched off. */
  const marked: boolean[] = [];
  const seenAt = (x: number, y: number) => pointIn(toView, x, y);
  let fontSize = 0;
  let [x, y] = [0, 0];
  for (let index = around.length; index < fnArray.length; index++) {
    const command = fnArray[index]!;
    const args = argsArray[index] as unknown[];
    const isOver = least < around.length;
    // A drawing and a group keep how things are drawn as they begin, and go back to it as they end, just like a q and a Q.
    const [of, step] = STEPS.get(command) ?? [];
    if (of && of !== 'mark' && step === -1) {
      toView = kept.pop() ?? toView;
      least = Math.min(least, kept.length);
      if (command === OPS.endGroup) groups.pop();
      // A group may be drawn on a canvas of its own. If it goes back further than to its beginning, that canvas and the one of
      // the page do not agree any more, and nobody can tell from here how the page goes on.
      if (kept.length < (groups.at(-1) ?? 0)) return [];
    } else if (of === 'q' || (of === 'drawing' && !isOver)) {
      kept.push(toView);
      if (command === OPS.beginGroup) groups.push(kept.length);
    } else if (command === OPS.beginMarkedContent) {
      marked.push(false);
    } else if (command === OPS.beginMarkedContentProps) {
      marked.push(isLayer(args));
    } else if (command === OPS.endMarkedContent) {
      marked.pop();
    } else if (isOver) {
      // What was added is on no layer and begins with a q, so out here this is still the page.
      if (marked.includes(true) || kept.length === least) return [];
      switch (command) {
        case OPS.transform:
          toView = multiply(toView, args as Matrix);
          break;
        case OPS.dependency:
          for (const name of args as string[]) if (!(await isThere(page, name))) return [];
          break;
        case OPS.moveText:
          [x, y] = args as Point;
          break;
        case OPS.setFont:
          fontSize = args[1] as number;
          break;
        case OPS.showText: {
          const row = args[0] as (number | { width: number })[];
          const from = seenAt(x, y);
          for (const one of row) x += ((typeof one === 'number' ? -one : one.width) * fontSize) / 1000;
          drawn.push({ what: 'letters', size: row.filter((one) => typeof one !== 'number').length, from, to: seenAt(x, y) });
          break;
        }
        case OPS.constructPath: {
          const [x1, y1, x2, y2] = args[2] as [number, number, number, number];
          drawn.push({ what: 'lines', size: 0, from: seenAt(x1, y1), to: seenAt(x2, y2) });
          break;
        }
        case OPS.beginGroup:
        case OPS.paintFormXObjectBegin: {
          const end = endOf(fnArray, index);
          // If pdf.js gives it up on the way, the rest is drawn as if it belonged to it.
          if (end === undefined) return [];
          drawn.push({ what: 'drawing', size: 0, from: seenAt(0, 0), to: seenAt(1, 1) });
          index = end;
          break;
        }
        case OPS.paintImageXObject:
          drawn.push({ what: 'picture', size: (args[1] as number) * (args[2] as number), from: seenAt(0, 1), to: seenAt(1, 0) });
          break;
        default:
          // Nothing of this kind was added.
          if (PAINTING.has(command)) return [];
      }
    }
  }
  return drawn;
}

/** A font or a picture. If pdf.js could not read it, that is nothing, or the reason in words, or another font. */
const thingOf = (page: PDFPageProxy, name: string) =>
  new Promise<unknown>((resolve) => void (name.startsWith('g_') ? page.commonObjs : page.objs).get(name, resolve));

async function isThere(page: PDFPageProxy, name: string): Promise<boolean> {
  const thing = await thingOf(page, name);
  return typeof thing === 'object' && thing !== null && !('missingFile' in thing && thing.missingFile);
}

/** What pdf.js tells of a field, as far as it matters here. */
interface Look {
  id: string;
  hasAppearance: boolean;
  /** What is written in its drawing. Told only of the fields of text, and only if readers do not draw them anew. */
  textContent?: string[];
}

/** The places on a page that do not hold what was entered there when the form is read once more, or do not show it. */
async function unfilledOn(
  page: PDFPageProxy, index: number, { bytes, filled, blank, isFormUndrawn }: Made, { widgets, changes }: Form, layers: Layers,
): Promise<Widget[]> {
  const again: Widget[] = [];
  const values: Record<string, FieldValue> = {};
  const unseen: Record<string, FieldValue> = {};
  // What only scripts could fill in is in the same list here. But a place that nobody sees can be of another kind than the next one.
  await readPage(page, index, again, values, [], { layers, aside: { widgets: again, values: unseen, hasScripts: false } });
  for (const [field, value] of Object.entries(unseen)) {
    // One button of a group can be on where nobody sees it. All else holds the same in all of its places.
    if (typeof value === 'string') values[field] ||= value;
    else values[field] ??= value;
  }
  // A group in which nothing was chosen has nothing that could be missing.
  const chosen = new Set(filled.filter(({ field }) => changes[field] !== '').map((widget) => idIn(bytes, widget)));
  const fields = new Set(again.filter(({ id }) => chosen.has(id)).map(({ field }) => field));
  await findOn({ widgets: again.filter(({ field }) => fields.has(field)), values }, async () => readStates(await load(bytes, null)));
  const looks = new Map((await page.getAnnotations() as Look[]).map((look) => [look.id, look]));
  const isFilled = (widget: Widget): boolean => {
    // If the page is in the file twice, the fields in its second place are new ones by now. They are still where they were.
    const found = again.find(({ id }) => id === idIn(bytes, widget))
      ?? again.find(({ kind, rect }) => kind === widget.kind && isNear([rect.x, rect.y], [widget.rect.x, widget.rect.y]));
    if (found?.kind !== widget.kind) return false;
    const { hasAppearance, textContent } = looks.get(found.id)!;
    const isButton = widget.kind === 'checkbox' || widget.kind === 'radio';
    const [entered, held] = [changes[widget.field]!, (found.isHidden && !isButton ? unseen : values)[found.field]!];
    if (isButton) {
      const wasChosen = isOn(widget, chosenIn(widgets, entered));
      return wasChosen === isOn(found as ButtonWidget, chosenIn(again, held)) && (!wasChosen || hasAppearance);
    }
    if (widget.kind !== 'text') return [...entered].sort().join('\n') === [...held].sort().join('\n') && (entered.length === 0 || hasAppearance);
    const text = optionFor(widget, entered as string)?.label ?? fieldText(widget, entered as string);
    // What is drawn in a list pdf.js does not tell.
    // One place of a field can have a single line, and the next one several.
    return text === (widget.options ? held : fieldText(widget, held as string)) && (widget.isHidden === true || blank.has(widget) || (hasAppearance && (isFormUndrawn || Boolean(widget.options) || textContent !== undefined)));
  };
  return filled.filter((widget) => widget.page === index && !isFilled(widget));
}

const chosenIn = (widgets: Widget[], value: FieldValue) => widgets.find(({ id }) => id === value) as ButtonWidget | undefined;
