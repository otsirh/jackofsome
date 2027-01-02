import {
  clip, componentsToColor, degrees, drawEllipse, drawLine, drawRectangle, endPath, lineTo, moveTo, PDFArray, PDFDict, PDFName,
  PDFRawStream, PDFStream, popGraphicsState, pushGraphicsState,
  type Color, type PDFContext, type PDFObject, type PDFOperator, type PDFRef,
} from '@cantoo/pdf-lib';
import { colorOf, entry, inRange, number, numbers, sizeOf, text } from './entries.ts';
import { cellsOf } from './fields.ts';
import type { Matrix } from './types.ts';

/**
 * A field without its text or its mark. It is measured the way it is read, which is on its side if
 * the file turns it, and `turn` puts what is drawn in these measures in its place.
 */
export interface Frame {
  width: number;
  height: number;
  turn: Matrix;
  /** The box that it fills on the page: as wide and as high as it is there, before it is turned. */
  box: [left: number, bottom: number, right: number, top: number];
  /** What the frame takes from the field on each side, also if it has no color to be seen in. */
  inset: number;
  /** Whether it is a circle, as around a radio button whose mark is a dot. */
  round: boolean;
  /** Draw the background and the frame, with the lines between its cells. */
  operators: PDFOperator[];
}

/**
 * The frame that a file describes for a field, drawn as readers draw it when the field has no
 * drawing of its own. pdf-lib has only the plain style, and draws none if the width is not there.
 * Whether there are lines between its cells, the file does not say. Chrome draws them then, but
 * only in the two plain styles. If the field has a drawing, that one shows whether it has any.
 * Undefined for a field that has no place on its page, where no reader shows anything.
 */
export function frameOf(widget: PDFDict, isRadio = false): Frame | undefined {
  const size = sizeOf(widget);
  if (!size) return undefined;
  const [across, up] = size;
  const look = entry(widget, 'MK');
  const background = components(entry(look, 'BG'));
  const line = components(entry(look, 'BC'));
  // That is where a field says how it is turned. Where it has none of this, pdf.js goes by what a note says in its place.
  const angle = number(look instanceof PDFDict ? entry(look, 'R') : entry(widget, 'Rotate')) ?? 0;
  const mark = text(entry(look, 'CA')) || 'l';
  const round = isRadio && mark.startsWith('l');

  // Only whole quarters are allowed, and a field that says anything else is not turned.
  const turn = ({
    90: [0, 1, -1, 0, across, 0],
    180: [-1, 0, 0, -1, across, up],
    270: [0, -1, 1, 0, 0, up],
  } as Record<number, Matrix>)[((angle % 360) + 360) % 360] ?? [1, 0, 0, 1, 0, 0];
  const [width, height] = turn[0] === 0 ? [up, across] : [across, up];

  // By the standard a frame is 1 wide if the file does not say, and one without a color is not seen.
  let thickness = line ? 1 : 0;
  let style = '';
  let dashes: number[] | undefined;
  const said = entry(widget, 'BS');
  const older = entry(widget, 'Border');
  // One of another kind counts as said too, as it does in pdf.js.
  if (widget.has(PDFName.of('BS'))) {
    const name = entry(said, 'S');
    if (name instanceof PDFName) style = name.decodeText();
    thickness = number(entry(said, 'W')) ?? 1;
    if (style === 'D') dashes = dashesIn(entry(said, 'D')) ?? [3];
  } else if (older instanceof PDFArray) {
    thickness = number(older.lookup(2)) ?? 0;
    dashes = dashesIn(older.lookup(3));
  }
  // The two styles that look raised and sunken have a shaded band inside the line, as wide as it.
  const shades = style === 'B' ? [[1], darker(background ?? [1])] : style === 'I' ? [[0.5], [0.75]] : undefined;
  const bands = shades ? 2 : 1;
  const middle = Math.min(width, height) / 2;
  // Readers take 1 instead of a width that would leave nothing of the field.
  if (thickness * bands >= middle) thickness = 1;
  // pdf.js does not tell a frame of no width from one that does not say any. So if it has a color, the screen leaves room for it.
  const inset = Math.max(0, thickness || (line ? 1 : 0)) * bands;
  thickness = Math.max(0, thickness);

  const outline = (inset: number, paint: { color?: Color; borderColor?: Color; borderDashArray?: number[] }) => {
    const how = { color: undefined, borderColor: undefined, borderWidth: thickness, ...paint };
    const [x, y, none] = [width / 2, height / 2, degrees(0)];
    return round
      ? drawEllipse({ x, y, xScale: middle - inset, yScale: middle - inset, ...how })
      : drawRectangle({ x: inset, y: inset, width: width - 2 * inset, height: height - 2 * inset, rotate: none, xSkew: none, ySkew: none, ...how });
  };
  const operators = background ? outline(0, { color: componentsToColor(background) }) : [];
  if (thickness > 0 && line) {
    const color = componentsToColor(line)!;
    const y = thickness / 2;
    operators.push(...(style === 'U' && !round
      ? drawLine({ start: { x: 0, y }, end: { x: width, y }, thickness, color })
      : outline(y, { borderColor: color, borderDashArray: dashes })));
    const cells = shades || style === 'U' || entry(entry(widget, 'AP'), 'N') ? 0 : cellsOf(widget, width);
    for (let index = 1; index < cells; index++) {
      const x = thickness + (index * (width - 2 * thickness)) / cells;
      operators.push(...drawLine({ start: { x, y: thickness }, end: { x, y: height - thickness }, thickness, color, dashArray: dashes }));
    }
  }
  if (thickness > 0 && shades) {
    // The light comes from the top left: the band has one shade there, and the other one across.
    for (const [index, corner] of [lineTo(0, height), lineTo(width, 0)].entries()) {
      operators.push(
        pushGraphicsState(),
        moveTo(0, 0), lineTo(middle, middle), lineTo(width - middle, height - middle), lineTo(width, height), corner, clip(), endPath(),
        ...outline(thickness * 1.5, { borderColor: componentsToColor(shades[index]) }),
        popGraphicsState(),
      );
    }
  }
  return { width, height, turn, box: [0, 0, across, up], inset, round, operators };
}

