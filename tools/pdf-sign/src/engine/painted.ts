import { around, corners, filledBy, HALF, isSolidMark, linesAlong, markIn, overlap, partIn, type Box, type Shape } from '@jackofsome/pdf/over';
import { OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { multiply, pointIn } from './geometry.ts';
import type { Matrix } from './types.ts';

/** What pdf.js does to draw a page: one command after the other, each with what it needs. */
export interface List {
  fnArray: number[];
  argsArray: unknown[];
}

/** How something would be painted at some point. */
interface State {
  /** From the measures there to those of the page. */
  matrix: Matrix;
  /** Nothing is painted beyond this. */
  edges: Box;
  /** How much of what is under it is hidden: none of it with 0, all of it with 1. */
  opacity: { fill: number; stroke: number };
  blend: string;
  /** Whether it is in a drawing that hides hardly anything as a whole. */
  isFaint: boolean;
  /** How wide lines are, and whether they go on a little at their ends. */
  width: number;
  ends: number;
}

const FRESH = { opacity: { fill: 1, stroke: 1 }, blend: 'source-over', isFaint: false, width: 1, ends: 0 };
const EVERYWHERE: Box = [-1e6, -1e6, 1e6, 1e6];
/** With these a color only makes darker what is there. */
const DARKENING = new Set(['multiply', 'darken', 'color-burn']);

/** The commands that paint a path, as they are written in a file. */
const PATHS: ReadonlyMap<number, string> = new Map([
  [OPS.fill, 'f'], [OPS.eoFill, 'f*'], [OPS.stroke, 'S'], [OPS.closeStroke, 's'],
  [OPS.fillStroke, 'B'], [OPS.eoFillStroke, 'B*'], [OPS.closeFillStroke, 'b'], [OPS.closeEOFillStroke, 'b*'],
]);
/** A picture is one wide and one high, whatever the number of its dots. */
const PICTURES = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject, OPS.paintSolidColorImageMask]);
/** All that paints anything, but for letters and paths. */
export const PAINTING: ReadonlySet<number> = new Set(Object.entries(OPS).filter(([name]) => /^(paint|shading|raw|beginGroup)/.test(name)).map(([, command]) => command));

/** Something that is painted over a page. */
interface Painted {
  /** What pdf.js calls the field or the note that it belongs to. */
  id: string;
  /** Where it is, in the measures of the page. */
  shape: Shape;
  /** Whether it is a letter that nobody can read through, if it is the mark of a button. */
  isLetter?: boolean;
}

/**
 * What the fields and the notes paint over a page, one shape after the other. It is what pdf.js has read there. What lets most of
 * what is under it through is left out, and so are letters, but for the few that may be a dot or a square.
 */
