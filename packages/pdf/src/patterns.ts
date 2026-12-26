import { OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { inverse, moved, SAME, times, type Box, type Matrix } from './copy/geometry.ts';
import { mendLetters, type Writer } from './letters.ts';

/** How pdf.js draws something: the number of each step, and what that step is given. */
export interface Steps {
  fnArray: number[];
  argsArray: unknown[];
}

/** A cell that is drawn over and over, one beside the other. */
interface Pattern {
  /** The canvas that it is for. */
  ctx: CanvasRenderingContext2D;
  /** How large a cell is, and how far it is from one to the next. */
  bbox: Box;
  xstep: number;
  ystep: number;
  operatorList: Steps;
  /** From the measures of the cell to the pixels of the canvas. */
  patternBaseMatrix: Matrix;
  /** Pixels for one of those measures, across and down. */
  _getCombinedScales: () => [across: number, down: number];
  canvasGraphicsFactory: { createCanvasGraphics: (...how: unknown[]) => Graphics };
}

/** What draws a page in pdf.js, or a cell of a pattern on it. */
export interface Graphics extends Writer {
  getColorN_Pattern: (step: number, how: unknown[]) => Pattern;
}

/** pdf.js draws a cell with this many pixels a side at most, or with as many as the canvas has that the pattern is for. */
const LONGEST = 3000;

/** So many steps for one pattern take Chromium and Safari less than a second, and Firefox a few. */
const MOST_STEPS = 500_000;

/**
 * pdf.js draws the cell of a pattern on a canvas of its own, and cuts off what has no room there. But then it goes on as if all
 * of the cell were there: it stretches what it has over the whole of it, or lets the next one begin too soon. What stands in a
 * pattern larger than the page is then shown beside its place in the file, or not at all, and elsewhere again at the next zoom.
 *
 * So a pattern with such a cell becomes one whose only cell is as large as the canvas, and everything in it is drawn where it
 * belongs. All other patterns stay as they are. If one would take far too many steps, it is left out, and `lose` is called.
 *
 * pdf.js keeps all of these names to itself. If a new version changes them, `patterns.test.ts` says so.
 */
export function mendPatterns(graphics: Graphics, lose: () => void): Graphics {
  const { getColorN_Pattern } = graphics;
  graphics.getColorN_Pattern = (step, how) => {
    const pattern = getColorN_Pattern.call(graphics, step, how);
    // The other kind are colours that run into one another.
    if (how[0] !== 'TilingPattern') return pattern;
    // There can be patterns in a cell too, and letters.
    const { createCanvasGraphics } = pattern.canvasGraphicsFactory;
    pattern.canvasGraphicsFactory.createCanvasGraphics = (...given) => mendPatterns(mendLetters(createCanvasGraphics(...given)), lose);

    const { ctx: { canvas }, bbox, patternBaseMatrix, operatorList: cell } = pattern;
    const [width, height] = [Math.abs(pattern.xstep), Math.abs(pattern.ystep)];
    const [across, down] = pattern._getCombinedScales();
    const hasRoom = (length: number, side: number) => length <= Math.max(LONGEST, side);
    if (hasRoom(Math.max(width, bbox[2] - bbox[0]) * across, canvas.width) && hasRoom(Math.max(height, bbox[3] - bbox[1]) * down, canvas.height)) return pattern;

    const back = inverse(patternBaseMatrix);
    const seen = back && moved([0, 0, canvas.width, canvas.height], back);
    const [firstColumn, columns] = seen ? inSight([bbox[0], bbox[2]], width, [seen[0], seen[2]]) : [0, 0];
    const [firstRow, rows] = seen ? inSight([bbox[1], bbox[3]], height, [seen[1], seen[3]]) : [0, 0];
    const places: Matrix[] = [];
    // The first cell is free: pdf.js would draw that too. The others take two steps more than what is in them.
    if ((columns * rows - 1) * (cell.fnArray.length + 2) <= MOST_STEPS) {
      for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
        places.push(times([1, 0, 0, 1, (firstColumn + column) * width, (firstRow + row) * height], patternBaseMatrix));
      }
    } else {
      lose();
    }
    return Object.assign(pattern, {
      bbox: [0, 0, canvas.width, canvas.height],
      xstep: canvas.width,
      ystep: canvas.height,
      patternBaseMatrix: SAME,
      _getCombinedScales: () => [1, 1],
      // Each cell as if it were a drawing that the page has there: moved to its place, and cut off at its edges.
      operatorList: {
        fnArray: places.flatMap(() => [OPS.paintFormXObjectBegin, ...cell.fnArray, OPS.paintFormXObjectEnd]),
        argsArray: places.flatMap((place) => [[place, bbox], ...cell.argsArray, null]),
      },
    });
  };
  return graphics;
}

/** The number of the first cell that begins before what is seen ends and ends after it begins, and how many of them there are. */
function inSight([begins, ends]: [number, number], step: number, [from, to]: [number, number]): [first: number, count: number] {
  const first = Math.floor((from - ends) / step) + 1;
  return [first, Math.max(0, Math.ceil((to - begins) / step) - first)];
}
