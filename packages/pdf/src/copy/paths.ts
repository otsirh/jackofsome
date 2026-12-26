import { Commands } from '../content.ts';
import { around, corners, isBulging, sizeOf, without, type Point, type Shape } from './geometry.ts';

/** The commands that make up a path, and how many numbers they need. With fewer, readers pass over the command. */
export const PATH: Readonly<Record<string, number>> = { m: 2, l: 2, re: 4, c: 6, v: 4, y: 4 };
/** These go back to where the piece began. */
const CLOSES = new Set(['h', 's', 'b', 'b*']);

/** Where a side begins and where it ends, and if it is bent, the two points that bend it in between. */
type Side = [Point, Point] | [Point, Point, Point, Point];
type Piece = Side[];

/** What a path is made of, and the command that paints it. */
function read(path: Uint8Array): { pieces: Piece[]; painted: string } {
  const pieces: Piece[] = [];
  const commands = new Commands(path);
  let painted = '';
  let start: Point = [0, 0];
  let now = start;
  const go = (...rest: [Point] | [Point, Point, Point]) => {
    pieces.at(-1)!.push([now, ...rest]);
    now = rest.at(-1)!;
  };
  for (let command = commands.next(); command; command = commands.next()) {
    const needs = PATH[command];
    if (!needs) {
      painted = command;
      if (CLOSES.has(command) && String(now) !== String(start)) go(start);
      continue;
    }
    if (commands.numbers.length < needs) continue;
    const [x, y, ...more] = commands.numbers.slice(-needs) as [number, number, number, number, number, number];
    const [second, third]: Point[] = [[more[0], more[1]], [more[2], more[3]]];
    if (command === 'm' || command === 're' || pieces.length === 0) {
      pieces.push([]);
      start = now = [x, y];
    }
    if (command === 're') for (const corner of [[x + more[0], y], [x + more[0], y + more[1]], [x, y + more[1]], start] as Point[]) go(corner);
    else if (command === 'l') go([x, y]);
    else if (command === 'c') go([x, y], second!, third!);
    else if (command === 'v') go(now, [x, y], second!);
    else if (command === 'y') go([x, y], second!, second!);
  }
  return { pieces: pieces.filter((piece) => piece.length > 0), painted };
}

/** With more pieces than this, such as all the letters of a page, nobody looks for holes in them. */
const MANY = 100;

/**
 * The shapes that a path fills, in its own measures. Never less than that, but it may be more: what is bent goes as far as
 * the points that bend it, and of what points inwards somewhere, all that is known is how far it goes.
 */
export function filledBy(path: Uint8Array): Shape[] {
  const { pieces, painted } = read(path);
  const all = pieces.map((sides) => {
    const [points, ends] = [sides.flat(), sides.flatMap((side) => [side[0]!, side.at(-1)!])];
    const isEven = isBulging(points);
    // From one end of a side straight to the other, that is surely in it.
    return { most: isEven ? points : corners(around(points)), least: isEven && isBulging(ends) ? ends : undefined, turn: Math.sign(sizeOf(ends)) };
  });
  if (all.length < 2 || all.length > MANY) return all.map(({ most }) => most);

  // The four sides of a margin are often one path: all of the page, and in it the part that is to be seen.
  type One = (typeof all)[number];
  const isIn = ({ most }: One, { least }: One) => least !== undefined && without(most, least, 0).length === 0;
  const isFilled = (one: One) => {
    const others = all.filter((other) => other === one || isIn(one, other));
    return painted.endsWith('*') ? others.length % 2 === 1 : others.reduce((sum, { turn }) => sum + turn, 0) !== 0;
  };
  const holes = all.filter((one) => !isFilled(one));
  return all.filter((one) => !holes.includes(one)).flatMap((one) =>
    holes.filter((hole) => isIn(hole, one)).reduce((shapes, { least }) => shapes.flatMap((shape) => (least ? without(shape, least, 0) : [shape])), [one.most]));
}

/** The shapes of the lines along a path that are so wide, in its own measures. `isLonger`: they go on a little at both ends. */
export function linesAlong(path: Uint8Array, width: number, isLonger: boolean): Shape[] {
  const half = width / 2;
  return read(path).pieces.flatMap((sides) => {
    const straight = sides.flatMap((side): [Point, Point][] => (side.length === 2 ? [side] : steps(side)));
    const isClosed = String(straight[0]![0]) === String(straight.at(-1)![1]);
    return straight.map(([[x, y], [toX, toY]], index): Shape => {
      const length = Math.hypot(toX - x, toY - y);
      if (length === 0) return corners([x - half, y - half, x + half, y + half]);
      const [across, up] = [((toX - x) / length) * half, ((toY - y) / length) * half];
      // Where one side ends and the next begins, the corner between them is filled.
      const before = isLonger || isClosed || index > 0 ? 1 : 0;
      const after = isLonger || isClosed || index < straight.length - 1 ? 1 : 0;
      const [from, to]: [Point, Point] = [[x - across * before, y - up * before], [toX + across * after, toY + up * after]];
      return [[from[0] + up, from[1] - across], [to[0] + up, to[1] - across], [to[0] - up, to[1] + across], [from[0] - up, from[1] + across]];
    });
  });
}

/** So many straight ones for a bent side come close enough to it. */
const STEPS = 8;

const steps = (side: [Point, Point, Point, Point]): [Point, Point][] => {
  const points = Array.from({ length: STEPS + 1 }, (_, index): Point => {
    const [to, left] = [index / STEPS, 1 - index / STEPS];
    const shares = [left ** 3, 3 * left ** 2 * to, 3 * left * to ** 2, to ** 3];
    return [0, 1].map((axis) => side.reduce((sum, point, count) => sum + point[axis]! * shares[count]!, 0)) as Point;
  });
  return points.slice(1).map((point, index) => [points[index]!, point]);
};
