import {
  defaultDropdownAppearanceProvider, defaultOptionListAppearanceProvider, defaultTextFieldAppearanceProvider,
  PDFDict, PDFDropdown, PDFHexString, PDFName, PDFStream, PDFTextField,
  type PDFFont, type PDFOperator, type PDFOptionList,
} from '@cantoo/pdf-lib';
import { wrapWide } from './scripts.ts';
import type { Line, TextWriter } from './writer.ts';

/**
 * Draws the current value of a field. pdf-lib places the lines, and does the
 * border, clipping and alignment; it measures text with our writer, and the
 * text it would have shown is swapped for what the writer shows.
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

  if (field instanceof PDFTextField) {
    field.updateAppearances(writer.base, (own, widget) => {
      let source = own;
      const size = Number(/([\d.]+)\s+Tf/.exec(widget.getDefaultAppearance() ?? own.acroField.getDefaultAppearance() ?? '')?.[1]);
      if (own.isMultiline() && size > 0) {
        const { width, height } = widget.getRectangle();
        const turned = (widget.getAppearanceCharacteristics()?.getRotation() ?? 0) % 180 !== 0;
        const room = (turned ? height : width) - ((widget.getBorderStyle()?.getWidth() ?? 0) + 1) * 2;
        const text = wrapWide(context, (line) => writer.layout(line, context).width * size < room);
        source = Object.create(own, { getText: { value: () => text } }) as PDFTextField;
      }
      return rewrite(defaultTextFieldAppearanceProvider(source, widget, font) as PDFOperator[]);
    });
  } else if (field instanceof PDFDropdown) {
    field.updateAppearances(writer.base, (own, widget) => rewrite(defaultDropdownAppearanceProvider(own, widget, font) as PDFOperator[]));
  } else {
    field.updateAppearances(writer.base, (own, widget) => rewrite(defaultOptionListAppearanceProvider(own, widget, font) as PDFOperator[]));
  }

  // pdf-lib lists only the font it was given.
  for (const widget of field.acroField.getWidgets()) {
    const stream = widget.getAppearances()?.normal;
    if (!(stream instanceof PDFStream)) continue;
    const fonts = stream.dict.lookup(PDFName.of('Resources'), PDFDict).lookup(PDFName.of('Font'), PDFDict);
    for (const [name, { ref }] of used) fonts.set(PDFName.of(name), ref);
  }
}
