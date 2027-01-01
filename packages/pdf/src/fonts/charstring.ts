import type { Box } from '../copy/geometry.ts';

/** How a letter of a CFF font is drawn, in one piece. */
export interface Outline {
  /** The commands, without the width that may come first. */
  commands: Uint8Array;
  /** How far it is to the next letter. Undefined if it says nothing of it. */
  width?: number;
  /** All the points that its lines go through or are drawn by. Undefined if it has none. */
  box?: Box;
  /** The codes of two other letters that it is put together from, in the standard encoding. */
  parts?: [letter: number, accent: number];
}

/** Commands that several letters share. */
export type Shared = readonly Uint8Array[];

/** The number of a shared piece is written from the middle of the list, so that it takes fewer bytes. */
const biasOf = ({ length }: Shared) => (length < 1240 ? 107 : length < 33900 ? 1131 : 32768);

/** The commands for stems come with pairs of numbers, one for each stem. */
const STEMS = new Set([1, 3, 18, 23]);
/** More steps than any letter has. Ten pieces may each have the next one in it a hundred times, and that would never end. */
export const MANY_STEPS = 100_000;
/** How many numbers these take. If there is one more before the first of them, that is the width. */
const MOVES = new Map([[21, 2], [22, 1], [4, 1]]);

/**
 * Follows the commands that draw a letter (Adobe Technical Note 5177), and puts those that it shares with others in their place.
 * A program keeps of the shared ones those that the letters of a document need, and so they would tell of letters that are gone.
 * Throws if there is something in it that only a whole interpreter could follow.
 */
export function inOnePiece(start: Uint8Array, own: Shared, ofAll: Shared): Outline {
  const written: Uint8Array[] = [];
  let args: number[] = [];
  let asWritten: Uint8Array[] = [];
  let stems = 0;
  let width: number | undefined;
  let isFirst = true;
  let steps = 0;
  let parts: Outline['parts'];
  let [x, y] = [0, 0];
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity];

  const go = (dx = 0, dy = 0) => {
    x += dx;
    y += dy;
    [box[0], box[1], box[2], box[3]] = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)];
  };
  /** Only before the first command there may be a number too many. */
  const takeWidth = (hasMore: boolean) => {
    if (isFirst && hasMore) {
      width = args.shift();
      asWritten.shift();
    }
    isFirst = false;
  };
  const write = (...command: number[]) => {
    written.push(...asWritten, Uint8Array.from(command));
    args = [];
    asWritten = [];
  };
  const call = (shared: Shared, depth: number): boolean => {
    const piece = shared[(args.pop() ?? NaN) + biasOf(shared)];
    asWritten.pop();
    if (!piece || depth > 10) throw new Error('A piece of this letter is missing');
    return follow(piece, depth + 1);
  };

  /** Gives back whether the letter has ended. */
  const follow = (code: Uint8Array, depth: number): boolean => {
    for (let at = 0; at < code.length;) {
      const from = at;
      const op = code[at++]!;
      if (++steps > MANY_STEPS) throw new Error('This letter has no end');
      if (op === 28 || op >= 32) {
        at += op === 28 ? 2 : op < 247 ? 0 : op < 255 ? 1 : 4;
        if (at > code.length) throw new Error('A number of this letter is cut off');
        args.push(numberAt(code, from));
        asWritten.push(code.subarray(from, at));
      } else if (STEMS.has(op)) {
        takeWidth(args.length % 2 === 1);
        stems += args.length >> 1;
        write(op);
      } else if (op === 19 || op === 20) {
        // Stems may be listed right before it, without a command of their own.
        takeWidth(args.length % 2 === 1);
        stems += args.length >> 1;
        const mask = code.subarray(at, (at += (stems + 7) >> 3));
        write(op, ...mask);
      } else if (MOVES.has(op)) {
        takeWidth(args.length > MOVES.get(op)!);
        if (op === 21) go(args[0], args[1]);
        else if (op === 22) go(args[0]);
        else go(0, args[0]);
        write(op);
      } else if (op === 10 || op === 29) {
        if (call(op === 10 ? own : ofAll, depth)) return true;
      } else if (op === 11) {
        return false;
      } else if (op === 14) {
        takeWidth(args.length === 1 || args.length === 5);
        if (args.length >= 4) parts = [args.at(-2)!, args.at(-1)!];
        write(op);
        return true;
      } else if (op === 12) {
        const second = code[at++]!;
        if (!FLEXES.has(second)) throw new Error('This letter does sums');
        FLEXES.get(second)!(args, go);
        write(op, second);
      } else if (LINES.has(op)) {
        LINES.get(op)!(args, go);
        write(op);
      } else {
        throw new Error(`No letter has a command ${op}`);
      }
    }
    return false;
  };
  if (!follow(start, 0)) write(14);
  return { commands: together(written), width, box: box[0] === Infinity ? undefined : box, parts };
}

