import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { FewOpen, type Kept } from '../src/fewOpen.ts';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const never = new AbortController().signal;
const nameOf = async ({ doc }: Opened) => doc;
/** All that can happen without any time going by. */
const settle = () => vi.advanceTimersByTimeAsync(0);

interface Opened {
  doc: string;
  close: () => void;
}

/** Documents of which no more than `most` are to be open. Each is known by its name. */
function documents(most: number) {
  const few = new FewOpen<Opened>(most);
  const open: string[] = [];
  /** How often each was opened again. */
  const again: Record<string, number> = {};
  const opened = (doc: string): Opened => {
    open.push(doc);
    return { doc, close: () => void open.splice(open.indexOf(doc), 1) };
  };
  const add = (doc: string, reopen = async () => opened(doc)) => few.add(opened(doc), async (_, instead) => {
    again[doc] = (again[doc] ?? 0) + 1;
    (await instead)?.close();
    return reopen();
  });
  return { add, open, again, opened };
}

/** Somebody who is at work with a document until `done()`. */
function atWork(kept: Kept<Opened>, givenUp: AbortSignal = never) {
  let hasBegun = false;
  let done = () => {};
  const work = new Promise<void>((resolve) => (done = resolve));
  const over = kept.use(async () => {
    hasBegun = true;
    await work;
  }, givenUp);
  over.catch(() => {});
  return { done, over, hasBegun: () => hasBegun };
}

test('the one that nobody has needed for longest is closed, and it opens again once it is needed', async () => {
  const { add, open, again } = documents(3);
  const [a, b, c] = ['a', 'b', 'c'].map((name) => add(name));
  expect(open).toEqual(['a', 'b', 'c']);
  expect(await a!.use(nameOf, never)).toBe('a');
  add('d');
  await settle();
  expect(open).toEqual(['a', 'c', 'd']);
  expect(await b!.use(nameOf, never)).toBe('b');
  await settle();
  expect(open).toEqual(['a', 'd', 'b']);
  expect(await a!.use(nameOf, never)).toBe('a');
  await c!.use(async () => {}, never);
  expect(again).toEqual({ b: 1, c: 1 });
});

test('one that somebody is at work with stays open, and whoever needs another waits until one of them is done', async () => {
  const { add, open } = documents(2);
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((name) => add(name));
  const [first, second, third, fourth] = [a!, b!, c!, d!].map((kept) => atWork(kept));
  await settle();
  // The last two are open, so they can begin, and are not closed for the first two, who were quicker to ask.
  expect([first, second, third, fourth].map((work) => work!.hasBegun())).toEqual([false, false, true, true]);
  expect(open).toEqual(['c', 'd']);
  third!.done();
  await settle();
  expect(open).toEqual(['d', 'a']);
  expect([first!.hasBegun(), second!.hasBegun()]).toEqual([true, false]);
  fourth!.done();
  await settle();
  expect(open).toEqual(['a', 'b']);
});

test('a file that comes in while all are at work is open until its first page has been drawn', async () => {
  const { add, open, again } = documents(2);
  const busy = ['a', 'b'].map((name) => atWork(add(name)));
  const c = add('c');
  await settle();
  expect(open).toEqual(['a', 'b', 'c']);
  await c.use(async () => {}, never);
  expect(again).toEqual({});
  await settle();
  expect(open).toEqual(['a', 'b']);
  busy.forEach(({ done }) => done());
});

test('the pages of one document are worked on together, and it is opened once for all of them', async () => {
  const { add, open, again } = documents(1);
  const [a, b] = ['a', 'b'].map((name) => add(name));
  const pages = [b!, a!, a!, b!, a!].map((kept) => atWork(kept));
  const begun = () => pages.map((page) => page.hasBegun());
  await settle();
  // The fourth has no need to wait for those that came before it: what it needs is open.
  expect(begun()).toEqual([true, false, false, true, false]);
  pages[0]!.done();
  await settle();
  expect(open).toEqual(['b']);
  pages[3]!.done();
  await settle();
  expect(begun()).toEqual([true, true, true, true, true]);
  expect(open).toEqual(['a']);
  expect(again).toEqual({ a: 1 });
});

test('nothing is opened for somebody who does not wait any more, and nothing is done for them with what has opened', async () => {
  const { add, open, again } = documents(1);
  const [a, b, c] = ['a', 'b', 'c'].map((name) => add(name));
  const busy = atWork(c!);
  const [waiting, late] = [new AbortController(), new AbortController()];
  const [gone, other] = [atWork(a!, waiting.signal), atWork(b!, late.signal)];
  waiting.abort();
  await expect(gone.over).rejects.toThrow();
  busy.done();
  // By the time that it is open, this one has left too.
  await busy.over;
  late.abort();
  await expect(other.over).rejects.toThrow();
  expect(other.hasBegun()).toBe(false);
  expect(again).toEqual({ b: 1 });
  expect(open).toEqual(['b']);
  await expect(a!.use(async () => {}, waiting.signal)).rejects.toThrow();
  expect(again).toEqual({ b: 1 });
});

test('whatever keeps those that are open at work for long, the others have their turn', async () => {
  const { add, open } = documents(2);
  const [a, b, c, d, e] = ['a', 'b', 'c', 'd', 'e'].map((name) => add(name));
  const stuck = [a!, b!].map((kept) => atWork(kept));
  await settle();
  const quick = [c!, d!, e!].map((kept) => kept.use(nameOf, never));
  await vi.advanceTimersByTimeAsync(4000);
  expect(open).toEqual(['a', 'b']);
  await vi.advanceTimersByTimeAsync(1000);
  expect(await Promise.all(quick)).toEqual(['c', 'd', 'e']);
  // One of the others stays, in the place of the first that is stuck, and no longer than that is.
  expect(open).toEqual(['a', 'b', 'e']);
  stuck[0]!.done();
  await settle();
  expect(open).toHaveLength(2);
  stuck[1]!.done();
});

test('a document that does not open fails for whoever needs it, is tried anew the next time, and takes the place of nobody', async () => {
  const { add, open, opened } = documents(1);
  let isBroken = true;
  const a = add('a', async () => {
    if (isBroken) throw new Error('No room');
    return opened('a');
  });
  const b = add('b');
  const [first, second] = [a.use(nameOf, never), b.use(nameOf, never)];
  await expect(first).rejects.toThrow('No room');
  expect(await second).toBe('b');
  isBroken = false;
  expect(await a.use(nameOf, never)).toBe('a');
  expect(open).toEqual(['a']);
});

test('once the person has left, all are closed, also one that is open only then', async () => {
  let arrive = () => {};
  const { add, open, opened } = documents(2);
  const a = add('a', () => new Promise((resolve) => (arrive = () => resolve(opened('a')))));
  const others = ['b', 'c'].map((name) => add(name));
  const leaving = new AbortController();
  const drawing = atWork(a, leaving.signal);
  for (const kept of [a, ...others]) kept.close();
  leaving.abort();
  await settle();
  expect(open).toEqual([]);
  arrive();
  await expect(drawing.over).rejects.toThrow();
  expect(drawing.hasBegun()).toBe(false);
  expect(open).toEqual([]);
});
