import { AnnotationMode, OPS, type PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import '../../../packages/pdf/test/ownWorker.ts';
import { vi } from 'vitest';
import { rawPdf, stream, type RawOptions } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { exportPdf } from '../src/engine/export.ts';
import { multiply, pointIn } from '../src/engine/geometry.ts';
import { openPdf, type OpenedPdf } from '../src/engine/open.ts';
import type { ButtonWidget, FieldValues, Matrix, Widget } from '../src/engine/types.ts';
import { loadFont } from './font-files.ts';

vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });

const FONT = '/Resources << /Font << /Helv 5 0 R >> >>';
/**
 * What the fields of a made-up form can ask for: drawings with old letters in them, a box that is on and one that is off, a long text, and
 * one that cannot be unpacked. 99 is nothing.
 */
const SHARED = {
  5: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  7: stream('0.5 g 0 0 2 2 re f /Tx BMC q BT 0 g /Helv 9 Tf 4 5 Td (OLDLETTERS) Tj ET Q EMC', `/Type /XObject /Subtype /Form /BBox [0 0 100 20] ${FONT}`),
  8: stream('BT 0 g /Helv 9 Tf 4 5 Td (OLDLETTERS) Tj ET', `/Type /XObject /Subtype /Form ${FONT}`),
  9: stream('/Tx BMC BT 0 g /Helv 9 Tf 4 5 Td (OLDLETTERS) Tj ET EMC', `/Type /XObject /Subtype /Form /BBox [0 0 100 20] /Matrix [0 1 -1 0 20 0] ${FONT}`),
  10: stream('1 0 0 rg 2 2 10 10 re f', '/Type /XObject /Subtype /Form /BBox [0 0 14 14]'),
  11: stream('0 0 1 RG 1 1 12 12 re S', '/Type /XObject /Subtype /Form /BBox [0 0 14 14]'),
  12: stream('0 1 0 rg 2 2 10 10 re f', '/Type /XObject /Subtype /Form /BBox [0 0 14 14]'),
  13: stream('A long text'),
  14: stream('', '/Type /XObject /Subtype /Form /BBox [0 0 100 20]'),
  15: stream('not packed', '/Filter /FlateDecode'),
};

interface FormOptions extends Pick<RawOptions, 'lock'> {
  /** More of the form and of the page. */
  form?: string;
  page?: string;
  box?: [left: number, bottom: number, right: number, top: number];
  /** Which objects the form lists, and which the page. Without these, all that have no parent, and all that have a place. */
  listed?: number[];
  onPage?: number[];
}

/** A file of one page with these objects as its form. Their numbers begin at 20. */
export function formFile(objects: Record<number, string>, { form = '', page = '', box = [0, 0, 280, 420], lock, ...which }: FormOptions = {}): File {
  const having = (isIt: (source: string) => boolean) => Object.keys(objects).map(Number).filter((id) => isIt(objects[id]!));
  const refs = (ids: number[]) => ids.map((id) => `${id} 0 R`).join(' ');
  const { bytes } = rawPdf('form.pdf', {
    1: `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [${refs(which.listed ?? having((source) => !source.includes('/Parent')))}] /DR << /Font << /Helv 5 0 R >> >> ${form} >> >>`,
    2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    3: `<< /Type /Page /Parent 2 0 R /MediaBox [${box.join(' ')}] ${page} /Contents 4 0 R ${FONT} /Annots [${refs(which.onPage ?? having((source) => source.includes('/Rect')))}] >>`,
    4: stream(`BT /Helv 7 Tf 20 ${box[1] + 94} Td (PRINTED) Tj ET`),
    ...SHARED,
    ...objects,
  }, lock ? { lock } : {});
  return new File([new Uint8Array(bytes)], 'form.pdf');
}

export const reopen = (bytes: Uint8Array) => openPdf(new File([new Uint8Array(bytes)], 'filled.pdf'));
export const isButton = (widget: Widget): widget is ButtonWidget => widget.kind === 'checkbox' || widget.kind === 'radio';
export const numberOf = ({ id }: Widget) => Number.parseInt(id, 10);