export function together(pieces: readonly Uint8Array[]): Uint8Array {
  const all = new Uint8Array(pieces.reduce((sum, { length }) => sum + length, 0));
  let at = 0;
  for (const piece of pieces) {
    all.set(piece, at);
    at += piece.length;
  }
  return all;
}

function numberAt(code: Uint8Array, at: number): number {
  const [first, second, third] = [code[at]!, code[at + 1]!, code[at + 2]!];
  if (first === 28) return ((second << 24) | (third << 16)) >> 16;
  if (first < 247) return first - 139;
  if (first < 251) return (first - 247) * 256 + second + 108;
  if (first < 255) return -(first - 251) * 256 - second - 108;
  return ((second << 24) | (third << 16) | (code[at + 3]! << 8) | code[at + 4]!) / 65536;
}

/** A number as it is written for a letter. */
export function inCharstring(value: number): Uint8Array {
  const whole = Math.round(value);
  if (Math.abs(value - whole) > 1e-6) {
    const fixed = Math.round(value * 65536);
    return Uint8Array.of(255, fixed >> 24, fixed >> 16, fixed >> 8, fixed);
  }
  if (Math.abs(whole) <= 107) return Uint8Array.of(whole + 139);
  return Uint8Array.of(28, whole >> 8, whole);
}

type Go = (dx?: number, dy?: number) => void;
type Draws = (args: readonly number[], go: Go) => void;

/** Curves one after the other, each by three steps. */
const curves = (args: readonly number[], go: Go, from = 0, to = args.length) => {
  for (let at = from; at + 1 < to; at += 2) go(args[at], args[at + 1]);
};
/** Lines to the side and up, in turns. */
const turning = (isUp: boolean): Draws => (args, go) => args.forEach((step, index) => ((index % 2 === 1) === isUp ? go(step) : go(0, step)));
/** Curves that begin straight up or to the side, and end the other way, in turns. */
const bending = (isUp: boolean): Draws => (args, go) => {
  const last = args.length % 4 === 1 ? args.length - 1 : args.length;
  for (let at = 0, goesUp = isUp; at + 3 < last; at += 4, goesUp = !goesUp) {
    const [first, dx, dy, end] = args.slice(at, at + 4) as [number, number, number, number];
    // Only the last one may end at a slant.
    const slant = at + 4 === last && last < args.length ? args[last]! : 0;
    go(...(goesUp ? [0, first] : [first]));
    go(dx, dy);
    go(...(goesUp ? [end, slant] : [slant, end]));
  }
};
/** Curves that begin and end straight up, or to the side. */
const running = (isUp: boolean): Draws => (args, go) => {
  const odd = args.length % 4 === 1 ? 1 : 0;
  for (let at = odd; at + 3 < args.length; at += 4) {
    const aside = at === odd && odd ? args[0]! : 0;
    go(...(isUp ? [aside, args[at]!] : [args[at]!, aside]));
    go(args[at + 1], args[at + 2]);
    go(...(isUp ? [0, args[at + 3]!] : [args[at + 3]!]));
  }
};

const LINES: ReadonlyMap<number, Draws> = new Map([
  [5, curves], [8, curves], [24, curves], [25, curves],
  [6, turning(false)], [7, turning(true)], [26, running(true)], [27, running(false)], [30, bending(true)], [31, bending(false)],
]);

/** Shallow curves, drawn as a straight line where the dots are large, and a command of old fonts that does nothing. */
const FLEXES: ReadonlyMap<number, Draws> = new Map<number, Draws>([
  [0, () => {}],
  [34, ([a, b, c, d, e, f, g], go) => [[a], [b, c], [d], [e], [f, -c!], [g]].forEach(([dx, dy]) => go(dx, dy))],
  [35, (args, go) => curves(args, go, 0, 12)],
  [36, ([a, b, c, d, e, f, g, h, i], go) => [[a, b], [c, d], [e], [f], [g, h], [i, -(b! + d! + h!)]].forEach(([dx, dy]) => go(dx, dy))],
  [37, (args, go) => {
    curves(args, go, 0, 10);
    const [dx, dy] = [0, 1].map((side) => args.slice(0, 10).reduce((sum, step, index) => (index % 2 === side ? sum + step : sum), 0)) as [number, number];
    go(...(Math.abs(dx) > Math.abs(dy) ? [args[10]!, -dy] : [-dx, args[10]!]));
  }],
]);
