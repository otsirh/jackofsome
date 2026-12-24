import {
  beginText, concatTransformationMatrix, endText, LineCapStyle, moveText, PDFBool, PDFCheckBox, PDFDocument,
  PDFDropdown, PDFHexString, PDFName, PDFOptionList, PDFRadioGroup, PDFRef, PDFTextField, popGraphicsState,
  pushGraphicsState, rgb, setFillingRgbColor,
  type PDFField, type PDFFont, type PDFImage,
} from '@cantoo/pdf-lib';
import { updateFieldAppearances } from './field-text.ts';
import { invert, multiply } from './geometry.ts';
import type { FontId } from './scripts.ts';
import { BASELINE, fieldFontSize, LINE_HEIGHT, MARK_GRID, MARK_PATHS, MARK_STROKE } from './text.ts';
import { TextWriter } from './writer.ts';
import type { ButtonWidget, ChoiceWidget, FieldValue, FieldValues, Item, PageInfo, TextWidget, Widget } from './types.ts';

export interface ExportInput {
  bytes: Uint8Array;
  password: string;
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

const INK = rgb(0, 0, 0);

export async function exportPdf(input: ExportInput): Promise<Uint8Array> {
  const doc = await PDFDocument.load(input.bytes, { password: input.password, updateMetadata: false });
  const writer = await TextWriter.create(doc, input.loadFont, input.lang);

  const unknown = await writer.prepare(writtenTexts(input));
  if (unknown.length > 0) throw new UnsupportedCharactersError(unknown);
  await fillFields(doc, writer, input.widgets, input.changes);
  await drawItems(doc, writer, input.pages, input.items);

  return doc.save({ updateFieldAppearances: false });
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
  if (Object.keys(changes).length === 0) return;
  const form = doc.getForm();
  const fields = form.getFields();

  for (const [name, value] of Object.entries(changes)) {
    const own = widgets.filter((widget) => widget.field === name);
    for (const field of fields.filter((candidate) => candidate.getName() === name)) {
      if (field instanceof PDFTextField) {
        await fillText(field, writer, own[0] as TextWidget, value as string);
      } else if (field instanceof PDFDropdown || field instanceof PDFOptionList) {
        await fillChoice(field, writer, own[0] as ChoiceWidget, value);
      } else if (field instanceof PDFCheckBox || field instanceof PDFRadioGroup) {
        fillButton(doc, field, own as ButtonWidget[], value as string);
      }
    }
  }

  // With this flag on, readers discard our appearances and draw their own, often
  // in a font without Cyrillic. Fields we did not touch then need appearances too.
  const flag = PDFName.of('NeedAppearances');
  if (form.acroForm.dict.lookup(flag) === PDFBool.True) {
    for (const field of fields) {
      if (changes[field.getName()] !== undefined) continue;
      if (field instanceof PDFTextField || field instanceof PDFDropdown || field instanceof PDFOptionList) {
        await updateFieldAppearances(field, writer);
      }
    }
    form.acroForm.dict.delete(flag);
  }
}

async function fillText(field: PDFTextField, writer: TextWriter, widget: TextWidget, value: string): Promise<void> {
  if (field.isRichFormatted()) field.disableRichFormatting();
  const text = value.replaceAll('\t', '    ');
  field.setText(text);

  let size = fieldFontSize(widget);
  if (widget.fontSize === 0 && !widget.multiline && !widget.comb) {
    const room = widget.rect.width - 6;
    size = Math.max(4, Math.min(size, (size * room) / Math.max(1, writer.layout(text).width * size)));
  }
  setFontSize(field, size);
  await updateFieldAppearances(field, writer);
}

async function fillChoice(
  field: PDFDropdown | PDFOptionList, writer: TextWriter, widget: ChoiceWidget, value: FieldValue,
): Promise<void> {
  const chosen = value as string[];
  if (chosen.length === 0) {
    field.clear();
  } else {
    // pdf-lib draws, and stores, the labels. The stored value must be the option's own value.
    field.select(chosenLabels(widget, value));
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

function setFontSize(field: PDFField, size: number, onlyIfAutomatic = false): void {
  const { acroField } = field;
  const appearance = acroField.getDefaultAppearance();
  const current = appearance?.match(/\/\S+\s+([\d.]+)\s+Tf/);
  if (!current) acroField.setDefaultAppearance(`/Helv ${size} Tf 0 g`);
  else if (!onlyIfAutomatic || Number(current[1]) === 0) {
    acroField.setDefaultAppearance(appearance!.replace(current[0], current[0].replace(/[\d.]+(\s+Tf)$/, `${size}$1`)));
  }
}

/**
 * Switches the appearance states that are already in the file. pdf-lib's own
 * check() and select() assume one "on" state per field, but forms often
 * use same-named checkboxes with different values as a one-of-many choice.
 */
function fillButton(doc: PDFDocument, field: PDFCheckBox | PDFRadioGroup, own: ButtonWidget[], chosenId: string): void {
  const off = PDFName.of('Off');
  const targets = field.acroField.getWidgets();
  const chosen = own.find((widget) => widget.id === chosenId);
  let on = off;
  if (chosen) {
    const reference = /^(\d+)R(\d*)$/.exec(chosen.id);
    const dict = reference && doc.context.lookup(PDFRef.of(Number(reference[1]), Number(reference[2] || 0)));
    const target = targets.find((candidate) => candidate.dict === dict);
    // One field can be split over several objects; the chosen widget is then in another one.
    if (target) on = target.getOnValue() ?? PDFName.of(chosen.onValue || 'Yes');
  }
  field.acroField.dict.set(PDFName.of('V'), on);
  for (const target of targets) target.setAppearanceState(on !== off && target.getOnValue() === on ? on : off);
}

// --------------------------------------------------------------- placed items

async function drawItems(doc: PDFDocument, writer: TextWriter, pages: PageInfo[], items: Item[]): Promise<void> {
  const images = new Map<string, PDFImage>();

  for (const [index, info] of pages.entries()) {
    const own = items.filter((item) => item.page === index);
    if (own.length === 0) continue;
    const page = doc.getPage(index);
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
        if (!image) images.set(item.src, (image = await doc.embedPng(item.src)));
        page.drawImage(image, { x: item.x, y: top - item.height, width: item.width, height: item.height });
      }
    }
    page.pushOperators(popGraphicsState());
  }
}
