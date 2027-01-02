import {
  AcroButtonFlags, AcroTextFlags, beginText, concatTransformationMatrix, degrees, drawCheckMark, drawEllipse, drawObject, endText,
  LineCapStyle, moveText, PDFBool, PDFDict, PDFHexString, PDFName, PDFNumber, PDFStream, PDFString, popGraphicsState, pushGraphicsState, rgb,
  setFillingRgbColor,
  type PDFDocument, type PDFFont, type PDFImage, type PDFObject, type PDFRawStream,
} from '@cantoo/pdf-lib';
import type { openPlainly } from '@jackofsome/pdf';
import type { Box } from '@jackofsome/pdf/over';
import { load, save } from '@jackofsome/pdf/write';
import { keepFilledIn } from '@jackofsome/pdf/xfa';
import { fieldText, plainText, seenWith } from './characters.ts';
import { count, entry, inherited } from './entries.ts';
import { contentFor, layOut, nameFont, wholeText, type Drawing, type LaidOut } from './field-text.ts';
import { ASKED, drawnStates, findFields, flagsOf, nameApart, optionsOf, secretsIn, valueIn, widgetDict, type FormField } from './fields.ts';
import { draw, frameOf, placeOf, toDraw } from './frame.ts';
import { boxIn, invert, multiply, pointIn } from './geometry.ts';
import { touchedIn, unseenIn, type Drawn, type Made } from './look.ts';
import { lower, notesOnSeveral } from './lower.ts';
import { isOn, optionFor } from './read.ts';
import { compose, type FontId } from './scripts.ts';
import { separate } from './separate.ts';
import { settle } from './settle.ts';
import { BASELINE, LINE_HEIGHT, MARK_GRID, MARK_PATHS, MARK_STROKE } from './text.ts';
import { TextWriter, type Line } from './writer.ts';
import type { ButtonWidget, FieldValues, ImageItem, Item, PageInfo, Rect, TextWidget, Widget } from './types.ts';

export interface ExportInput {
  bytes: Uint8Array;
  /** Null if the file is not locked, as `openDocument` tells. */
  password: string | null;
  pages: PageInfo[];
  widgets: Widget[];
  /** Only the fields the user changed; the rest of the file is left alone. */
  changes: FieldValues;
  /** What stands in a field, if the form writes what it holds in a way of its own: `1,234.50` for `1234.5`. Only of texts. */
  looks?: Readonly<Record<string, string>>;
  items: Item[];
  /** TrueType bytes. The PDF built-in fonts have no Cyrillic, so the base font is always embedded; the others when needed. */
  loadFont: (id: FontId) => Promise<Uint8Array>;
  /** Language of the interface; it settles how characters shared by Chinese, Japanese and Korean look. */
  lang: string;
  /** What opens the finished file, for a look at it. */
  open?: typeof openPlainly;
}

/** A text that will be in the file, and the item or the widget that shows it. */
interface WrittenText {
  id: string;
  page: number;
  text: string;
}

/** No font can draw these, or they are words that cannot be laid out. Exporting would silently lose them. */
export class UnsupportedCharactersError extends Error {
  constructor(readonly characters: string[], readonly where: WrittenText) {
    super(`Unsupported characters: ${characters.join(' ')}`);
  }
}

/** The picture of this item cannot be written, and without it there would be a signature missing. */
export class PictureError extends Error {
  constructor(readonly item: ImageItem, cause: unknown) {
    super('A picture cannot be written', { cause });
  }
}

/**
 * What was entered in these places is not in the file, or what was put on these pages (zero-based) is there, but may not be
 * seen. The file is complete but for that.
 */
export class LeftOutError extends Error {
  constructor(readonly bytes: Uint8Array, readonly widgets: Widget[], readonly unseenOn: number[], cause: unknown) {
    super([
      widgets.length > 0 && `These fields could not be filled in: ${widgets.map(({ field }) => field).join(', ')}`,
      unseenOn.length > 0 && `What was added may not be seen on page ${unseenOn.map((page) => page + 1).join(', ')}`,
    ].filter(Boolean).join('. '), { cause });
  }
}

