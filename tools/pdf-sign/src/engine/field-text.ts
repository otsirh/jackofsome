import {
  AcroChoiceFlags, AcroTextFlags, clip, componentsToColor, concatTransformationMatrix, defaultOptionListAppearanceProvider,
  defaultTextFieldAppearanceProvider, endPath, PDFHexString, popGraphicsState, pushGraphicsState, rectangle,
  setFillingColor, setFontAndSize,
  type PDFDict, type PDFFont, type PDFOperator, type PDFOptionList, type PDFRef, type PDFTextField,
  type PDFWidgetAnnotation,
} from '@cantoo/pdf-lib';
import { colorOf, count, entry, inherited, number, text } from './entries.ts';
import { kindOf, optionsOf, type FormField } from './fields.ts';
import { frameOf } from './frame.ts';
import { wrapWide } from './scripts.ts';
import { ASCENT, askedSize, DESCENT, fieldFontSize, isComb } from './text.ts';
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
 * Draws what a field shows in one of its places, in the frame it has there.
 * Undefined if that place is not on the page. `form` is what all the fields
 * have in common. A text that the user entered is as large as on the screen.
 *
 * pdf-lib places the lines and aligns them; it measures text with our writer,
 * and the text it would have shown is swapped for what the writer shows. What
 * it has to know about the field it is told here, and not left to look for in
 * the file, where the first odd entry would stop it.
 */
export function drawValue(form: PDFDict, place: PDFDict, content: Content, isEntered: boolean, writer: TextWriter): Drawing | undefined {
  const frame = frameOf(place);
  if (!frame) return undefined;
  const { width, height, turn, box, inset, operators } = frame;
  const context = wholeText(content);
  const { multiline, comb, limit, align } = layoutOf(form, place, width);
  const { color, size: given } = styleOf(form, place);

  // Whatever the file leaves open and is not settled here, pdf-lib makes as large as there is room for.
  let size = askedSize(given, height);
  if (size === 0 && isEntered && typeof content === 'string') {
    size = fieldFontSize({ fontSize: 0, multiline, rect: { height } });
    if (!multiline) {
      size = Math.min(size, (height - 2 * inset) / (ASCENT + DESCENT));
      // The text keeps a point away from the frame, and three from the edge if the frame is thin.
      const room = width - 2 * Math.max(3, inset + 1);
      if (!comb) size = Math.min(size, (size * room) / Math.max(1, writer.layout(context).width * size));
      size = Math.max(4, size);
    }
  }
  let style = `${setFillingColor(componentsToColor(color)!)} ${setFontAndSize(writer.base.name, size)}`;

  const lines: Line[] = [];
  const font = {
    name: writer.base.name,
    heightAtSize: writer.base.heightAtSize.bind(writer.base),
    widthOfTextAtSize: (line: string, at: number) => writer.layout(line, context).width * at,
    // Stands for the line until the operators are rewritten below.
    encodeText: (line: string) => PDFHexString.of((lines.push(writer.layout(line, context)) - 1).toString(16).padStart(8, '0')),
  } as unknown as PDFFont;
  // A field that is upright, and has only empty room where the frame goes.
  const plain = {
    getRectangle: () => ({ x: 0, y: 0, width, height }),
    getBorderStyle: () => ({ getWidth: () => inset }),
    getAppearanceCharacteristics: () => undefined,
    getDefaultAppearance: () => style,
    // pdf-lib gives the color a line to itself. Preview and Safari would not see it there, and they do not show
    // the drawing of a text: they draw it anew by this style. So it would be black on every Mac and iPhone.
    setDefaultAppearance: (settled: string) => {
      style = settled.replace('\n', ' ');
    },
  } as unknown as PDFWidgetAnnotation;

  let drawn: PDFOperator[];
  if (typeof content === 'string') {
    const fits = (line: string) => writer.layout(line, context).width * size < width - (inset + 1) * 2;
    const shown = multiline ? wrapWide(content, fits) : comb ? fitCells(content, limit) : content;
    const field = {
      acroField: plain, getText: () => shown, isMultiline: () => multiline, isCombed: () => comb, getMaxLength: () => limit, getAlignment: () => align,
    } as unknown as PDFTextField;
    drawn = defaultTextFieldAppearanceProvider(field, plain, font) as PDFOperator[];
  } else {
    const field = {
      acroField: plain, getOptions: () => content.options, getSelected: () => content.chosen, isSorted: () => false,
    } as unknown as PDFOptionList;
    drawn = defaultOptionListAppearanceProvider(field, plain, font) as PDFOperator[];
  }

  // pdf-lib names this one whether or not a letter of it is shown.
  const used = new Map([[writer.base.name, writer.base.ref]]);
  let at = 0;
  const rewritten = drawn.flatMap((operator) => {
    const code = operator.toString();
    // pdf-lib cuts the text a little inside the frame, and with it the tails of the letters in a low field.
    if (code === 'W') return [];
    const setFont = /^\/\S+ (\S+) Tf$/.exec(code);
    if (setFont) at = Number(setFont[1]);
    const shown = /^<([0-9a-f]{8})> Tj$/.exec(code);
    if (!shown) return [operator];
    return writer.show(lines[Number.parseInt(shown[1]!, 16)]!, at, ({ name, ref }) => {
      used.set(name, ref);
      return `/${name}`;
    });
  });

  const stream = form.context.register(form.context.formXObject([
    concatTransformationMatrix(...turn),
    pushGraphicsState(), ...operators, popGraphicsState(),
    rectangle(inset, inset, width - 2 * inset, height - 2 * inset), clip(), endPath(),
    ...rewritten,
  ], { BBox: box, Resources: { Font: Object.fromEntries(used) } }));
  return { place, stream, style };
}

/** How a text goes into its field. What is chosen from a menu is a line like any other. */
function layoutOf(form: PDFDict, place: PDFDict, width: number): { multiline: boolean; comb: boolean; limit: number; align: number } {
  if (kindOf(place) !== 'text') return { multiline: false, comb: false, limit: 0, align: 0 };
  const flags = count(inherited(place, 'Ff'));
  const has = (flag: AcroTextFlags) => (flags & flag) !== 0;
  const multiline = has(AcroTextFlags.Multiline);
  const limit = count(inherited(place, 'MaxLen'));
  const comb = has(AcroTextFlags.Comb) && !multiline && !has(AcroTextFlags.Password) && !has(AcroTextFlags.FileSelect);
  const sides = [inherited(place, 'Q'), entry(form, 'Q')].map(number);
  return { multiline, comb: isComb(comb, limit, width), limit, align: sides.find((side) => side === 0 || side === 1 || side === 2) ?? 0 };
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

/**
 * A comb has a cell for each character the field allows, and pdf-lib refuses
 * to draw a value that needs more. A file can come with one; the cells then
 * show what fits. pdf-lib counts a tab as four characters, so it becomes one.
 */
function fitCells(text: string, cells: number): string {
  let fit = '';
  for (const character of text.replace(/[\t\u0085\u2028\u2029]/g, ' ')) {
    if (fit.length + character.length > cells) break;
    fit += character;
  }
  return fit;
}