export const fill = async (pdf: OpenedPdf, changes: FieldValues) => exportPdf({ ...pdf, changes, items: [], loadFont, lang: 'en' });

/** A line of text as pdf.js draws it in a field. Measured from the top left of the field, the way it is read, as on the screen. */
export interface Written { text: string; left: number; right: number; baseline: number; size: number }
export interface Look { lines: Written[]; colors: Set<string>; chosen: number }

/** A place on the page, in the field as the box on the screen stands on it. */
function inBox({ rect, turn }: Widget, unit: number, [x, y]: readonly [number, number]): [number, number] {
  const [right, below] = [rect.x + rect.width - x, rect.y + rect.height - y];
  const [across, down] = { 0: [x - rect.x, y - rect.y], 90: [y - rect.y, right], 180: [right, below], 270: [below, x - rect.x] }[turn]!;
  return [across! / unit, down! / unit];
}

/** What each field of a page shows. */
export async function looksOf(page: PDFPageProxy, widgets: Widget[]): Promise<Map<string, Look>> {
  const { fnArray, argsArray } = await page.getOperatorList({ annotationMode: AnnotationMode.ENABLE });
  const view = page.getViewport({ scale: 1 }).transform as Matrix;
  const looks = new Map<string, Look>();
  let [widget, look]: [Widget | undefined, Look | undefined] = [undefined, undefined];
  let [matrix, text, color, size, x]: [Matrix, Matrix, string, number, number] = [view, view, '#000000', 0, 0];
  const kept: [Matrix, string][] = [];
  for (const [index, command] of fnArray.entries()) {
    const args = argsArray[index] as unknown[];
    if (command === OPS.beginAnnotation) {
      widget = widgets.find(({ id }) => id === args[0]);
      look = widget && { lines: [], colors: new Set(), chosen: 0 };
      if (widget) looks.set(widget.id, look!);
      [matrix, color] = [multiply(multiply(view, args[2] as Matrix), args[3] as Matrix), '#000000'];
    }
    if (command === OPS.save || command === OPS.paintFormXObjectBegin) kept.push([matrix, color]);
    if (command === OPS.restore || command === OPS.paintFormXObjectEnd) [matrix, color] = kept.pop() ?? [matrix, color];
    if (command === OPS.transform) matrix = multiply(matrix, args as Matrix);
    if (command === OPS.paintFormXObjectBegin && args[0]) matrix = multiply(matrix, Array.from(args[0] as Matrix) as Matrix);
    if (command === OPS.setTextMatrix) [text, x] = [Array.from(args[0] as Matrix) as Matrix, 0];
    if (command === OPS.beginText) [text, x] = [[1, 0, 0, 1, 0, 0], 0];
    if (command === OPS.moveText) [text, x] = [multiply(text, [1, 0, 0, 1, ...args as [number, number]]), 0];
    if (command === OPS.setFont) size = args[1] as number;
    if (command === OPS.setFillRGBColor) color = args[0] as string;
    if (command === OPS.constructPath && color === '#99c1da' && look) look.chosen++;
    if (command !== OPS.showText || !widget || !look) continue;
    const unit = 'unit' in widget ? widget.unit : page.userUnit;
    const at = (across: number, up = 0) => inBox(widget!, unit, pointIn(multiply(matrix, text), across, up) as [number, number]);
    const isNew = x === 0;
    const [from] = [at(x)];
    let letters = '';
    for (const one of args[0] as (number | { width: number; unicode: string })[]) {
      x += ((typeof one === 'number' ? -one : one.width) * size) / 1000;
      if (typeof one !== 'number') letters += one.unicode;
    }
    const [[right, baseline], [, top]] = [at(x), at(0, size)];
    if (letters.trim()) look.colors.add(color);
    const last = look.lines.at(-1);
    if (last && !isNew) Object.assign(last, { text: last.text + letters, right });
    else look.lines.push({ text: letters, left: from[0], right, baseline, size: baseline - top });
  }
  return looks;
}