export function* paintedByNotes({ fnArray, argsArray }: List): Generator<Painted> {
  let now: State | undefined;
  let id = '';
  let kept: State[] = [];
  let isCutting = false;
  for (const [index, command] of fnArray.entries()) {
    const args = argsArray[index] as unknown[];
    if (command === OPS.beginAnnotation) {
      const [own, edges, place, turn] = args as [string, Box, Matrix, Matrix];
      id = own;
      now = { ...FRESH, matrix: multiply(place, turn), edges };
      kept = [];
      isCutting = false;
    }
    // The page itself comes before all of them.
    if (command === OPS.endAnnotation) now = undefined;
    if (!now) continue;

    const { matrix, edges, opacity, blend, isFaint } = now;
    const isAnywhere = edges === EVERYWHERE;
    const onPage = (shape: Shape): Painted => ({ id, shape: isAnywhere ? corners(edges) : partIn(shape.map(([x, y]) => pointIn(matrix, x, y)), edges) });
    const within = (box: Box | null | undefined, own = matrix): Box => (isAnywhere || !box ? edges : overlap(edges, around(corners(box).map(([x, y]) => pointIn(own, x, y)))));
    const isSeenThrough = (tool: 'fill' | 'stroke') => isFaint || opacity[tool] <= HALF || DARKENING.has(blend);

    if (command === OPS.save) {
      kept.push(now);
    } else if (command === OPS.restore || command === OPS.paintFormXObjectEnd || command === OPS.endGroup) {
      // Whoever goes back further than to the beginning of the note may paint anywhere from there.
      now = kept.pop() ?? { ...FRESH, matrix, edges: EVERYWHERE };
    } else if (command === OPS.transform) {
      now = { ...now, matrix: multiply(matrix, args as Matrix) };
    } else if (command === OPS.paintFormXObjectBegin) {
      kept.push(now);
      const [own, box] = args as [Matrix | null, Box | null];
      const inner = own ? multiply(matrix, own) : matrix;
      now = { ...now, matrix: inner, edges: within(box, inner) };
    } else if (command === OPS.beginGroup) {
      kept.push(now);
      const group = args[0] as { matrix?: Matrix | null; bbox?: Box | null; smask?: unknown };
      now = {
        ...now, opacity: FRESH.opacity, blend: FRESH.blend, edges: within(group.bbox, group.matrix ? multiply(matrix, group.matrix) : matrix),
        // Of a mask nobody sees anything but what it lets through.
        isFaint: isSeenThrough('fill') || Boolean(group.smask),
      };
    } else if (command === OPS.setGState) {
      for (const [key, value] of args[0] as [string, unknown][]) {
        if (key === 'ca') now = { ...now, opacity: { ...now.opacity, fill: value as number } };
        else if (key === 'CA') now = { ...now, opacity: { ...now.opacity, stroke: value as number } };
        else if (key === 'BM') now = { ...now, blend: value as string };
        else if (key === 'LW') now = { ...now, width: value as number };
        else if (key === 'LC') now = { ...now, ends: value as number };
      }
    } else if (command === OPS.setLineWidth) {
      now = { ...now, width: args[0] as number };
    } else if (command === OPS.setLineCap) {
      now = { ...now, ends: args[0] as number };
    } else if (command === OPS.clip || command === OPS.eoClip) {
      isCutting = true;
    } else if (command === OPS.constructPath) {
      const [way, [path], extent] = args as [number, [Float32Array | null], Box | null];
      const paints = PATHS.get(way);
      if (path && extent && paints) {
        const { width, ends } = now;
        const own = written(path, paints);
        if (!/^s$/i.test(paints) && !isSeenThrough('fill')) yield* (own ? filledBy(own) : [corners(extent)]).map(onPage);
        if (!paints.startsWith('f') && !isSeenThrough('stroke')) yield* (own ? linesAlong(own, width, ends > 0) : [corners(extent)]).map(onPage);
      }
      if (isCutting) now = { ...now, edges: within(extent) };
      isCutting = false;
    } else if (command === OPS.showText) {
      const letters = (args[0] as (number | { unicode: string })[]).map((letter) => (typeof letter === 'object' ? letter.unicode : ''));
      if (isSolidMark(letters.join('')) && !isSeenThrough('fill')) yield { id, shape: corners(markIn(edges)), isLetter: true };
    } else if (PICTURES.has(command)) {
      if (!isSeenThrough('fill')) yield onPage(corners([0, 0, 1, 1]));
    } else if (PAINTING.has(command)) {
      // How far it goes is not among what it needs.
      if (!isSeenThrough('fill')) yield { id, shape: corners(edges) };
    }
  }
}

/** The parts of a path, by the number that pdf.js has for each (it calls them `DrawOPS`), and how many numbers come after that. */
const PARTS: readonly ([command: string, needs: number] | undefined)[] = [['m', 2], ['l', 2], ['c', 6], undefined, ['h', 0]];

/** A path the way it is written in a file. Undefined if it cannot be. */
function written(path: Float32Array, paints: string): Uint8Array | undefined {
  const words: string[] = [];
  for (let at = 0; at < path.length;) {
    const [command, needs] = PARTS[path[at]!] ?? [];
    if (!command) return undefined;
    const numbers = path.subarray(at + 1, (at += 1 + needs!));
    // The larger ones and the smaller ones would be written in another way, which a file does not have.
    if (!numbers.every((number) => Math.abs(number) < 1e20)) return undefined;
    words.push(...Array.from(numbers, (number) => number.toFixed(6)), command);
  }
  return new TextEncoder().encode([...words, paints].join(' '));
}
