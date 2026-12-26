import {
  AcroChoiceFlags, AcroTextFlags, beginMarkedContent, beginText, clip, componentsToColor, concatTransformationMatrix, endMarkedContent,
  endPath, endText, fill, PDFDict, PDFName, popGraphicsState, pushGraphicsState, rectangle, setFillingColor, setFillingRgbColor,
  setFontAndSize, setTextMatrix,
  type PDFOperator, type PDFRef,
} from '@cantoo/pdf-lib';
import { fieldText } from './characters.ts';
import { colorOf, count, entry, inherited, number, text } from './entries.ts';
import { kindOf, optionsOf, type FormField } from './fields.ts';
import { frameOf } from './frame.ts';
import { ASCENT, askedSize, BASELINE, DESCENT, fieldFontSize, fitText, isComb, LINE_HEIGHT, MIDDLE, sizeToRedraw } from './text.ts';
import type { Line, TextWriter } from './writer.ts';

/** What a field shows: a line or lines of text, or all that a list has to choose from and what is chosen of it. */
type Content = string | { options: string[]; chosen: string[] };

/** What one of the places of a field shows when it holds this value: a text, or any number of options. */
export function contentFor({ kind }: FormField, place: PDFDict, value: string[]): Content {
  if (kind === 'text') return value[0] ?? '';
  const options = optionsOf(place);
  const chosen = value.map((text) => options.find((option) => option.value === text)?.label ?? text);
  if (count(inherited(place, 'Ff')) & AcroChoiceFlags.Combo) return chosen[0] ?? '';
  return { options: options.length > 0 ? options.map(({ label }) => label) : chosen, chosen };
}

/** All the text of it. */
export const wholeText = (content: Content): string => (typeof content === 'string' ? content : content.options.join('\n'));

export interface Drawing {
  place: PDFDict;
  /** It is in the file, but no field shows it yet. */
  stream: PDFRef;
  /** The color, the font and the size of the text, the way a field gives them. */
  style: string;
}

/**
 * Draws what a field shows in one of its places, in the frame it has there. Undefined if that place is not on the page.
 * `form` is what all the fields have in common.
 */
export function drawValue(form: PDFDict, place: PDFDict, content: Content, writer: TextWriter): Drawing | undefined {
  const frame = frameOf(place);
  if (!frame) return undefined;
  const { width, height, turn, box, inset, operators } = frame;
  const { multiline, cells, align } = layoutOf(form, place, width);
  const { color, size: fontSize } = styleOf(form, place);
  const context = wholeText(content);
  /** The size, and then the lines: how far each starts from the left, and how far its letters stand from the top. */
  let size: number;
  const lines: { line: Line; left: number; baseline: number }[] = [];
  /** What is behind the text. */
  const ground: PDFOperator[] = [];

  if (typeof content !== 'string') {
    size = fieldFontSize({ fontSize, multiline: true, height });
    const row = LINE_HEIGHT * size;
    const { options, chosen } = content;
    const rows = Math.max(1, Math.floor((height - 2 * inset) / row));
    const at = options.findIndex((option) => chosen.includes(option));
    // Only a part of a long list is seen. It has to be the one with what is chosen.
    const first = at < rows ? 0 : Math.min(at, options.length - rows);
    for (const [index, option] of options.slice(first).entries()) {
      const top = inset + index * row;
      if (top >= height) break;
      if (chosen.includes(option)) ground.push(setFillingRgbColor(0.6, 0.757, 0.855), rectangle(inset, height - top - row, width - 2 * inset, row), fill());
      lines.push({ line: writer.layout(option, context), left: inset + 2, baseline: top + BASELINE * size });
    }
  } else if (cells > 0) {
    // Each character has a cell, so there is nothing that could be too long.
    size = askedSize(fontSize, height) || Math.max(4, Math.min(fieldFontSize({ fontSize, multiline, height }), (height - 2 * inset) / (ASCENT + DESCENT)));
    const cell = (width - 2 * inset) / cells;
    for (const [index, character] of inCells(content, cells).entries()) {
      const line = writer.layout(character, context);
      lines.push({ line, left: inset + (index + 0.5) * cell - (line.width * size) / 2, baseline: height / 2 + MIDDLE * size });
    }
  } else {
    const fit = fitText({ width, height, inset, multiline, fontSize }, fieldText({ maxLength: 0, multiline }, content), (line) => writer.layout(line, context).width);
    size = fit.size;
    for (const [index, line] of fit.paragraphs.flatMap((paragraph) => layOut(paragraph, context, writer)).entries()) {
      const free = width - 2 * fit.side - line.width * size;
      // A line that is too long is seen from where it starts, whatever side the form asks for.
      const share = free > 0 ? align / 2 : line.rtl ? 1 : 0;
      lines.push({ line, left: fit.side + free * share, baseline: fit.top + (index + 0.5) * fit.lineHeight + MIDDLE * size });
    }
  }

  const used = new Map<string, PDFRef>();
  const shown = lines.flatMap(({ line, left, baseline }) => [
    setTextMatrix(1, 0, 0, 1, left, height - baseline),
    ...writer.show(line, size, ({ name, ref }) => {
      used.set(name, ref);
      return `/${name}`;
    }),
  ]);
  const paint = setFillingColor(componentsToColor(color)!);
  const stream = form.context.register(form.context.formXObject([
    concatTransformationMatrix(...turn),
    pushGraphicsState(), ...operators, popGraphicsState(),
    rectangle(inset, inset, width - 2 * inset, height - 2 * inset), clip(), endPath(),
    beginMarkedContent('Tx'), pushGraphicsState(), ...ground, beginText(), paint, ...shown, endText(), popGraphicsState(), endMarkedContent(),
  ], { BBox: box, Resources: { Font: Object.fromEntries(used) } }));
  // On one line: Preview and Safari do not show the drawing of a text, they draw it anew by this, and would not see a
  // color that has a line to itself. The text would be black on every Mac and iPhone.
  return { place, stream, style: `${paint} ${setFontAndSize(writer.base.name, sizeToRedraw({ height, multiline }, size))}` };
}