const INK = rgb(0, 0, 0);

export async function exportPdf(input: ExportInput): Promise<Uint8Array> {
  let made = await make(input);
  let { cause } = made;
  // Nothing is taken for seen before somebody has looked.
  let unseen = { pages: touchedIn(made), widgets: [] as Widget[] };
  try {
    unseen = await unseenIn(made, input, input.open);
    if (unseen.pages.length > 0) {
      // Most often pdf.js gives up on what the page itself draws. Only such pages are touched for it, all others stay as stored.
      const again = await make(input, new Set(unseen.pages));
      unseen = await unseenIn(again, input, input.open);
      made = again;
    }
  } catch (error) {
    cause ??= error;
  }
  const leftOut = [...made.leftOut, ...unseen.widgets];
  const unseenOn = [...new Set([...unseen.pages, ...made.covered])].sort((one, other) => one - other);
  // Better an error than a file that quietly lacks what was typed.
  if (leftOut.length > 0 || unseenOn.length > 0) throw new LeftOutError(made.bytes, leftOut, unseenOn, cause);
  return made.bytes;
}

/** Writes the file. What these pages (zero-based) draw by themselves goes into a drawing of its own there. See `settle`. */
async function make(
  input: ExportInput, cutShort: ReadonlySet<number> = new Set(),
): Promise<Made & { leftOut: Widget[]; covered: ReadonlySet<number>; cause?: unknown }> {
  const doc = await load(input.bytes, input.password, { pages: input.pages.map(({ ref }) => ref) });
  const writer = await TextWriter.create(doc, input.loadFont, input.lang);

  const texts = writtenTexts(input);
  for (const written of texts) {
    const unknown = await writer.prepare([written.text]);
    if (unknown.length > 0) throw new UnsupportedCharactersError(seenWith(unknown, written.text), written);
  }
  // Now that all the fonts are there, every text is laid out as it will be drawn.
  for (const written of texts) {
    const failing = writer.failing(written.text);
    if (failing.length > 0) throw new UnsupportedCharactersError(failing, written);
  }
  const lines = new Map(input.items.map((item) => [item, linesOf(item, writer)]));
  const fields = await layOutFields(doc, writer, input);
  writer.number([...lines.values(), fields.lines].flat());
  const form = fields.fill();
  const items = await drawItems(doc, writer, input, lines, cutShort);
  return { ...form, ...items, bytes: await save(doc) };
}

/** The lines of a text that goes onto a page. Anything else has none. */
const linesOf = (item: Item, writer: TextWriter): Line[] =>
  (item.kind === 'text' ? plainText(item.text).split('\n').map((line) => writer.layout(line, item.text)) : []);

function writtenTexts({ widgets, changes, looks = {}, items }: ExportInput): WrittenText[] {
  const texts: WrittenText[] = [];
  const add = ({ id, page }: Item | Widget, text: string) => texts.push({ id, page, text: compose(plainText(text)) });
  for (const item of items) if (item.kind === 'text') add(item, item.text);
  for (const widget of widgets) {
    const value = changes[widget.field];
    if (value === undefined) continue;
    const look = looks[widget.field];
    // The names of what there is to choose come from the form, and nobody could change them here. They are drawn as far as can be.
    if (widget.kind === 'text' && (look !== undefined || !optionFor(widget, value as string))) add(widget, look ?? value as string);
  }
  return texts;
}

// ---------------------------------------------------------------- form fields

const VALUE = PDFName.of('V');
const INDICES = PDFName.of('I');
const STYLED = PDFName.of('RV');
const STYLE = PDFName.of('DA');
const OFF = PDFName.of('Off');

