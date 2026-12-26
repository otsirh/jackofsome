import { CanvasLimitError, HAIR, readPixels } from '@jackofsome/image';
import { freeCanvas } from '@jackofsome/kit';
import { draw, type Graphics } from '@jackofsome/pdf';
import { OPS, type PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { around, innerOf, type Rect } from './boxes.ts';
import type { Covered } from './engine/covered.ts';
import { common, isEmpty, within, type Area } from './engine/pixels.ts';
import { partsOf, pixelsOf, type Raster } from './engine/raster.ts';
import { joined } from './engine/repeats.ts';
import type { Drawn } from './render.ts';

/** From this on, of 255, a pixel has ink in it: a quarter of it is under a letter. Less is the soft edge of one that ends right there. */
const INK = 64;

/** By so much a colour has to change to count as another one. Some browsers hand each one back up to 3 off (`HAIR`). */
const CHANGED = 8;

/** Which letters of a page: of each text that it draws, one after another, which pieces. */
type Letters = Map<number, Set<number>>;

/**
 * For each of these texts the boxes that would hide all of it, if something of it can still be seen beside what is black in
 * the picture of the page.
 *
 * What can be seen of a letter is what changes on the page once it is not there. The line under it, the frame around it, a
 * photo behind it and the letters above and below stay as they are, so none of them is ever taken for a piece of it. Nor does
 * a letter count that nobody sees: white on white, or under a picture.
 *
 * First these letters are drawn on their own, which takes little time. On nearly every page they have nothing beside the
 * boxes, and then that is all. Otherwise the place is drawn twice, with them and without.
 */
export async function stillSeen(page: PDFPageProxy, { raster, parts }: Pick<Drawn, 'raster' | 'parts'>, texts: Covered[]): Promise<(Rect[] | null)[]> {
  const letters: Letters = new Map();
  for (const [text, piece] of texts.flatMap(({ parts }) => parts).flatMap(({ drawn }) => drawn ?? [])) {
    letters.set(text, (letters.get(text) ?? new Set()).add(piece));
  }
  const rooms = texts.flatMap(({ parts }, text) => joined(parts.map(({ room }) => room)).map((room) => ({ text, inner: innerOf(room), isSeen: false, all: room })));
  for (const [index, part] of letters.size > 0 ? partsOf(raster).entries() : []) {
    const width = part.right - part.left;
    const alone = await pixelsOn(page, raster, part, letters, true);
    const ink = new Uint8Array(alone.length / 4);
    for (let at = 0; at < ink.length; at++) if (alone[at * 4 + 3]! >= INK) ink[at] = 1;
    for (const area of parts[index]!.black) eachRow(area, width, (from, to) => ink.fill(0, from, to));
    const place = edgesOf(ink, width);
    if (!place) continue;

    const near: Area = { left: part.left + place.left, top: part.top + place.top, right: part.left + place.right, bottom: part.top + place.bottom };
    const [asItIs, without] = [await pixelsOn(page, raster, near), await pixelsOn(page, raster, near, letters)];
    const across = place.right - place.left;
    const seen = new Uint8Array(asItIs.length / 4);
    let next = 0;
    eachRow(place, width, (from, to) => {
      for (let at = from; at < to; at++, next++) {
        if (ink[at] && [0, 1, 2].some((colour) => Math.abs(asItIs[next * 4 + colour]! - without[next * 4 + colour]!) >= CHANGED)) seen[next] = 1;
      }
    });
    for (const own of rooms) {
      eachRow(within(common(pixelsOf(own.inner, raster), near), near), across, (from, to) => {
        own.isSeen ||= seen.subarray(from, to).includes(1);
        seen.fill(0, from, to);
      });
    }
    // An accent or a tail belongs to the nearest line. If it goes beyond the room that a letter mostly needs, that has to grow for it.
    for (let from = seen.indexOf(1); from >= 0;) {
      let to = from + 1;
      while (seen[to] && to % across > 0) to++;
      const [x, y] = [near.left + (from % across), near.top + Math.floor(from / across)];
      const piece: Rect = { x: x / raster.across, y: y / raster.down, width: (to - from) / raster.across, height: 1 / raster.down };
      const nearest = rooms.reduce((one, other) => (distance(other.inner, piece) < distance(one.inner, piece) ? other : one));
      nearest.isSeen = true;
      nearest.all = around(nearest.all, piece);
      from = seen.indexOf(1, to);
    }
  }
  return texts.map((_, text) => {
    const own = rooms.filter((room) => room.text === text);
    return own.some(({ isSeen }) => isSeen) ? own.map(({ all }) => all) : null;
  });
}

/** Has something done for the pixels of each row of an area, by their numbers. */
function eachRow(area: Area, width: number, work: (from: number, to: number) => void): void {
  if (isEmpty(area)) return;
  for (let y = area.top; y < area.bottom; y++) work(y * width + area.left, y * width + area.right);
}

/** The smallest area with all the ink in it. */
function edgesOf(ink: Uint8Array, width: number): Area | null {
  const [first, last] = [ink.indexOf(1), ink.lastIndexOf(1)];
  if (first < 0) return null;
  const [top, bottom] = [Math.floor(first / width), Math.floor(last / width) + 1];
  let [left, right] = [width, 0];
  for (let y = top; y < bottom; y++) {
    const row = ink.subarray(y * width, (y + 1) * width);
    const start = row.indexOf(1);
    if (start < 0) continue;
    left = Math.min(left, start);
    right = Math.max(right, row.lastIndexOf(1) + 1);
  }
  return { left, top, right, bottom };
}

/** How far a piece of ink is from a room. */
function distance(room: Rect, { x, y, width, height }: Rect): number {
  const [across, down] = [x + width / 2, y + height / 2];
  return Math.hypot(Math.max(room.x - across, 0, across - room.x - room.width), Math.max(room.y - down, 0, down - room.y - room.height));
}

/** The pixels of a part of a page as it is, or without some of its letters, or with those `alone` and nothing else. */
async function pixelsOn(page: PDFPageProxy, raster: Raster, { left, top, right, bottom }: Area, letters?: Letters, alone = false): Promise<Uint8ClampedArray> {
  const { canvas, context } = page._transport.canvasFactory.create(right - left, bottom - top) as { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D };
  try {
    await draw(page, {
      canvas,
      viewport: page.getViewport({ scale: 1 }),
      transform: [raster.across, 0, 0, raster.down, -left, -top],
      ...(alone && { background: 'transparent', operationsFilter: (step, { fnArray }) => !OTHERS.has(fnArray[step]!) }),
      onBegin: (graphics) => letters && leaveOut(graphics, letters, alone),
    }).drawn;
    // Without room for it, a canvas takes a drawing without a word and stays empty, and so nothing would be found.
    const dot = context.createImageData(1, 1);
    dot.data.fill(255);
    context.putImageData(dot, 0, 0);
    const { data } = readPixels(context);
    if (data[3]! < 255 - HAIR) throw new CanvasLimitError('No room for another canvas');
    return data.fill(0, 0, 4);
  } finally {
    freeCanvas(canvas);
  }
}

/**
 * Steps that draw something else than letters, give them a pattern to be drawn with, or cut something to a shape. Letters that
 * are drawn on their own do without all of these, and that takes a fraction of the time.
 */
const OTHERS = new Set<number>([
  OPS.constructPath, OPS.rawFillPath, OPS.shadingFill, OPS.clip, OPS.eoClip, OPS.beginGroup, OPS.endGroup,
  OPS.setStrokeColorN, OPS.setFillColorN, OPS.setStrokeTransparent, OPS.setFillTransparent,
  OPS.paintImageXObject, OPS.paintImageXObjectRepeat, OPS.paintInlineImageXObject, OPS.paintInlineImageXObjectGroup,
  OPS.paintImageMaskXObject, OPS.paintImageMaskXObjectGroup, OPS.paintImageMaskXObjectRepeat, OPS.paintSolidColorImageMask,
]);

/** What draws a page in pdf.js: what it does in a step, by the number that this kind of step has. */
type Drawer = Record<number, (step: number, ...given: any[]) => void> & {
  /** In some fonts each letter is a drawing of its own, and has a name. */
  current: { font?: { charProcOperatorList?: Map<string, { fnArray: number[]; argsArray: unknown[] }> } };
};

/** No letter in a file can have this for a name. */
const NOTHING = '\0';
/** A letter that takes up its place on the line and shows nothing. */
const SILENT = { fontChar: '', isInFont: false, accent: null, operatorListId: NOTHING };

/**
 * Has pdf.js draw a page without some of its letters, or with those alone: each of them all over, however faint it is, and
 * nothing else. All the letters stay where they are.
 *
 * pdf.js keeps these names to itself. If a new version changes them, `sticks-out.test.ts` says so.
 */
function leaveOut(graphics: Graphics, letters: Letters, alone: boolean): void {
  const drawer = graphics as unknown as Drawer;
  const { [OPS.showText]: showText, [OPS.setGState]: setGState, [OPS.setTextRenderingMode]: setMode } = drawer;
  let texts = 0;
  /** In some fonts a letter is a drawing, and that can have letters of another font in it. */
  let isInside = false;
  drawer[OPS.showText as number] = (step, glyphs: (object | number)[]) => {
    if (isInside) return showText!.call(drawer, step, glyphs);
    const own = letters.get(texts++);
    // Of a letter that has no drawing, pdf.js warns in the console. A page can have thousands of them, and that would take seconds.
    drawer.current.font?.charProcOperatorList?.set(NOTHING, { fnArray: [], argsArray: [] });
    isInside = true;
    showText!.call(drawer, step, glyphs.map((glyph, piece) => (typeof glyph === 'number' || Boolean(own?.has(piece)) === alone ? glyph : { ...glyph, ...SILENT })));
    isInside = false;
  };
  if (!alone) return;
  drawer[OPS.setGState as number] = (step, states: [string, unknown][]) => setGState!.call(drawer, step, states.filter(([what]) => what !== 'CA' && what !== 'ca'));
  // Nothing is cut to the letters either. Those that would do only that are filled.
  drawer[OPS.setTextRenderingMode as number] = (step, mode: number) => setMode!.call(drawer, step, mode === 7 ? 0 : mode % 4);
}
