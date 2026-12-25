import {
  beginText, concatTransformationMatrix, drawCheckMark, drawEllipse, endText, LineCapStyle, moveText, PDFBool, PDFCheckBox, PDFDict,
  PDFDropdown, PDFHexString, PDFName, PDFRadioGroup, PDFTextField, popGraphicsState, pushGraphicsState,
  rgb, setFillingRgbColor,
  type PDFDocument, type PDFFont, type PDFImage, type PDFOperator, type PDFOptionList, type PDFWidgetAnnotation,
} from '@cantoo/pdf-lib';
import { load, save } from '@jackofsome/pdf/write';
import { updateFieldAppearances } from './field-text.ts';
import { findFields, settleInherited, widgetDict, type FormField } from './fields.ts';
import { invert, multiply } from './geometry.ts';
import type { FontId } from './scripts.ts';
import { settle } from './settle.ts';
import { BASELINE, fieldFontSize, LINE_HEIGHT, MARK_GRID, MARK_PATHS, MARK_STROKE } from './text.ts';
import { TextWriter } from './writer.ts';
import type { ButtonWidget, ChoiceWidget, FieldValue, FieldValues, ImageItem, Item, PageInfo, TextWidget, Widget } from './types.ts';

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

/** No font can draw these, so exporting would silently lose them. */
export class UnsupportedCharactersError extends Error {
  constructor(readonly characters: string[]) {
    super(`Unsupported characters: ${characters.join(' ')}`);
  }
}

/** The picture of this item cannot be written, and without it there would be a signature missing. */
export class PictureError extends Error {
  constructor(readonly item: ImageItem, cause: unknown) {
    super('A picture cannot be written', { cause });
  }
}

const INK = rgb(0, 0, 0);

export async function exportPdf(input: ExportInput): Promise<Uint8Array> {
  const doc = await load(input.bytes, input.password);
  const writer = await TextWriter.create(doc, input.loadFont, input.lang);

  const unknown = await writer.prepare(writtenTexts(input));
  if (unknown.length > 0) throw new UnsupportedCharactersError(unknown);
  await fillFields(doc, writer, input.widgets, input.changes);
  await drawItems(doc, writer, input.pages, input.items);

  return save(doc);
}

function writtenTexts({ widgets, changes, items }: ExportInput): string[] {
  const texts = items.map((item) => (item.kind === 'text' ? item.text : ''));
  for (const widget of widgets) {
    const value = changes[widget.field];
    if (value === undefined) continue;
    if (widget.kind === 'text') texts.push(value as string);
    if (widget.kind === 'choice') texts.push(...chosenLabels(widget, value));
  }
  return texts;
}

// ---------------------------------------------------------------- form fields

async function fillFields(doc: PDFDocument, writer: TextWriter, widgets: Widget[], changes: FieldValues): Promise<void> {
  const changed = widgets.filter((widget) => changes[widget.field] !== undefined);
  if (changed.length === 0) return;
  const { all, holders } = findFields(doc, changed);
  const filled = new Set<FormField>();

  for (const [name, fields] of holders) {
    const value = changes[name]!;
    const own = changed.filter((widget) => widget.field === name);
    for (const field of fields) {
      if (field instanceof PDFTextField) {
        const widget = own.find((candidate) => candidate.kind === 'text');
        if (!widget || typeof value !== 'string') continue;
        await fillText(field, writer, widget, value);
      } else if (field instanceof PDFCheckBox || field instanceof PDFRadioGroup) {
        if (typeof value !== 'string') continue;
        fillButton(doc, field, own.filter(isButton), value);
      } else {
        const widget = own.find((candidate) => candidate.kind === 'choice');
        if (!widget || typeof value === 'string') continue;
        await fillChoice(field, writer, widget, value);
      }
      filled.add(field);
    }
    // Better no file than one that quietly lacks what was typed.
    if (![...fields].some((field) => filled.has(field))) throw new Error(`The file has no field to hold "${name}"`);
  }

  // With this flag on, readers discard our appearances and draw their own, often
  // in a font without Cyrillic. Fields we did not touch then need appearances too.
  const form = doc.getForm().acroForm.dict;
  const flag = PDFName.of('NeedAppearances');
  if (form.lookup(flag) === PDFBool.True) {
    for (const field of all) {
      if (filled.has(field) || field instanceof PDFCheckBox || field instanceof PDFRadioGroup) continue;
      settleInherited(field);
      await updateFieldAppearances(field, writer);
    }
    form.delete(flag);
  }
}

const isButton = (widget: Widget): widget is ButtonWidget => widget.kind === 'checkbox' || widget.kind === 'radio';

async function fillText(field: PDFTextField, writer: TextWriter, widget: TextWidget, value: string): Promise<void> {
  settleInherited(field);
  if (field.isRichFormatted()) field.disableRichFormatting();
  // A tab is drawn as four spaces. Where the form counts characters, it may take the place of only one.
  const text = value.replaceAll('\t', field.getMaxLength() === undefined ? '    ' : ' ');
  // Not setText(): it refuses a value longer than the field allows, and a file can come with one.
  if (text) field.acroField.setValue(PDFHexString.fromText(text));
  else field.acroField.removeValue();

  let size = fieldFontSize(widget);
  if (widget.fontSize === 0 && !widget.multiline && !widget.comb) {
    const room = widget.rect.width - 6;
    size = Math.max(4, Math.min(size, (size * room) / Math.max(1, writer.layout(text).width * size)));
  }
  setFontSize(field, size);
  await updateFieldAppearances(field, writer);
}

