/**
 * Promises that hold for whatever somebody brings along. Examples check what somebody thought of. Here inputs are made up
 * by chance, many of them, and always the same ones, so that `npm test` says the same twice. `SEED=5 npm test random`
 * begins with other ones, and with `SECONDS=60` every promise is tried for that long.
 */
import { Worker } from 'node:worker_threads';
import { test } from 'vitest';
import { dice } from '../../image/test/files.ts';

/** Gives a number from 0 up to `below`. The smaller the numbers, the smaller and plainer should be what is made of them. */
export type Next = (below: number) => number;

interface Promised<Input> {
  /** How many inputs are tried in an ordinary run. */
  rounds: number;
  /** Makes one up, as plain data: when the promise is broken, this is what somebody gets to read. */
  make: (next: Next) => Input;
  /** Throws if the promise is broken. */
  keep: (input: Input) => unknown;
}

export const any = <T>(next: Next, list: ArrayLike<T>): T => list[next(list.length)]!;
/** Up to `most` of something, and at least `least`. */
export const several = <T>(next: Next, most: number, one: (index: number) => T, least = 0): T[] =>
  Array.from({ length: least + next(most - least + 1) }, (_, index) => one(index));

/** Every character that could be taken for another one, or for nothing, by its number. */
export const spelled = (value: unknown): string =>
  JSON.stringify(value).replace(/[^ -~]/g, (unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, '0')}`);

/** In seconds. What takes longer than this with one input has no end, as far as anybody at a screen can tell. */
const PATIENCE = 30;

/**
 * Code that goes round and round never returns to the test, and then nobody would learn what it was given. So a thread of
 * its own looks on, names the input and ends the process: nothing else can.
 */
function lookOn(what: string, patience: number) {
  const now = new Float64Array(new SharedArrayBuffer(16));
  const thread = new Worker(`
    const { now, what, patience } = require('node:worker_threads').workerData;
    setInterval(() => {
      if (Date.now() - now[1] < patience * 1000) return;
      require('node:fs').writeSync(2, 'No end after ' + patience + ' seconds: ' + what + '. SEED=' + now[0] + ' begins with it.\\n');
      process.kill(process.pid, 'SIGKILL');
    }, patience * 100);
  `, { eval: true, execArgv: [], workerData: { now, what, patience } });
  return { begin: (seed: number) => now.set([seed, Date.now()]), end: () => thread.terminate() };
}

/** The first input that breaks a promise, and what is left of it without all that does not matter. */
export async function broken<Input>({ rounds, make, keep }: Promised<Input>, { what = '', first = 1, seconds = 0, patience = PATIENCE } = {}) {
  const watch = lookOn(what, patience);
  const until = Date.now() + seconds * 1000;
  /** Makes an input of these numbers, and then of zeros. Returns the numbers that were used if the promise does not hold. */
  const attempt = async (seed: number, roll: Next) => {
    const numbers: number[] = [];
    const input = make((below) => {
      numbers.push(roll(below));
      return numbers.at(-1)!;
    });
    watch.begin(seed);
    try {
      await keep(input);
      return null;
    } catch (error) {
      return { seed, input, error, numbers: numbers.slice(0, numbers.findLastIndex(Boolean) + 1) };
    }
  };
  try {
    for (let round = 0; round < rounds || Date.now() < until; round++) {
      let found = await attempt(first + round, dice(Math.imul(first + round, 0x9e3779b1)));
      if (!found) continue;
      const { seed } = found;
      // First without some of the numbers, from half of them down to a single one, and then with smaller ones.
      const enough = Date.now() + 10_000;
      const isBrokenBy = async (numbers: number[]) => {
        const rest = numbers.values();
        const smaller = Date.now() < enough ? await attempt(seed, (below) => (rest.next().value ?? 0) % below) : null;
        found = smaller ?? found;
        return Boolean(smaller);
      };
      for (let before = Infinity, sum = 0; sum < before;) {
        before = sum || Infinity;
        for (let size = found.numbers.length; size > 0; size >>= 1) {
          for (let end = found.numbers.length; end > 0; end -= size) await isBrokenBy(found.numbers.toSpliced(Math.max(0, end - size), size));
        }
        for (let at = 0; at < found.numbers.length; at++) {
          for (let less = found.numbers[at]!; less > 0;) {
            if (!await isBrokenBy(found.numbers.with(at, found.numbers[at]! - less))) less >>= 1;
            else less = Math.min(less, found.numbers[at] ?? 0);
          }
        }
        sum = found.numbers.reduce((all, number) => all + number + 1, 1);
      }
      return { ...found, rounds: round + 1 };
    }
    return null;
  } finally {
    await watch.end();
  }
}

const [FIRST, SECONDS] = [Number(process.env.SEED ?? 1), Number(process.env.SECONDS ?? 0)];

export function promise<Input>(what: string, promised: Promised<Input>): void {
  test(what, { timeout: (SECONDS + 2 * PATIENCE) * 1000 }, async () => {
    const found = await broken(promised, { what, first: FIRST, seconds: SECONDS });
    if (found) throw new Error(`Broken. SEED=${found.seed} begins with it, and this much of it is enough: ${spelled(found.input).slice(0, 5000)}`, { cause: found.error });
  });
}
