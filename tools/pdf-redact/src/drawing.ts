import { CanvasLimitError, isSafe, readPixels } from '@jackofsome/image';
import { draw } from '@jackofsome/pdf';
import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { Beyond, Size } from './boxes.ts';
import { common, isEmpty, mend, uncovered, within, type Area, type Lost } from './engine/pixels.ts';
import { pixelsAround, pixelsOf, pixelsWith, SPARE, type Raster } from './engine/raster.ts';
import { isLarger, REACH, reachIn, reachOf, type Reach } from './engine/reach.ts';

/** The page cannot be drawn, or not all of it. What is missing would be lost, and nobody would notice. */
export class UndrawnError extends Error {
  /** As people count them. */
  constructor(readonly page: number) {
    super(`Page ${page} cannot be drawn whole`);
  }
}

/** With so many pixels, something on the page would need a larger canvas than every browser has. */
export class TooLargeError extends Error {}

/** Where pdf.js gets the canvases that it needs for itself, and where it has them made larger or smaller. */
interface CanvasFactory {
  create(width: number, height: number): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D };
  reset(made: ReturnType<CanvasFactory['create']>, width: number, height: number): void;
}

/** A piece of a picture on a canvas. */
interface Piece {
  place: Area;
  /** How far a dot of it can show from where it is in the picture. */
  reach: Reach;
  /** How far the whole of it may be from where the page has it. */
  moved: number;
}

/** A pattern that pdf.js has made from a canvas. */
interface Pattern {
  /** As large as that canvas. */
  size: Area;
  reach: Reach;
  /** One cell after another, and not only the one. */
  isRepeated: boolean;
  /** Where it puts the canvas, before the transform of the moment. */
  matrix: DOMMatrix;
}

/** How much larger a box may become for the sake of a picture, in pixels: about a point. Any more would take the letter next to it as well. */
const MOST = 3;

/** And for the sake of a pattern, which there is no other way to draw: as much as the space between two words. */
const MOST_FOR_PATTERN = 8;

/**
 * Draws a part of a page from edge to edge of a canvas. It gives back the pixels that the boxes have to cover, so that nothing
 * beside them depends on what is under them, and those that are lost, because they do depend on what is hidden `beyond` an edge
 * of what the page shows. That is like a box there. All of them are counted from the corner of the part.
 *
 * A picture seldom has the pixels of the page, and is made larger or smaller to fit. The browser then mixes the ones that lie
 * next to each other, and along the edge of a box some of them are under it. This happens more than once: pdf.js halves a
 * picture with many more pixels than the page, over and over, before it puts it there, and draws a stencil or the cell of a
 * pattern on a canvas of its own first. So this looks on whenever something goes from one canvas to another, counts how far
 * from its place a dot can be by then (`engine/reach.ts`), and makes each box as large as what lies along its edge asks for.
 * A scan with the usual 150 to 600 dots an inch asks for up to a pixel and a half more than a box gets anyway.
 *
 * A picture is mended as soon as it is on the page. Whatever is painted on top of it later, such as the lines of a table and
 * the words in it, stays as it is, and none of that is lost.
 */
export async function drawPart(page: PDFPageProxy, canvas: HTMLCanvasElement, raster: Raster, part: Area, under: Beyond[], beyond: Beyond[]): Promise<{ covered: Area[]; lost: Lost[] }> {
  const boxes = [...under, ...beyond];
  let { spares, mended } = await drawOnce(page, canvas, raster, part, boxes, false);
  // Only a very coarse picture that is to be smooth asks for so much. It is drawn once more, with every dot for itself.
  const isFine = boxes.every((box, index) => spares[index]! <= MOST || isEmpty(pixelsWith(box, raster, spares[index]!)));
  if (!isFine) ({ spares, mended } = await drawOnce(page, canvas, raster, part, boxes, true));
  const all = boxes.map((box, index) => ({ index, ...pixelsOn(part, raster, box, spares[index]!) })).filter(({ area, index }) => !isEmpty(area) && !mended.has(index));
  return { covered: all.filter(({ index }) => index < under.length).map(({ area }) => area), lost: all.filter(({ index }) => index >= under.length) };
}

/** The pixels on a part of the page in which something hidden could show, and those of what it belongs to. */
function pixelsOn(part: Area, raster: Raster, box: Beyond, reach: number): Lost {
  const onPart = (area: Area) => within(common(area, part), part);
  return { area: onPart(pixelsWith(box, raster, reach)), seen: onPart(pixelsOf(box.seen, raster)) };
}

