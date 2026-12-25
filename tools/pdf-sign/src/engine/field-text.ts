import {
  clip, concatTransformationMatrix, defaultDropdownAppearanceProvider, defaultOptionListAppearanceProvider,
  defaultTextFieldAppearanceProvider, endPath, PDFDict, PDFDropdown, PDFHexString, PDFName, PDFStream, PDFTextField,
  popGraphicsState, pushGraphicsState, rectangle,
  type PDFFont, type PDFOperator, type PDFOptionList, type PDFWidgetAnnotation,
} from '@cantoo/pdf-lib';
import { frameOf } from './frame.ts';
import { wrapWide } from './scripts.ts';
import type { Line, TextWriter } from './writer.ts';

/**
 * Draws the current value of a field in its frame. pdf-lib places the lines
 * and aligns them; it measures text with our writer, and the text it would
 * have shown is swapped for what the writer shows.
 */
export async function updateFieldAppearances(field: PDFTextField | PDFDropdown | PDFOptionList, writer: TextWriter): Promise<void> {
  const context = field instanceof PDFTextField ? (field.getText() ?? '')
    : (field instanceof PDFDropdown ? field.getSelected() : field.getOptions()).join('\n');
  // Text that was already in the file may have characters we cannot draw. It is not ours to reject.
  await writer.prepare([context]);

  const lines: Line[] = [];
  const used = new Map<string, PDFFont>();
  const font = {
    name: writer.base.name,
    heightAtSize: writer.base.heightAtSize.bind(writer.base),
    widthOfTextAtSize: (text: string, size: number) => writer.layout(text, context).width * size,
    // Stands for the line until the operators are rewritten below.
    encodeText: (text: string) => PDFHexString.of((lines.push(writer.layout(text, context)) - 1).toString(16).padStart(8, '0')),
  } as unknown as PDFFont;

  const rewrite = (operators: PDFOperator[]) => {
    let size = 0;
    return operators.flatMap((operator) => {
      const code = operator.toString();
      // pdf-lib cuts the text a little inside the frame, and with it the tails of the letters in a low field.
      if (code === 'W') return [];
      const setFont = /^\/\S+ (\S+) Tf$/.exec(code);
      if (setFont) size = Number(setFont[1]);
      const shown = /^<([0-9a-f]{8})> Tj$/.exec(code);
      if (!shown) return [operator];
      return writer.show(lines[Number.parseInt(shown[1]!, 16)]!, size, (needed) => {
        used.set(needed.name, needed);
        return `/${needed.name}`;
      });
    });
  };

  /** Has pdf-lib fill in a field that is upright and has only empty room where the frame goes, and puts that in the frame. */
  const framed = (widget: PDFWidgetAnnotation, fill: (plain: PDFWidgetAnnotation, room: number) => unknown): PDFOperator[] => {
    const { width, height, turn, inset, operators } = frameOf(widget);
    const plain = Object.create(widget, {
      getRectangle: { value: () => ({ x: 0, y: 0, width, height }) },
      getBorderStyle: { value: () => ({ getWidth: () => inset }) },
      getAppearanceCharacteristics: { value: () => undefined },
    }) as PDFWidgetAnnotation;
    return [
      concatTransformationMatrix(...turn),
      pushGraphicsState(), ...operators, popGraphicsState(),
      rectangle(inset, inset, width - 2 * inset, height - 2 * inset), clip(), endPath(),
      ...rewrite(fill(plain, width - (inset + 1) * 2) as PDFOperator[]),
    ];
  };

  if (field instanceof PDFTextField) {
    field.updateAppearances(writer.base, (own, widget) => framed(widget, (plain, room) => {
      let source = own;
      const size = Number(/([\d.]+)\s+Tf/.exec(widget.getDefaultAppearance() ?? own.acroField.getDefaultAppearance() ?? '')?.[1]);
      const draw = (text: string) => {
        source = Object.create(own, { getText: { value: () => text } }) as PDFTextField;
      };
      if (own.isMultiline() && size > 0) draw(wrapWide(context, (line) => writer.layout(line, context).width * size < room));
      else if (own.isCombed()) draw(fitCells(context, own.getMaxLength() ?? 0));
      return defaultTextFieldAppearanceProvider(source, plain, font);
    }));
  } else if (field instanceof PDFDropdown) {
    field.updateAppearances(writer.base, (own, widget) => framed(widget, (plain) => defaultDropdownAppearanceProvider(own, plain, font)));
  } else {
    field.updateAppearances(writer.base, (own, widget) => framed(widget, (plain) => defaultOptionListAppearanceProvider(own, plain, font)));
  }

  // pdf-lib lists only the font it was given.
  for (const widget of field.acroField.getWidgets()) {
    const stream = widget.getAppearances()?.normal;
    if (!(stream instanceof PDFStream)) continue;
    const fonts = stream.dict.lookup(PDFName.of('Resources'), PDFDict).lookup(PDFName.of('Font'), PDFDict);
    for (const [name, { ref }] of used) fonts.set(PDFName.of(name), ref);
  }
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
