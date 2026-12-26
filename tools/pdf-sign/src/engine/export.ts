import {
  AcroButtonFlags, AcroTextFlags, beginText, concatTransformationMatrix, drawCheckMark, drawEllipse, drawObject, endText, LineCapStyle,
  moveText, PDFBool, PDFDict, PDFHexString, PDFName, PDFNumber, PDFStream, PDFString, popGraphicsState, pushGraphicsState, rgb,
  setFillingRgbColor,
  type PDFDocument, type PDFFont, type PDFImage, type PDFObject,
} from '@cantoo/pdf-lib';
import { load, save } from '@jackofsome/pdf/write';
import { fieldText, plainText, seenWith } from './characters.ts';
import { count, entry, inherited } from './entries.ts';
import { contentFor, drawValue, wholeText, type Drawing } from './field-text.ts';
import { drawnStates, findFields, optionsOf, valueIn, widgetDict, type FormField } from './fields.ts';
import { frameOf, placeOf } from './frame.ts';
import { invert, multiply } from './geometry.ts';
import { isOn } from './read.ts';
import { compose, type FontId } from './scripts.ts';
import { separate } from './separate.ts';
import { settle } from './settle.ts';
import { BASELINE, LINE_HEIGHT, MARK_GRID, MARK_PATHS, MARK_STROKE } from './text.ts';
import { TextWriter } from './writer.ts';
import type { ButtonWidget, ChoiceWidget, FieldValue, FieldValues, ImageItem, Item, PageInfo, Widget } from './types.ts';