async function drawOnce(page: PDFPageProxy, canvas: HTMLCanvasElement, raster: Raster, part: Area, boxes: Beyond[], isCoarseSharp: boolean) {
  const { drawImage, createPattern } = CanvasRenderingContext2D.prototype;
  // All of this is counted from the corner of the part. The boxes beyond its edges matter too: they can grow into it.
  const [sheet, paper] = [part, { left: 0, top: 0, right: raster.width, bottom: raster.height }].map((area) => within(area, part)) as [Area, Area];
  const spares = boxes.map(() => SPARE);
  const areas = boxes.map(({ hidden }) => within(pixelsAround(hidden, raster, SPARE), part));
  const covered = boxes.map((box) => within(pixelsWith(box, raster, SPARE), part));
  /** Where all of the picture is that something hidden belongs to. */
  const pictures = boxes.map(({ picture }) => picture && within(pixelsAround(picture, raster, 0), part));
  // What is under the boxes with all of it cannot show beside them, and must not count: their size would tell something about it.
  const boxesOn = (piece: Area) => {
    const { left, top, right, bottom } = piece;
    // pdf.js makes none of its canvases larger than this one. So what ends right at the edge of the part may go on beyond it.
    const place = {
      left: left === sheet.left ? -Infinity : left, top: top === sheet.top ? -Infinity : top,
      right: right === sheet.right ? Infinity : right, bottom: bottom === sheet.bottom ? Infinity : bottom,
    };
    const seen = common(place, paper);
    const near = areas.flatMap((area, index) => (isEmpty(common(area, place)) ? [] : index));
    // A picture is mended while nothing lies on top of it yet. So whatever comes there later can show in those pixels.
    const gone = near.filter((index) => !pictures[index] || areNear(pictures[index], piece));
    return !isEmpty(seen) && uncovered(seen, gone.map((index) => covered[index]!)).length > 0 ? near : [];
  };
  /** What is on the canvases that pdf.js makes for itself, by the place of each piece. */
  const pieces = new WeakMap<object, Map<string, Piece>>();
  const piecesOn = (canvas: object) => [...(pieces.get(canvas)?.values() ?? [])];
  const patterns = new WeakMap<object, Pattern>();

  /** The page itself, and the canvas that takes its place if something on it is see-through. */
  const sheets = new WeakSet<object>();
  const mended = new Set<number>();
  /** A picture has come to this place, and nothing lies on top of it yet. */
  const mendAt = (context: CanvasRenderingContext2D, place: Area) => {
    const own = new Set(pictures.flatMap((picture, index) => (picture && areNear(picture, place) ? index : [])));
    for (const index of own) mended.add(index);
    const all = own.size > 0 ? boxes.map((box, index) => ({ index, ...pixelsOn(part, raster, box, spares[index]!) })).filter(({ area }) => !isEmpty(area)) : [];
    const lost = all.filter(({ index }) => own.has(index));
    if (lost.length === 0) return;
    // As many rows as it takes, and one more at each end to take the colours from.
    const rows = { ...sheet, top: Math.max(0, Math.min(...lost.map(({ area }) => area.top)) - 1), bottom: Math.min(sheet.bottom, Math.max(...lost.map(({ area }) => area.bottom)) + 1) };
    const inRows = (area: Area) => within(common(area, rows), rows);
    const pixels = readPixels(context, rows.top, rows.bottom - rows.top);
    // The colour of a pixel that tells something of what is hidden elsewhere is no better. But where it does so for both, it is mended.
    const others = all.filter(({ index }) => !own.has(index)).flatMap(({ area }) => uncovered(area, lost.map(({ area }) => area))).map(inRows).filter((area) => !isEmpty(area));
    mend(pixels.data, sheet.right, lost.map(({ area, seen }) => ({ area: inRows(area), seen: inRows(seen) })), others);
    for (const { left, top, right, bottom } of lost.map(({ area }) => inRows(area))) context.putImageData(pixels, 0, rows.top, left, top, right - left, bottom - top);
  };
  /** Something has come there that was put together on another canvas. Nobody knows what it is, and it may be the same picture. */
  const lookAgain = (place: Area) => {
    for (const index of mended) if (!isEmpty(common(areas[index]!, place))) mended.delete(index);
  };

  const watch = (context: CanvasRenderingContext2D, isPage: boolean) => {
    if (isPage) sheets.add(context.canvas);
    const add = ({ place, reach: [across, down], moved }: Piece) => {
      if (isPage) {
        // The middle of the first pixel beside a box is half a pixel away from it.
        for (const index of boxesOn(place)) spares[index] = Math.max(spares[index]!, across + moved - 0.5, down + moved - 0.5);
        return;
      }
      const own = pieces.get(context.canvas) ?? new Map<string, Piece>();
      const key = Object.values(place).join();
      const before = own.get(key);
      own.set(key, before ? { place, reach: [Math.max(before.reach[0], across), Math.max(before.reach[1], down)], moved: Math.max(before.moved, moved) } : { place, reach: [across, down], moved });
      pieces.set(context.canvas, own);
    };

    context.drawImage = (image: CanvasImageSource, ...at: number[]) => {
      const size = 'displayWidth' in image ? { width: image.displayWidth, height: image.displayHeight } : (image as HTMLCanvasElement | ImageBitmap);
      const { from, matrix, isStraight, isOnPixels, isCopy } = placed(context, size, at);
      const found = piecesOn(image);

      let coming: Piece[];
      if (at.length === 8 && !isCopy) {
        // Of a picture pdf.js always names the part that it draws, even if that is all of it. If it comes from a canvas, it was
        // halved there. It is put on whole pixels, up to half of one from its place, unless it is turned. A stencil first gets
        // a size in whole pixels, on a canvas of its own, and then a place on the page, so its far edge can be a whole one off.
        coming = [{ place: from, reach: found.length > 0 ? most(found) : reachIn(size), moved: isPage ? (isStraight ? 0.5 : 0) : 1 }];
      } else {
        coming = found.map(settled);
        // Pixel on pixel is how pdf.js puts together what it has drawn on several canvases. Otherwise the letters and lines there count too.
        if (!isCopy) coming.push({ place: from, reach: [REACH, REACH], moved: 0 });
      }

      const isSmooth = context.imageSmoothingEnabled;
      const arrive = (isSmooth: boolean) => coming.map(({ place, reach, moved }) => ({ place: placeOf(place, matrix), reach: reachOf(reach, { matrix, isSmooth, isOnPixels }), moved }));
      let arrived = arrive(isSmooth);
      if (isCoarseSharp && isSmooth && isLarger(matrix) && arrived.some(({ place, reach, moved }) => Math.max(...reach) + moved - 0.5 > MOST && (!isPage || boxesOn(place).length > 0))) {
        arrived = arrive(false);
        context.imageSmoothingEnabled = false;
      }
      arrived.forEach(add);
      drawImage.apply(context, [image, ...at] as unknown as Parameters<typeof drawImage>);
      context.imageSmoothingEnabled = isSmooth;
      if (!isPage || sheets.has(image)) return;
      if (at.length === 8 && !(isCopy && image instanceof HTMLCanvasElement)) mendAt(context, placeOf(from, matrix));
      else lookAgain(placeOf(from, matrix));
    };

    context.createPattern = (image, repetition) => {
      const pattern = createPattern.call(context, image, repetition);
      if (!pattern || !image) return pattern;
      const { width, height } = image as HTMLCanvasElement;
      const isRepeated = repetition === 'repeat';
      // In a cell that is repeated there can be anything. The rest are colours that run into one another, which pdf.js paints
      // there dot by dot, each up to a whole one from its place.
      const [across, down] = isRepeated ? most(piecesOn(image).map(settled)) : [1, 1];
      const known: Pattern = { size: { left: 0, top: 0, right: width, bottom: height }, reach: isRepeated ? [Math.max(across, REACH), Math.max(down, REACH)] : [across, down], isRepeated, matrix: new DOMMatrix() };
      patterns.set(pattern, known);
      const { setTransform } = pattern;
      pattern.setTransform = (matrix) => {
        known.matrix = DOMMatrix.fromMatrix(matrix);
        setTransform.call(pattern, matrix);
      };
      return pattern;
    };

    /** Something is painted, and if it is with a pattern, that comes onto this canvas, anywhere between the pixels. */
    const paint = (style: string | CanvasGradient | CanvasPattern) => {
      const pattern = typeof style === 'string' ? undefined : patterns.get(style);
      if (!pattern) return;
      const matrix = context.getTransform().multiply(pattern.matrix);
      const [across, down] = reachOf(pattern.reach, { matrix, isSmooth: true, isOnPixels: false });
      // One cell after another goes on for as long as something is painted, and that does not say how large it is.
      const place = pattern.isRepeated ? { left: 0, top: 0, right: context.canvas.width, bottom: context.canvas.height } : placeOf(pattern.size, matrix);
      // pdf.js draws it as fine as the page, unless it is stretched one way, and even three times are not too many here.
      add({ place, reach: [Math.min(across, MOST_FOR_PATTERN + 0.5), Math.min(down, MOST_FOR_PATTERN + 0.5)], moved: 0 });
      if (isPage) lookAgain(place);
    };
    for (const name of ['fill', 'fillRect', 'fillText', 'stroke', 'strokeText'] as const) {
      const work = CanvasRenderingContext2D.prototype[name] as (...how: unknown[]) => void;
      context[name] = (...how: unknown[]) => {
        paint(name.startsWith('fill') ? context.fillStyle : context.strokeStyle);
        work.apply(context, how);
      };
    }
  };

  canvas.width = sheet.right;
  canvas.height = sheet.bottom;
  // pdf.js gets this same one when it asks. It would ask for one that is not see-through, on which some systems draw
  // letters with coloured edges for the dots of a screen, and those reach a pixel further.
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new CanvasLimitError('No room for another canvas');
  watch(context, true);

  // A place of its own to get canvases from. Everything else that is drawn shares one, and that may be a page for the
  // screen at the same time.
  const factory: CanvasFactory = new page._transport.canvasFactory.constructor({});
  const { create, reset } = factory;
  const isPart = sheet.right < raster.width || sheet.bottom < raster.height;
  let hasBegun = false;
  /** Then the rest need not be drawn. An error from in between would come a second time while pdf.js tidies up. */
  let isTooLarge = false;
  // However small the part, a stencil is drawn on a canvas as large as all of it is on the page, and a picture with many more
  // dots is halved on one. If that is too large, some browsers leave it empty.
  const sized = (width: number, height: number): [number, number] => {
    isTooLarge ||= isPart && !isSafe({ width, height });
    return isTooLarge ? [1, 1] : [width, height];
  };
  factory.reset = (made, width, height) => reset.call(factory, made, ...sized(width, height));
  factory.create = (width, height) => {
    const made = create.call(factory, ...sized(width, height));
    // A page with something see-through on it is drawn on a canvas like its own, which pdf.js makes before all else.
    watch(made.context, !hasBegun);
    return made;
  };
  const isWhole = await draw(page, {
    canvas,
    canvasFactory: factory,
    viewport: page.getViewport({ scale: 1 }),
    transform: [raster.across, 0, 0, raster.down, -part.left, -part.top],
    // Not on white. A page that says how colours are to blend is drawn on a canvas that is see-through, and rounds differently
    // there: something that blends, under a box, would show in the last digit of every pale colour on the page.
    background: 'transparent',
    operationsFilter: () => {
      hasBegun = true;
      return !isTooLarge;
    },
  }).whole.catch((error: unknown) => {
    console.error(error);
    return false;
  });
  if (isTooLarge) throw new TooLargeError('Something on the page needs too large a canvas');
  if (!isWhole) throw new UndrawnError(page.pageNumber);
  return { spares, mended };
}