interface LaidOutFields {
  /** What will be drawn in them. */
  lines: Line[];
  /**
   * Fills them in. Returns the places that hold what was entered there, those that lack it, and the first thing that went wrong.
   */
  fill: () => Pick<Made, 'filled' | 'blank' | 'isFormUndrawn'> & { leftOut: Widget[]; cause?: unknown };
}

/**
 * Prepares the fields the user changed. One that cannot be written stays as it
 * was, and does not keep the others from being saved.
 */
async function layOutFields(doc: PDFDocument, writer: TextWriter, { widgets, changes, looks = {} }: ExportInput): Promise<LaidOutFields> {
  const changed = widgets.filter((widget) => changes[widget.field] !== undefined);
  if (changed.length === 0) return { lines: [], fill: () => ({ filled: [], blank: new Set(), leftOut: [], isFormUndrawn: false }) };
  // Before pdf-lib is asked for the form.
  const kept = keepFilledIn(doc);
  const found = findFields(doc, changed, widgets);
  const { all, holders } = found;
  const form = doc.getForm().acroForm.dict;

  let cause: unknown;
  const attempt = (work: () => void): boolean => {
    try {
      work();
      return true;
    } catch (error) {
      cause ??= error;
      return false;
    }
  };

  const asked = new Map(changed.map((widget) => [widget.field, widget]));
  /** Those with several lines in any of the boxes that it was written in. */
  const inLines = new Set(changed.flatMap((widget) => (widget.kind === 'text' && widget.multiline ? widget.field : [])));
  const filled = new Set<FormField>();
  /** What was entered into the fields of text and of choices. */
  const entered = new Map<FormField, string[]>();
  const typed = new Set<FormField>();
  for (const [key, fields] of holders) {
    const value = changes[key]!;
    for (const field of fields) {
      if (field.kind === 'button') {
        const own = changed.filter((widget): widget is ButtonWidget => widget.field === key);
        if (attempt(() => fillButton(doc, field, own, value as string))) filled.add(field);
      } else if (typeof value === 'string') {
        const maxLength = count(inherited(field.dict, 'MaxLen'));
        const text = optionFor(asked.get(key) as TextWidget, value)?.value
          ?? fieldText({ maxLength, multiline: inLines.has(key) }, value);
        entered.set(field, text ? [text] : []);
        typed.add(field);
      } else {
        entered.set(field, value);
      }
    }
  }

  // With this flag on, readers discard our appearances and draw their own, often
  // in a font without Cyrillic. Fields we did not touch then need appearances too.
  const flag = PDFName.of('NeedAppearances');
  const isNeeded = form.lookup(flag) === PDFBool.True;
  const toDraw = isNeeded ? all : all.filter((field) => entered.has(field) || (kept.has(field.dict) && field.kind !== 'button'));
  /** Also of fields that stay as they are. They may have to be drawn anew. */
  const lookOf = new Map(Object.keys(looks).length === 0 ? [] : widgets.map((widget) => [widgetDict(doc, widget), looks[widget.field]]));
  /** Lists that take other texts too, also where nobody has written one. */
  const open = new Set(widgets.flatMap((widget) => (widget.kind === 'text' && widget.options ? widgetDict(doc, widget) ?? [] : [])));
  const contentOf = (field: FormField, place: PDFDict) =>
    lookOf.get(place) ?? contentFor(field, place, entered.get(field) ?? valueIn(field, place), typed.has(field) || open.has(place));

  const texts: string[] = [];
  for (const field of toDraw) {
    if (field.kind !== 'button') attempt(() => texts.push(...field.widgets.map((place) => wholeText(contentOf(field, place)))));
  }
  // No field is to blame if a font does not come, and the next time it may. So this alone still stops everything.
  await writer.prepare(texts);

  const ready = new Map<FormField, LaidOut[]>();
  for (const field of toDraw) {
    if (field.kind === 'button') continue;
    attempt(() => ready.set(field, field.widgets.flatMap((place) => layOut(form, place, contentOf(field, place), writer) ?? [])));
  }
  const fill = () => {
    const drawn = new Set<FormField>();
    for (const field of toDraw) {
      const value = entered.get(field);
      const isDrawn = (field.kind === 'button' || ready.has(field)) && attempt(() => {
        if (field.kind === 'button') {
          for (const place of field.widgets) {
            const state = entry(place, 'AS');
            const on = onState(place) ?? state;
            // Any other state is not on, and has nothing to show.
            if (state === on || state === OFF) show(place, drawState(doc, place, state));
          }
          return;
        }
        // Nothing about the field is changed before all of it is drawn.
        const drawings = ready.get(field)!.map(({ draw }) => draw());
        for (const { place, stream } of drawings) show(place, form.context.obj({ N: stream }));
        if (value) store(form, field, value, drawings);
      });
      if (!isDrawn) continue;
      drawn.add(field);
      if (value) filled.add(field);
    }
    if (entered.size > 0) nameFont(form, writer);
    nameApart(doc, widgets, found);
    const without = (fields: Set<FormField>, from: Widget[]) => {
      const parts = new Set<PDFDict | undefined>([...fields].flatMap((field) => field.parts));
      return from.filter((widget) => !parts.has(widgetDict(doc, widget)));
    };
    // Readers show some fields that nothing can be written into. They still have to draw those themselves.
    if (isNeeded && drawn.size === all.length && without(drawn, widgets).every(({ kind }) => kind === 'signature')) form.delete(flag);
    const leftOut = without(filled, changed);
    const empty = new Set<PDFDict | undefined>([...ready.values()].flat().flatMap(({ place, isBlank }) => (isBlank ? place : [])));
    const blank = new Set(changed.filter((widget) => empty.has(widgetDict(doc, widget))));
    return { filled: changed.filter((widget) => !leftOut.includes(widget)), blank, leftOut, cause, isFormUndrawn: form.has(flag) };
  };
  return { lines: [...ready.values()].flat().flatMap(({ lines }) => lines), fill };
}