/**
 * Has the form know the font that the drawings name in their style. It is Arial, whose letters are as wide as ours. Without
 * it Preview and Safari take Helvetica, where the ones of Cyrillic and Greek are wider: the lines would be others, and in a
 * full field the last one would be missing.
 */
export function nameFont(form: PDFDict, writer: TextWriter): void {
  const name = PDFName.of(writer.base.name);
  const fonts = dictIn(dictIn(form, 'DR'), 'Font');
  if (fonts.has(name)) return;
  const letters = new TextDecoder('windows-1252').decode(Uint8Array.from({ length: 224 }, (_, index) => 32 + index));
  fonts.set(name, form.context.register(form.context.obj({
    Type: 'Font', Subtype: 'TrueType', BaseFont: 'ArialMT', Encoding: 'WinAnsiEncoding', FirstChar: 32, LastChar: 255,
    Widths: Array.from(letters, (letter) => Math.round(writer.layout(letter).width * 1000)),
    FontDescriptor: {
      Type: 'FontDescriptor', FontName: 'ArialMT', Flags: 32, FontBBox: [-665, -325, 2000, 1040], ItalicAngle: 0,
      Ascent: 1000 * ASCENT, Descent: -1000 * DESCENT, CapHeight: 716, StemV: 88,
    },
  })));
}

/** The dictionary that another one has under this name. If there is none, or something else, it gets a new one. */
function dictIn(dict: PDFDict, name: string): PDFDict {
  const said = entry(dict, name);
  if (said instanceof PDFDict) return said;
  const made = dict.context.obj({});
  dict.set(PDFName.of(name), made);
  return made;
}

/** What gives a text its direction: a letter, or a mark in place of one. */
const STRONG = /[\p{L}\u061c\u200e\u200f]/gu;
/** The mark that does the same as this letter, and is not seen. */
const markFor = (letter = '') => letter && (/\p{sc=Arab}/u.test(letter) ? '\u061c' : /[\p{sc=Hebr}\u200f]/u.test(letter) ? '\u200f' : '\u200e');

/**
 * The lines of a paragraph, each laid out as a part of it. Where a line starts, and on which side its signs and numbers
 * stand, also depends on the letters around it. They are in other lines, so marks take their place.
 */
function layOut(paragraph: string[], context: string, writer: TextWriter): Line[] {
  const strong = paragraph.map((line) => line.match(STRONG) ?? []);
  const first = markFor(strong.find(({ length }) => length > 0)?.[0]);
  let before = '';
  return paragraph.map((line, index) => {
    const after = markFor(strong.slice(index + 1).find(({ length }) => length > 0)?.[0]);
    const laidOut = writer.layout(first + before + line + after, context);
    before = markFor(strong[index]!.at(-1)) || before;
    return laidOut;
  });
}

/** How a text goes into its field. What is chosen from a menu is a line like any other. */
function layoutOf(form: PDFDict, place: PDFDict, width: number): { multiline: boolean; cells: number; align: number } {
  if (kindOf(place) !== 'text') return { multiline: false, cells: 0, align: 0 };
  const flags = count(inherited(place, 'Ff'));
  const has = (flag: AcroTextFlags) => (flags & flag) !== 0;
  const multiline = has(AcroTextFlags.Multiline);
  const limit = count(inherited(place, 'MaxLen'));
  const comb = has(AcroTextFlags.Comb) && !multiline && !has(AcroTextFlags.Password) && !has(AcroTextFlags.FileSelect);
  const sides = [inherited(place, 'Q'), entry(form, 'Q')].map(number);
  return { multiline, cells: isComb(comb, limit, width) ? limit : 0, align: sides.find((side) => side === 0 || side === 1 || side === 2) ?? 0 };
}

/** Color operators, by the number of components they take. */
const COLORS = new Map([['g', 1], ['rg', 3], ['k', 4]]);

/** The color and the size that the file asks for, in words such as `/Helv 12 Tf 0 0 1 rg`. The size is 0 if it leaves that open. */
function styleOf(form: PDFDict, place: PDFDict): { color: number[]; size: number } {
  const said = text(inherited(place, 'DA')) || text(entry(form, 'DA')) || '';
  let color = [0];
  let size = 0;
  let operands: number[] = [];
  for (const word of said.match(/\/?[^\s/]+/g) ?? []) {
    const operand = Number(word);
    if (Number.isFinite(operand)) {
      operands.push(operand);
      continue;
    }
    if (word === 'Tf' && operands.at(-1)! > 0) size = operands.at(-1)!;
    const components = COLORS.get(word);
    if (components && operands.length >= components) color = colorOf(operands.slice(-components));
    operands = [];
  }
  return { color, size };
}

/** The characters that a comb has cells for. The value of a file can have more of them than the form allows. */
function inCells(text: string, cells: number): string[] {
  let taken = 0;
  return [...text.replace(/\s|\u0085/g, ' ')].filter((character) => (taken += character.length) <= cells);
}
