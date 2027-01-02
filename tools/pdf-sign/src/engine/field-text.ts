import {
  AcroChoiceFlags, AcroTextFlags, beginMarkedContent, beginText, clip, componentsToColor, concatTransformationMatrix, endMarkedContent,
  endPath, endText, fill, PDFDict, PDFName, PDFOperator, PDFRawStream, popGraphicsState, pushGraphicsState, rectangle, setFillingColor,
  setFillingRgbColor, setFontAndSize, setTextMatrix,
  type PDFRef,
} from '@cantoo/pdf-lib';
import { steer } from '@jackofsome/kit';
import { inCells } from './cells.ts';
import { fieldText } from './characters.ts';
import { entry, inherited, number, numbers } from './entries.ts';
import { cellsOf, flagsOf, kindOf, optionsOf, styleOf, type FormField } from './fields.ts';
import { draw, frameOf, placeOf, type Frame } from './frame.ts';
import { withoutLetters } from './lower.ts';
import { ASCENT, BASELINE, DESCENT, fieldFontSize, fitText, LINE_HEIGHT, MIDDLE, sizeInCells, sizeToRedraw } from './text.ts';
import { heldOption } from './read.ts';
import type { Matrix } from './types.ts';
import type { Line, TextWriter } from './writer.ts';

/** What a field shows: a line or lines of text, or all that a list has to choose from, each with whether it is chosen. */
type Content = string | { label: string; isChosen: boolean }[];

/** What one of the places of a field shows when it holds this value: a text, or any number of options. */
export function contentFor({ kind }: FormField, place: PDFDict, value: string[], isTyped = false): Content {
  if (kind === 'text') return value[0] ?? '';
  const options = optionsOf(place);
  const held = value.map((text) => heldOption(options, text) ?? { value: text, label: text });
  // One that somebody can write in is a single line in all of its places, as on the screen.
  if (isTyped || flagsOf(place) & AcroChoiceFlags.Combo) return held[0]?.label ?? '';
  // Two can have the same name, so it is not the name that says which one is chosen. What is none of them comes first, as on the screen.
  const all = [...held.filter((option) => !options.includes(option)), ...options];
  // Two can also stand for the same. Where only one can be chosen, that is the first of them.
  const isOneOfMany = (flagsOf(place) & AcroChoiceFlags.MultiSelect) === 0;
  return all.map((option) => ({
    label: fieldText(ON_ONE_LINE, option.label),
    isChosen: held.some(({ value }) => value === option.value) && (!isOneOfMany || held.includes(option)),
  }));
}

const ON_ONE_LINE = { maxLength: 0, multiline: false };

/** All the text of it. */
export const wholeText = (content: Content): string => (typeof content === 'string' ? content : content.map(({ label }) => label).join('\n'));

export interface Drawing {
  place: PDFDict;
  /** It is in the file, but no field shows it yet. */
  stream: PDFRef;
  /** The color, the font and the size of the text, the way a field gives them. */
  style: string;
  /** The size that the form asks for, and the one in that style. */
  sizes: [asked: number, given: number];
}

/** What a field shows in one of its places: the lines of it, and what draws them. */
export interface LaidOut {
  place: PDFDict;
  lines: Line[];
  /** There is nothing to be seen in it: no text, or only empty lines at its beginning and no room for the next one. */
  isBlank: boolean;
  draw: () => Drawing;
}

/**
 * Lays out what a field shows in one of its places, in the frame it has there. Undefined if that place is not on the page.
 * `form` is what all the fields have in common.
 */