function show(place: PDFDict, drawings: PDFDict | undefined): void {
  if (drawings) place.set(PDFName.of('AP'), drawings);
}

/** Writes down what was entered, once all of it is drawn. */
function store(form: PDFDict, field: FormField, value: string[], drawings: Drawing[]): void {
  const { context } = form;
  const { kind, dict, parts, widgets } = field;
  // A place can have a value of its own in the file, and readers would go on showing that one. A text with styles has its value once more.
  for (const part of parts) for (const key of [VALUE, INDICES, STYLED]) part.delete(key);
  const texts = value.map((text) => PDFHexString.fromText(text));
  if (texts.length > 0) dict.set(VALUE, texts.length === 1 ? texts[0]! : context.obj(texts));
  // Without any, the field would show what one above it holds, or what it had to begin with.
  else if (widgets.some((widget) => inherited(widget, 'V', 'DV'))) dict.set(VALUE, kind === 'text' ? PDFHexString.fromText('') : context.obj([]));
  if (texts.length > 1) {
    const options = optionsOf(dict).map((option) => option.value);
    const indices = value.map((text) => options.indexOf(text)).sort((a, b) => a - b);
    // Readers go by these alone. So what is none of the options would be lost, if the others were listed here.
    if (indices.every((index) => index >= 0)) dict.set(INDICES, context.obj(indices));
  }

  const flags = flagsOf(dict);
  if (kind === 'text' && flags & AcroTextFlags.RichText) dict.set(PDFName.of('Ff'), PDFNumber.of(flags & ~AcroTextFlags.RichText));

  // A field may leave its text style and its length limit to a parent, and the style to the form as a whole.
  // pdf-lib, and so any program made with it, looks for them in the field alone.
  for (const { place, style, sizes } of drawings) {
    place.set(STYLE, PDFString.of(style));
    if (sizes[0] === sizes[1]) place.delete(PDFName.of(ASKED));
    else place.set(PDFName.of(ASKED), context.obj(sizes));
  }
  if (drawings[0]) dict.set(STYLE, PDFString.of(drawings[0].style));
  for (const [name, said] of [['Q', inherited(dict, 'Q') ?? entry(form, 'Q')], ['MaxLen', inherited(dict, 'MaxLen')]] as const) {
    if (said instanceof PDFNumber) dict.set(PDFName.of(name), said);
  }
}