/** A new drawing in the file. It can be read like those that came with it: what is under a signature has to be found there. */
export function draw(context: PDFContext, ...what: Parameters<PDFContext['formXObject']>): PDFRef {
  const drawing = context.formXObject(...what);
  return context.register(PDFRawStream.of(drawing.dict, drawing.getContents()));
}

/**
 * A copy of the look of a field or a note, for another drawing to draw it. There it has to say what it is, which goes without
 * saying before. There it would count as well if it says that it is on a layer, or a group that has nothing to do with the
 * colors around it. And what it asks for but does not have, readers would take from there.
 */
export function toDraw({ dict, contents }: PDFRawStream): PDFRawStream {
  const copy = PDFRawStream.of(dict.clone(), contents);
  copy.dict.set(PDFName.of('Type'), PDFName.of('XObject'));
  copy.dict.set(PDFName.of('Subtype'), PDFName.of('Form'));
  if (!(entry(dict, 'Resources') instanceof PDFDict)) copy.dict.set(PDFName.of('Resources'), dict.context.obj({}));
  for (const key of ['OC', 'Group']) copy.dict.delete(PDFName.of(key));
  return copy;
}

/**
 * What puts a drawing in its place in a field of this size, the way readers do it: its box, turned
 * by its matrix, is made to fill the field. Undefined if there is no drawing, or none that shows.
 */
export function placeOf(drawing: PDFObject | undefined, width: number, height: number): Matrix | undefined {
  if (!(drawing instanceof PDFStream)) return undefined;
  const [left = 0, bottom = 0, right = 0, top = 0] = numbers(entry(drawing.dict, 'BBox'));
  const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = numbers(entry(drawing.dict, 'Matrix'));
  const corners = [[left, bottom], [right, bottom], [left, top], [right, top]] as const;
  const xs = corners.map(([x, y]) => a * x + c * y + e);
  const ys = corners.map(([x, y]) => b * x + d * y + f);
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  const [across, up] = [width / (Math.max(...xs) - x), height / (Math.max(...ys) - y)];
  return Number.isFinite(across) && Number.isFinite(up) ? [across, 0, 0, up, -x * across, -y * up] : undefined;
}

/** A color the way PDF writes it: a number for gray, three for light or four for ink. Any other count is no color. */
function components(list: PDFObject | undefined): number[] | undefined {
  const values = colorOf(numbers(list));
  return componentsToColor(values) && values;
}

/** A quarter darker: with less of every light, or with more of the black ink. */
function darker(color: number[]): number[] {
  return color.map((component, index) => (color.length < 4 ? component - 0.25 : index < 3 ? component : component + 0.25)).map(inRange);
}

/** The lengths of dashes and of the gaps between them. A line cannot be drawn with less than nothing, nor with nothing alone. */
function dashesIn(list: PDFObject | undefined): number[] | undefined {
  const lengths = numbers(list);
  return lengths.some((length) => length > 0) && lengths.every((length) => length >= 0) ? lengths : undefined;
}