export function layOut(form: PDFDict, place: PDFDict, content: Content, writer: TextWriter): LaidOut | undefined {
  const frame = frameOf(place);
  if (!frame) return undefined;
  const { width, height, turn, box, inset, operators } = frame;
  const { multiline, cells, align } = layoutOf(form, place, width);
  const { color, size: fontSize } = styleOf(form, place);
  const context = wholeText(content);
  /** The size, and then the lines: how far each starts from the left, and how far its letters stand from the top. */
  let size: number;
  const lines: { text: string; line: Line; left: number; baseline: number }[] = [];
  /** The size for those who draw the text anew, if it is another one. */
  let redrawn: number | undefined;
  /** What is behind the text. */
  const ground: PDFOperator[] = [];

  if (typeof content !== 'string') {
    size = fieldFontSize({ fontSize, multiline: true, height });
    const row = LINE_HEIGHT * size;
    const rows = Math.max(1, Math.floor((height - 2 * inset) / row));
    const at = content.findIndex(({ isChosen }) => isChosen);
    // Only a part of a long list is seen. It has to be the one with what is chosen.
    const first = at < rows ? 0 : Math.min(at, content.length - rows);
    for (const [index, { label, isChosen }] of content.slice(first).entries()) {
      const top = inset + index * row;
      if (top >= height) break;
      if (isChosen) ground.push(setFillingRgbColor(0.6, 0.757, 0.855), rectangle(inset, height - top - row, width - 2 * inset, row), fill());
      lines.push({ text: label, line: writer.layout(label, context), left: inset + 2, baseline: top + BASELINE * size });
    }
  } else if (cells > 0) {
    // Each letter has a cell, so there is nothing that could be too long.
    const letters = inCells(content, cells, align).map(({ text, cell }) => ({ text, cell, line: writer.layout(text, context) }));
    size = sizeInCells({ height, inset, fontSize }, width / cells, letters.map(({ line }) => ({ width: line.width, ...writer.reach(line) })));
    // As everywhere but in Chrome, the cells share out all of the field, and the frame lies on the first one and the last one.
    for (const { text, line, cell } of letters) {
      lines.push({ text, line, left: ((cell + 0.5) * width) / cells - (line.width * size) / 2, baseline: height / 2 + MIDDLE * size });
    }
  } else {
    const laidOut = (line: string) => writer.layout(line, context);
    const room = { width, height, inset, multiline, fontSize };
    const typed = fieldText({ maxLength: 0, multiline }, content);
    /** Each line once: most of them are asked for again in another size, or for Preview. */
    const widths = new Map<string, number>();
    const measure = (line: string) => {
      const width = widths.get(line) ?? laidOut(line).width;
      widths.set(line, width);
      return width;
    };
    const fit = fitText(room, typed, measure, (line) => writer.reach(laidOut(line)));
    size = fit.size;
    redrawn = sizeToRedraw(room, typed, fit, measure);
    for (const [index, text] of fit.paragraphs.flatMap(steer).entries()) {
      const line = laidOut(text);
      const free = width - 2 * fit.side - line.width * size;
      // A line that is too long is seen from where it starts, whatever side the form asks for.
      const share = free > 0 ? align / 2 : line.rtl ? 1 : 0;
      lines.push({ text, line, left: fit.side + free * share, baseline: fit.top + (index + 0.5) * fit.lineHeight + MIDDLE * size });
    }
  }

  return {
    place,
    lines: lines.map(({ line }) => line),
    isBlank: !lines.some(({ text }) => /\S/.test(text)),
    draw() {
      const used = new Map<string, PDFRef>();
      const shown = lines.flatMap(({ line, left, baseline }) => [
        setTextMatrix(1, 0, 0, 1, left, height - baseline),
        ...writer.show(line, size, ({ name, ref }) => {
          used.set(name, ref);
          return `/${name}`;
        }),
      ]);
      const paint = setFillingColor(componentsToColor(color)!);
      const kept = cells > 0 ? keptOf(place, box) : undefined;
      const resources = kept?.resources ?? form.context.obj({});
      // A letter in a cell has room there, and is not cut where it comes close to the frame.
      const side = cells > 0 ? 0 : inset;
      resources.set(PDFName.of('Font'), form.context.obj(Object.fromEntries(used)));
      const stream = draw(form.context, [
        ...(kept?.operators ?? []),
        concatTransformationMatrix(...turn),
        pushGraphicsState(), ...(kept ? [] : operators), popGraphicsState(),
        rectangle(side, inset, width - 2 * side, height - 2 * inset), clip(), endPath(),
        beginMarkedContent('Tx'), pushGraphicsState(), ...ground, beginText(), paint, ...shown, endText(), popGraphicsState(), endMarkedContent(),
      ], { BBox: box, Resources: resources });
      // On one line: Preview and Safari do not show the drawing of a text, they draw it anew by this, and would not see a
      // color that has a line to itself. The text would be black on every Mac and iPhone.
      const given = redrawn ?? size;
      return { place, stream, style: `${paint} ${setFontAndSize(writer.base.name, given)}`, sizes: [fontSize, given] };
    },
  };
}

/**
 * What a field shows besides its letters, and what that is drawn with. The lines between its cells are only there, and each
 * program draws others. Undefined if there is nothing that could be kept.
 */
function keptOf(place: PDFDict, [, , across, up]: Frame['box']): { operators: PDFOperator[]; resources: PDFDict } | undefined {
  const drawing = entry(entry(place, 'AP'), 'N');
  const fit = placeOf(drawing, across, up);
  const content = fit && drawing instanceof PDFRawStream ? withoutLetters(drawing) : undefined;
  if (!fit || !content) return undefined;
  const { dict } = drawing as PDFRawStream;
  const [left, bottom, right, top] = numbers(entry(dict, 'BBox')) as [number, number, number, number];
  const matrix = numbers(entry(dict, 'Matrix'));
  const resources = entry(dict, 'Resources');
  return {
    operators: [
      pushGraphicsState(), concatTransformationMatrix(...fit), ...(matrix.length === 6 ? [concatTransformationMatrix(...matrix as Matrix)] : []),
      rectangle(left, bottom, right - left, top - bottom), clip(), endPath(),
      // To the library a command is a word like any other. So all of them together can be one.
      PDFOperator.of(Array.from(content, (byte) => String.fromCharCode(byte)).join('') as Parameters<typeof PDFOperator.of>[0]),
      popGraphicsState(),
    ],
    resources: resources instanceof PDFDict ? resources.clone() : dict.context.obj({}),
  };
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

/** How a text goes into its field. What is chosen from a menu is a line like any other. */
function layoutOf(form: PDFDict, place: PDFDict, width: number): { multiline: boolean; cells: number; align: number } {
  if (kindOf(place) !== 'text') return { multiline: false, cells: 0, align: 0 };
  const sides = [inherited(place, 'Q'), entry(form, 'Q')].map(number);
  return {
    multiline: (flagsOf(place) & AcroTextFlags.Multiline) !== 0,
    cells: cellsOf(place, width),
    align: sides.find((side) => side === 0 || side === 1 || side === 2) ?? 0,
  };
}