/**
 * Switches the appearance states that are in the file. pdf-lib's own check()
 * and select() assume one "on" state per field, but forms often use same-named
 * checkboxes with different values as a one-of-many choice.
 */
function fillButton(doc: PDFDocument, field: FormField, own: ButtonWidget[], chosenId: string): void {
  const targets = field.widgets;
  const shown = new Map(own.map((widget) => [widgetDict(doc, widget), widget]));
  const chosen = own.find((widget) => widget.id === chosenId);
  // Without it the others would only be switched off.
  if (chosen && !widgetDict(doc, chosen)) throw new Error('The chosen button is not an object of the file');
  const wanted = (target: PDFDict) => {
    const widget = shown.get(target);
    return widget !== undefined && isOn(widget, chosen);
  };
  // One field can be split over several objects; the chosen widget may be in another one.
  const first = chosen && (targets.find((target) => shown.get(target) === chosen) ?? targets.find(wanted));
  const on = first ? onState(first, chosen) ?? newState(targets, first, chosen.onValue) : OFF;
  const changes = targets.map((target) => {
    const widget = shown.get(target);
    const name = onState(target, widget);
    // A box that is not on the screen goes with the others by its state.
    const state = first && (widget ? wanted(target) : name === on && inUnison(target)) ? name ?? on : OFF;
    // One that has no drawing for being on would lose the name of that state as it is switched off.
    const lacking = state === OFF && !name && widget?.onValue ? newState(targets, target, widget.onValue) : state;
    return { target, state, drawings: lacking === OFF ? undefined : drawState(doc, target, lacking) };
  });

  for (const part of field.parts) part.delete(VALUE);
  field.dict.set(VALUE, on);
  for (const { target, state, drawings } of changes) {
    show(target, drawings);
    target.set(PDFName.of('AS'), state);
  }
}

/** Whether a button goes along with those of its state. A radio button does so only if the form says it. */
const inUnison = (target: PDFDict): boolean => !(flagsOf(target) & AcroButtonFlags.Radio) || (flagsOf(target) & AcroButtonFlags.RadiosInUnison) !== 0;

/** The name of the state in which a box is on: the one it has a drawing for. If it has several, it is the one that was seen. */
function onState(target: PDFDict, seen?: ButtonWidget): PDFName | undefined {
  const names = drawnStates(target)?.keys().filter((name) => name !== OFF) ?? [];
  return names.find((name) => name.decodeText() === seen?.onValue) ?? names[0];
}

/** A name for a state the file lacks: the box's value, or for a radio button, which has none, one of its own. */
function newState(targets: PDFDict[], target: PDFDict, value: string): PDFName {
  // It can have been on without a drawing. Then the file has a name for that, and the buttons that go with it may have the same.
  const own = entry(target, 'AS');
  if (own instanceof PDFName && own !== OFF) return own;
  if (/^[\w-]+$/.test(value)) return PDFName.of(value);
  const taken = new Set(targets.map((target) => onState(target)));
  for (let index = targets.indexOf(target); ; index++) {
    const name = PDFName.of(String(index));
    if (!taken.has(name)) return name;
  }
}

/**
 * A file can give a box nothing to show in the state it is in. Readers then show
 * it empty, whatever its value says, so it gets the frame that the file describes.
 * If it is on, it gets a tick, or a dot if it is round, on top of what it shows
 * when it is off. Returns all the drawings of the box, or undefined if none is
 * missing. Those it had may be another one's too, and stay as they are.
 */