async function fillChoice(
  field: PDFDropdown | PDFOptionList, writer: TextWriter, widget: ChoiceWidget, chosen: string[],
): Promise<void> {
  settleInherited(field);
  if (chosen.length === 0) {
    field.clear();
  } else {
    // pdf-lib draws, and stores, the labels. The stored value must be the option's own value.
    field.select(chosenLabels(widget, chosen));
  }
  if (field instanceof PDFDropdown) setFontSize(field, Math.min(12, Math.max(4, widget.rect.height * 0.65)), true);
  await updateFieldAppearances(field, writer);
  const stored = chosen.map((option) => PDFHexString.fromText(option));
  if (stored.length > 0) {
    field.acroField.dict.set(PDFName.of('V'), stored.length === 1 ? stored[0]! : field.doc.context.obj(stored));
  }
}

function chosenLabels(widget: ChoiceWidget, value: FieldValue): string[] {
  return (value as string[]).map((chosen) => widget.options.find((option) => option.value === chosen)?.label ?? chosen);
}

function setFontSize(field: FormField, size: number, onlyIfAutomatic = false): void {
  const { acroField } = field;
  const appearance = acroField.getDefaultAppearance();
  const current = appearance?.match(/\/\S+\s+([\d.]+)\s+Tf/);
  if (!current) acroField.setDefaultAppearance(`/Helv ${size} Tf 0 g`);
  else if (!onlyIfAutomatic || Number(current[1]) === 0) {
    acroField.setDefaultAppearance(appearance!.replace(current[0], current[0].replace(/[\d.]+(\s+Tf)$/, `${size}$1`)));
  }
}

/**
 * Switches the appearance states that are in the file. pdf-lib's own check()
 * and select() assume one "on" state per field, but forms often use same-named
 * checkboxes with different values as a one-of-many choice.
 */
function fillButton(doc: PDFDocument, field: PDFCheckBox | PDFRadioGroup, own: ButtonWidget[], chosenId: string): void {
  const targets = field.acroField.getWidgets();
  const shown = new Map(own.map((widget) => [widgetDict(doc, widget), widget]));
  const chosen = own.find((widget) => widget.id === chosenId);
  // Checkboxes that stand for the same value are ticked together, as on the screen.
  const wanted = (target: PDFWidgetAnnotation) => {
    const widget = shown.get(target.dict);
    return widget !== undefined && chosen !== undefined
      && (widget === chosen || (widget.kind === 'checkbox' && widget.onValue === chosen.onValue));
  };
  // One field can be split over several objects; the chosen widget may be in another one.
  const first = targets.find((target) => shown.get(target.dict) === chosen) ?? targets.find(wanted);
  const round = field instanceof PDFRadioGroup;
  const on = first ? onState(first) ?? addOnState(doc, first, newState(targets, first, round ? '' : chosen!.onValue), round) : OFF;
  field.acroField.dict.set(PDFName.of('V'), on);
  for (const target of targets) {
    const state = onState(target);
    if (first && (state === on || wanted(target))) target.setAppearanceState(state ?? addOnState(doc, target, on, round));
    else target.setAppearanceState(OFF);
  }
}

const OFF = PDFName.of('Off');

/** The name of the state in which a box is on: the one it has a drawing for. */
function onState(target: PDFWidgetAnnotation): PDFName | undefined {
  return drawnStates(target)?.keys().find((name) => name !== OFF);
}

function drawnStates(target: PDFWidgetAnnotation): PDFDict | undefined {
  const appearances = target.dict.lookup(PDFName.of('AP'));
  const normal = appearances instanceof PDFDict ? appearances.lookup(PDFName.of('N')) : undefined;
  return normal instanceof PDFDict ? normal : undefined;
}

/** A name for a state the file lacks: the box's value, or for a radio button, which has none, one of its own. */
function newState(targets: PDFWidgetAnnotation[], target: PDFWidgetAnnotation, value: string): PDFName {
  if (/^[\w-]+$/.test(value)) return PDFName.of(value);
  const taken = new Set(targets.map(onState));
  for (let index = targets.indexOf(target); ; index++) {
    const name = PDFName.of(String(index));
    if (!taken.has(name)) return name;
  }
}

/**
 * A file can give a box nothing to show when it is on. Readers then show it
 * empty, whatever its value says, so it gets a tick, or a dot if it is round.
 */
function addOnState(doc: PDFDocument, target: PDFWidgetAnnotation, name: PDFName, round: boolean): PDFName {
  const { context } = doc;
  const box = target.getRectangle();
  const width = Math.abs(box.width);
  const height = Math.abs(box.height);
  const size = Math.min(width, height) / 2;
  const centre = { x: width / 2, y: height / 2, color: INK };
  const mark = round
    ? drawEllipse({ ...centre, xScale: size / 2, yScale: size / 2, borderColor: undefined, borderWidth: 0 })
    : drawCheckMark({ ...centre, size, thickness: 1.5 });
  const state = (operators: PDFOperator[]) => context.register(context.formXObject(operators, { BBox: context.obj([0, 0, width, height]) }));

  let states = drawnStates(target);
  if (!states) target.setNormalAppearance((states = context.obj({ Off: state([]) })));
  states.set(name, state(mark));
  return name;
}

// --------------------------------------------------------------- placed items

async function drawItems(doc: PDFDocument, writer: TextWriter, pages: PageInfo[], items: Item[]): Promise<void> {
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
        const lines = item.text.replaceAll('\t', '    ').split(/\r?\n/).map((line) => writer.layout(line, item.text));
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
