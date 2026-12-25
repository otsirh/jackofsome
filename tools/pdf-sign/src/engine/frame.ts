import {
  clip, componentsToColor, degrees, drawEllipse, drawLine, drawRectangle, endPath, lineTo, moveTo, PDFArray, PDFDict, PDFName,
  PDFNumber, PDFStream, popGraphicsState, pushGraphicsState,
  type Color, type PDFObject, type PDFOperator, type PDFWidgetAnnotation,
} from '@cantoo/pdf-lib';
import type { Matrix } from './types.ts';

/**
 * A field without its text or its mark. It is measured the way it is read, which is on its side if
 * the file turns it, and `turn` puts what is drawn in these measures in its place.
 */
export interface Frame {
  width: number;
  height: number;
  turn: Matrix;
  /** What the frame takes from the field on each side, also if it has no color to be seen in. */
  inset: number;
  /** Whether it is a circle, as around a radio button whose mark is a dot. */
  round: boolean;
  /** Draw the background and the frame. */
  operators: PDFOperator[];
}

/**
 * The frame that a file describes for a field, drawn as readers draw it when the field has no
 * drawing of its own. pdf-lib has only the plain style, and draws none if the width is not there.
 */
export function frameOf(widget: PDFWidgetAnnotation, isRadio = false): Frame {
  const look = entry(widget.dict, 'MK');
  const background = components(entry(look, 'BG'));
  const line = components(entry(look, 'BC'));
  const angle = number(entry(look, 'R')) ?? 0;
  const mark = widget.getAppearanceCharacteristics()?.getCaptions().normal || 'l';
  const round = isRadio && mark.startsWith('l');

  const box = widget.getRectangle();
  const [across, up] = [Math.abs(box.width), Math.abs(box.height)];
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
  const said = entry(widget.dict, 'BS');
  const older = entry(widget.dict, 'Border');
  if (said instanceof PDFDict) {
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
  thickness = thickness * bands >= middle ? 1 : Math.max(0, thickness);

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
  return { width, height, turn, inset: thickness * bands, round, operators };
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

const entry = (dict: PDFObject | undefined, name: string): PDFObject | undefined => (dict instanceof PDFDict ? dict.lookup(PDFName.of(name)) : undefined);

const number = (value: PDFObject | undefined): number | undefined => (value instanceof PDFNumber ? value.asNumber() : undefined);

function numbers(list: PDFObject | undefined): number[] {
  if (!(list instanceof PDFArray)) return [];
  return list.asArray().flatMap((_, index) => number(list.lookup(index)) ?? []);
}

/** A color the way PDF writes it: a number for gray, three for light or four for ink. Any other count is no color. */
function components(list: PDFObject | undefined): number[] | undefined {
  const values = numbers(list).map(inRange);
  return componentsToColor(values) && values;
}

const inRange = (component: number): number => Math.min(1, Math.max(0, component));

/** A quarter darker: with less of every light, or with more of the black ink. */
function darker(color: number[]): number[] {
  return color.map((component, index) => (color.length < 4 ? component - 0.25 : index < 3 ? component : component + 0.25)).map(inRange);
}

/** The lengths of dashes and of the gaps between them. A line cannot be drawn with less than nothing, nor with nothing alone. */
function dashesIn(list: PDFObject | undefined): number[] | undefined {
  const lengths = numbers(list);
  return lengths.some((length) => length > 0) && lengths.every((length) => length >= 0) ? lengths : undefined;
}