function drawState({ context }: PDFDocument, target: PDFDict, state: PDFObject | undefined): PDFDict | undefined {
  const frame = frameOf(target, (flagsOf(target) & AcroButtonFlags.Radio) !== 0);
  if (!frame || !(state instanceof PDFName) || drawnStates(target)?.lookup(state) instanceof PDFStream) return undefined;
  const { width, height, turn, box, inset, round, operators } = frame;

  const states = drawnStates(target)?.clone() ?? context.obj({});
  const off = states.lookup(OFF);
  const place = placeOf(off, box[2], box[3]);
  const ground = place ? context.register(toDraw(off as PDFRawStream)) : draw(context, operators, { BBox: [0, 0, width, height], Matrix: turn });
  if (!place) states.set(OFF, ground);

  if (state !== OFF) {
    const size = Math.min(width, height) / 2 - inset;
    const centre = { x: width / 2, y: height / 2, color: INK };
    const mark = round
      ? drawEllipse({ ...centre, xScale: size / 2, yScale: size / 2, borderColor: undefined, borderWidth: 0 })
      : drawCheckMark({ ...centre, size, thickness: 1.5 });
    states.set(state, draw(context, [
      pushGraphicsState(), ...(place ? [concatTransformationMatrix(...place)] : []), drawObject(OFF), popGraphicsState(),
      concatTransformationMatrix(...turn), ...mark,
    ], { BBox: box, Resources: { XObject: { Off: ground } } }));
  }

  const said = entry(target, 'AP');
  const drawings = said instanceof PDFDict ? said.clone() : context.obj({});
  drawings.set(PDFName.of('N'), states);
  return drawings;
}

// --------------------------------------------------------------- placed items

/**
 * Draws what was put on the pages, and tells what there has to be to see on each of them. On those that are `covered`, some of
 * it lies under a field or a note.
 */