/** Whether they are the same, once pdf.js has put a picture on whole pixels. */
const areNear = (one: Area, other: Area) =>
  Math.max(Math.abs(one.left - other.left), Math.abs(one.top - other.top), Math.abs(one.right - other.right), Math.abs(one.bottom - other.bottom)) < 1.5;

/** How something of this size comes to a canvas, from what `drawImage` is called with after it. */
function placed(context: CanvasRenderingContext2D, { width, height }: Size, at: number[]) {
  const [left, top, fromWidth, fromHeight, x, y, toWidth, toHeight] = (
    at.length === 8 ? at : [0, 0, width, height, at[0], at[1], at[2] ?? width, at[3] ?? height]
  ) as [number, number, number, number, number, number, number, number];
  const from: Area = { left, top, right: left + fromWidth, bottom: top + fromHeight };
  const matrix = context.getTransform().translate(x, y).scale(toWidth / fromWidth, toHeight / fromHeight).translate(-left, -top);
  const { a, b, c, d } = matrix;
  const isStraight = (b === 0 && c === 0) || (a === 0 && d === 0);
  const isOnPixels = isStraight && Object.values(placeOf(from, matrix)).every(Number.isInteger);
  return { from, matrix, isStraight, isOnPixels, isCopy: isOnPixels && Math.abs(a + b) === 1 && Math.abs(c + d) === 1 };
}

/** The upright rectangle around an area once it is drawn. */
function placeOf({ left, top, right, bottom }: Area, { a, b, c, d, e, f }: DOMMatrix): Area {
  const corners = [[left, top], [right, top], [left, bottom], [right, bottom]] as const;
  // The numbers themselves are a little off, and a millionth of a pixel is nothing that could be seen.
  const xs = corners.map(([x, y]) => Math.round((a * x + c * y + e) * 1e6) / 1e6);
  const ys = corners.map(([x, y]) => Math.round((b * x + d * y + f) * 1e6) / 1e6);
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
}

/** The same, once it is no longer the picture that is drawn but the canvas that it is on. */
const settled = ({ place, reach: [across, down], moved }: Piece): Piece => ({ place, reach: [across + moved, down + moved], moved: 0 });
const most = (pieces: Piece[]): Reach => pieces.reduce<Reach>(([across, down], { reach }) => [Math.max(across, reach[0]), Math.max(down, reach[1])], [-Infinity, -Infinity]);