export interface ExportInput {
  bytes: Uint8Array;
  /** Null if the file is not locked, as `openDocument` tells. */
  password: string | null;
  pages: PageInfo[];
  widgets: Widget[];
  /** Only the fields the user changed; the rest of the file is left alone. */
  changes: FieldValues;
  items: Item[];
  /** TrueType bytes. The PDF built-in fonts have no Cyrillic, so the base font is always embedded; the others when needed. */
  loadFont: (id: FontId) => Promise<Uint8Array>;
  /** Language of the interface; it settles how characters shared by Chinese, Japanese and Korean look. */
  lang: string;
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

/** What was entered in these places could not be written there. Everything else is in the file, which is complete but for them. */
export class LeftOutError extends Error {
  constructor(readonly bytes: Uint8Array, readonly widgets: Widget[], cause: unknown) {
    super(`These fields could not be filled in: ${widgets.map(({ field }) => field).join(', ')}`, { cause });
  }
}

const INK = rgb(0, 0, 0);

export async function exportPdf(input: ExportInput): Promise<Uint8Array> {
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
  const { leftOut, cause } = await fillFields(doc, writer, input.widgets, input.changes);
  await drawItems(doc, writer, input.pages, input.items);

  const bytes = await save(doc);
  // Better an error than a file that quietly lacks what was typed.
  if (leftOut.length > 0) throw new LeftOutError(bytes, leftOut, cause);
  return bytes;
}

function writtenTexts({ widgets, changes, items }: ExportInput): WrittenText[] {
  const texts: WrittenText[] = [];
  const add = ({ id, page }: Item | Widget, text: string) => texts.push({ id, page, text: compose(plainText(text)) });
  for (const item of items) if (item.kind === 'text') add(item, item.text);
  for (const widget of widgets) {
    const value = changes[widget.field];
    if (value === undefined) continue;
    if (widget.kind === 'text') add(widget, value as string);
    if (widget.kind === 'choice') chosenLabels(widget, value).forEach((label) => add(widget, label));
  }
  return texts;
}

// ---------------------------------------------------------------- form fields

const VALUE = PDFName.of('V');
const INDICES = PDFName.of('I');
const STYLE = PDFName.of('DA');
const OFF = PDFName.of('Off');

/**
 * Fills in the fields the user changed. One that cannot be written stays as it
 * was, and does not keep the others from being saved. Returns every place that
 * lacks what was entered there, and the first thing that went wrong.
 */
async function fillFields(
  doc: PDFDocument, writer: TextWriter, widgets: Widget[], changes: FieldValues,
): Promise<{ leftOut: Widget[]; cause?: unknown }> {
  const changed = widgets.filter((widget) => changes[widget.field] !== undefined);
  if (changed.length === 0) return { leftOut: [] };
  const { all, holders } = findFields(doc, changed);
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

  const filled = new Set<FormField>();
  /** What was entered into the fields of text and of choices. */
  const entered = new Map<FormField, string[]>();
  for (const [key, fields] of holders) {
    const value = changes[key]!;
    for (const field of fields) {
      if (field.kind === 'button') {
        const own = changed.filter((widget): widget is ButtonWidget => widget.field === key);
        if (attempt(() => fillButton(doc, field, own, value as string))) filled.add(field);
      } else if (typeof value === 'string') {
        const maxLength = count(inherited(field.dict, 'MaxLen'));
        const text = fieldText({ maxLength, multiline: (flagsOf(field.dict) & AcroTextFlags.Multiline) !== 0 }, value);
        entered.set(field, text ? [text] : []);
      } else {
        entered.set(field, value);
      }
    }
  }

  // With this flag on, readers discard our appearances and draw their own, often
  // in a font without Cyrillic. Fields we did not touch then need appearances too.
  const flag = PDFName.of('NeedAppearances');
  const isNeeded = form.lookup(flag) === PDFBool.True;
  const toDraw = isNeeded ? all : [...entered.keys()];
  const contentOf = (field: FormField, place: PDFDict) => contentFor(field, place, entered.get(field) ?? valueIn(field, place));

  const texts: string[] = [];
  for (const field of toDraw) {
    if (field.kind !== 'button') attempt(() => texts.push(...field.widgets.map((place) => wholeText(contentOf(field, place)))));
  }
  // No field is to blame if a font does not come, and the next time it may. So this alone still stops everything.
  await writer.prepare(texts);

  const drawn = new Set<FormField>();
  for (const field of toDraw) {
    const value = entered.get(field);
    const isDrawn = attempt(() => {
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
      const drawings = field.widgets.flatMap((place) => drawValue(form, place, contentOf(field, place), value !== undefined, writer) ?? []);
      for (const { place, stream } of drawings) show(place, form.context.obj({ N: stream }));
      if (value) store(form, field, value, drawings);
    });
    if (!isDrawn) continue;
    drawn.add(field);
    if (value) filled.add(field);
  }
  const without = (fields: Set<FormField>, from: Widget[]) => {
    const parts = new Set<PDFDict | undefined>([...fields].flatMap((field) => field.parts));
    return from.filter((widget) => !parts.has(widgetDict(doc, widget)));
  };
  // Readers understand some objects that pdf-lib cannot read. They still have to draw those themselves.
  if (isNeeded && drawn.size === all.length && without(drawn, widgets).every(({ kind }) => kind === 'signature')) form.delete(flag);
  return { leftOut: without(filled, changed), cause };
}

function show(place: PDFDict, drawings: PDFDict | undefined): void {
  if (drawings) place.set(PDFName.of('AP'), drawings);
}

/** Writes down what was entered, once all of it is drawn. */
function store(form: PDFDict, field: FormField, value: string[], drawings: Drawing[]): void {
  const { context } = form;
  const { kind, dict, parts, widgets } = field;
  // A place can have a value of its own in the file, and readers would go on showing that one.
  for (const part of parts) for (const key of [VALUE, INDICES]) part.delete(key);
  const texts = value.map((text) => PDFHexString.fromText(text));
  if (texts.length > 0) dict.set(VALUE, texts.length === 1 ? texts[0]! : context.obj(texts));
  // Without any, the field would show what one above it holds, or what it had to begin with.
  else if (widgets.some((widget) => inherited(widget, 'V', 'DV'))) dict.set(VALUE, kind === 'text' ? PDFHexString.fromText('') : context.obj([]));
  if (texts.length > 1) {
    const options = optionsOf(dict).map((option) => option.value);
    dict.set(INDICES, context.obj(value.map((text) => options.indexOf(text)).filter((index) => index >= 0).sort((a, b) => a - b)));
  }

  const flags = count(inherited(dict, 'Ff'));
  if (kind === 'text' && flags & AcroTextFlags.RichText) dict.set(PDFName.of('Ff'), PDFNumber.of(flags & ~AcroTextFlags.RichText));

  // A field may leave its text style and its length limit to a parent, and the style to the form as a whole.
  // pdf-lib, and so any program made with it, looks for them in the field alone.
  for (const { place, style } of drawings) place.set(STYLE, PDFString.of(style));
  if (drawings[0]) dict.set(STYLE, PDFString.of(drawings[0].style));
  for (const [name, said] of [['Q', inherited(dict, 'Q') ?? entry(form, 'Q')], ['MaxLen', inherited(dict, 'MaxLen')]] as const) {
    if (said instanceof PDFNumber) dict.set(PDFName.of(name), said);
  }
}

function chosenLabels(widget: ChoiceWidget, value: FieldValue): string[] {
  return (value as string[]).map((chosen) => widget.options.find((option) => option.value === chosen)?.label ?? chosen);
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
  const on = first ? onState(first) ?? newState(targets, first, chosen.onValue) : OFF;
  const changes = targets.map((target) => {
    const name = onState(target);
    // A box that is not on the screen goes with the others by its state.
    const state = first && (wanted(target) || (name === on && inUnison(target))) ? name ?? on : OFF;
    return { target, state, drawings: state === OFF ? undefined : drawState(doc, target, state) };
  });

  for (const part of field.parts) part.delete(VALUE);
  field.dict.set(VALUE, on);
  for (const { target, state, drawings } of changes) {
    show(target, drawings);
    target.set(PDFName.of('AS'), state);
  }
}

const flagsOf = (target: PDFDict): number => count(inherited(target, 'Ff'));

/** Whether a button goes along with those of its state. A radio button does so only if the form says it. */
const inUnison = (target: PDFDict): boolean => !(flagsOf(target) & AcroButtonFlags.Radio) || (flagsOf(target) & AcroButtonFlags.RadiosInUnison) !== 0;

/** The name of the state in which a box is on: the one it has a drawing for. */
function onState(target: PDFDict): PDFName | undefined {
  return drawnStates(target)?.keys().find((name) => name !== OFF);
}

/** A name for a state the file lacks: the box's value, or for a radio button, which has none, one of its own. */
function newState(targets: PDFDict[], target: PDFDict, value: string): PDFName {
  if (/^[\w-]+$/.test(value)) return PDFName.of(value);
  const taken = new Set(targets.map(onState));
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
  let place = placeOf(states.lookup(OFF), box[2], box[3]);
  if (!place) {
    states.set(OFF, context.register(context.formXObject(operators, { BBox: [0, 0, width, height], Matrix: turn })));
    place = [1, 0, 0, 1, 0, 0];
  }

  if (state !== OFF) {
    const size = Math.min(width, height) / 2 - inset;
    const centre = { x: width / 2, y: height / 2, color: INK };
    const mark = round
      ? drawEllipse({ ...centre, xScale: size / 2, yScale: size / 2, borderColor: undefined, borderWidth: 0 })
      : drawCheckMark({ ...centre, size, thickness: 1.5 });
    states.set(state, context.register(context.formXObject([
      pushGraphicsState(), concatTransformationMatrix(...place), drawObject(OFF), popGraphicsState(),
      concatTransformationMatrix(...turn), ...mark,
    ], { BBox: box, Resources: { XObject: { Off: states.get(OFF)! } } })));
  }

  const said = entry(target, 'AP');
  const drawings = said instanceof PDFDict ? said.clone() : context.obj({});
  drawings.set(PDFName.of('N'), states);
  return drawings;
}

// --------------------------------------------------------------- placed items

async function drawItems(doc: PDFDocument, writer: TextWriter, pages: PageInfo[], items: Item[]): Promise<void> {
  separate(doc, new Set(items.map((item) => item.page)));
  const images = new Map<string, PDFImage>();

  for (const [index, info] of pages.entries()) {
    const own = items.filter((item) => item.page === index);
    if (own.length === 0) continue;
    const page = doc.getPage(index);
    settle(page.node);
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
      concatTransformationMatrix(...multiply(invert(info.transform), [1, 0, 0, -1, 0, info.height])),
    );
    for (const item of own) {
      const top = info.height - item.y;
      if (item.kind === 'text') {
        const lines = plainText(item.text).split('\n').map((line) => writer.layout(line, item.text));
        const width = Math.max(...lines.map((line) => line.width));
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
      } else {
        let image = images.get(item.src);
        if (!image) images.set(item.src, (image = await embed(doc, item)));
        page.drawImage(image, { x: item.x, y: top - item.height, width: item.width, height: item.height });
      }
    }
    page.pushOperators(popGraphicsState());
  }
}

async function embed(doc: PDFDocument, item: ImageItem): Promise<PDFImage> {
  try {
    return await doc.embedPng(item.src);
  } catch (error) {
    throw new PictureError(item, error);
  }
}