async function drawItems(
  doc: PDFDocument, writer: TextWriter, { pages, items, widgets }: ExportInput, texts: ReadonlyMap<Item, Line[]>, cutShort: ReadonlySet<number>,
): Promise<Pick<Made, 'drawn' | 'places' | 'hasPictures' | 'enclosed'> & { covered: ReadonlySet<number> }> {
  separate(doc, new Set(items.map((item) => item.page)));
  const images = new Map<string, PDFImage>();
  const all = new Map<number, Drawn[]>();
  const places = new Map<number, Box[]>();
  let hasPictures = false;
  const enclosed = new Set<number>();
  const covered = new Set<number>();
  const known = { isOnSeveral: notesOnSeveral(doc), isSecret: secretsIn(doc, widgets) };

  for (const [index, info] of pages.entries()) {
    const own = items.filter((item) => item.page === index);
    if (own.length === 0) continue;
    const page = doc.getPage(index);
    if (settle(page.node, cutShort.has(index))) enclosed.add(index);
    const drawn: Drawn[] = [];
    all.set(index, drawn);
    const toSheet = invert(info.transform);
    const taken = own.map((item) => boxIn(toSheet, roomOf(item, texts.get(item)!)));
    const lowered = lower(page.node, taken, known);
    if (lowered.isCovered) covered.add(index);
    else places.set(index, taken);
    hasPictures ||= lowered.hasPictures;
    for (const { drawing, matrix } of lowered.grounds) {
      page.pushOperators(
        pushGraphicsState(), concatTransformationMatrix(...matrix), drawObject(page.node.newXObject('Under', drawing)), popGraphicsState(),
      );
      const toView = multiply(info.transform, matrix);
      drawn.push({ what: 'drawing', size: 0, from: pointIn(toView, 0, 0), to: pointIn(toView, 1, 1) });
    }
    const keys = new Map<PDFFont, string>();
    const fontKey = (font: PDFFont) => {
      let key = keys.get(font);
      if (!key) keys.set(font, (key = page.node.newFontDictionary(font.name, font.ref).toString()));
      return key;
    };

    // From here on, draw in view space with y pointing up, whatever the page's
    // rotation, crop box or unit size.
    page.pushOperators(
      pushGraphicsState(),
      concatTransformationMatrix(...multiply(toSheet, [1, 0, 0, -1, 0, info.height])),
    );
    for (const item of own) {
      const top = info.height - item.y;
      if (item.kind === 'text') {
        const lines = texts.get(item)!;
        const width = widest(lines);
        for (const [row, line] of lines.entries()) {
          if (line.runs.length === 0) continue;
          // Lines that start from the right share their right edge, as on the screen.
          const x = item.x + (line.rtl ? (width - line.width) * item.size : 0);
          const y = top - (row * LINE_HEIGHT + BASELINE) * item.size;
          page.pushOperators(
            pushGraphicsState(), setFillingRgbColor(0, 0, 0), beginText(), moveText(x, y),
            ...writer.show(line, item.size, fontKey),
            endText(), popGraphicsState(),
          );
          let from = x;
          for (const { glyphs, width, font } of line.runs) {
            const to = from + (width * font.unit * item.size) / 1000;
            drawn.push({ what: 'letters', size: glyphs.length, from: [from, info.height - y], to: [to, info.height - y] });
            from = to;
          }
        }
      } else if (item.kind === 'mark') {
        page.drawSvgPath(MARK_PATHS[item.mark], {
          x: item.x,
          y: top,
          scale: item.size / MARK_GRID,
          borderColor: INK,
          borderWidth: MARK_STROKE,
          borderLineCap: LineCapStyle.Round,
        });
        const places = MARK_PATHS[item.mark].match(/\d+/g)!.map((place) => (Number(place) * item.size) / MARK_GRID);
        const [across, down] = [0, 1].map((side) => places.filter((_, at) => at % 2 === side)) as [number[], number[]];
        drawn.push({
          what: 'lines', size: 0,
          from: [item.x + Math.min(...across), item.y + Math.min(...down)], to: [item.x + Math.max(...across), item.y + Math.max(...down)],
        });
      } else {
        let image = images.get(item.src);
        if (!image) images.set(item.src, (image = await embed(doc, item)));
        const turn = item.turn ?? 0;
        const [from, to, lowerLeft] = [cornerOf(item, 0, 0), cornerOf(item, 1, 1), cornerOf(item, 0, 1)];
        const [width, height] = turn % 180 === 0 ? [item.width, item.height] : [item.height, item.width];
        page.drawImage(image, { x: lowerLeft[0], y: info.height - lowerLeft[1], width, height, ...(turn && { rotate: degrees(-turn) }) });
        drawn.push({ what: 'picture', size: image.width * image.height, from, to });
      }
    }
    page.pushOperators(popGraphicsState());
  }
  return { drawn: all, places, hasPictures, enclosed, covered };
}

/** Where a place in a picture is seen on the page: so much of its width along it, and so much of its height down. */
function cornerOf({ x, y, width, height, turn = 0 }: ImageItem, along: number, down: number): [x: number, y: number] {
  const [across, below] = { 0: [along, down], 90: [1 - down, along], 180: [1 - along, 1 - down], 270: [down, 1 - along] }[turn]!;
  return [x + across! * width, y + below! * height];
}

const widest = (lines: Line[]) => Math.max(...lines.map(({ width }) => width));

/** The room that an item takes on its page. A text takes as much as its lines. */
function roomOf(item: Item, lines: Line[]): Rect {
  if (item.kind === 'image') return item;
  const [across, down] = item.kind === 'mark' ? [1, 1] : [widest(lines), lines.length * LINE_HEIGHT];
  return { x: item.x, y: item.y, width: across * item.size, height: down * item.size };
}

async function embed(doc: PDFDocument, item: ImageItem): Promise<PDFImage> {
  try {
    return await doc.embedPng(item.src);
  } catch (error) {
    throw new PictureError(item, error);
  }
}
