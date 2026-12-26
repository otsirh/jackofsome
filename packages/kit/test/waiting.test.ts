import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { LoadError } from '../src/loading.ts';
import { untilHere, useMissing } from '../src/waiting.ts';

// There is no screen here, only what it would show.
vi.mock('react', async (original) => ({ ...(await original<object>()), useSyncExternalStore: (_: unknown, now: () => unknown) => now() }));

const FIRST_SCRIPT = '<script type="module" crossorigin src="/assets/index-old.js"></script>';
let isOnline: boolean;

beforeEach(() => {
  isOnline = true;
  vi.stubGlobal('document', { querySelector: () => ({}) });
  vi.stubGlobal('fetch', async () => {
    if (!isOnline) throw new TypeError('Failed to fetch');
    return new Response(FIRST_SCRIPT);
  });
});
afterEach(() => void vi.unstubAllGlobals());

/** A file of the site. */
const file = (name: string) => vi.fn(async () => {
  if (!isOnline) throw new TypeError('Failed to fetch');
  return name;
});
const reason = () => useMissing()?.reason;

test('what needs a file of the site waits until it is here, and meanwhile says why', async () => {
  isOnline = false;
  const letters = untilHere(file('letters'));
  const picture = untilHere(file('picture'));
  await vi.waitFor(() => expect(reason()).toBe('offline'));
  await expect(useMissing()!.again()).rejects.toBeInstanceOf(LoadError);
  expect(reason()).toBe('offline');

  isOnline = true;
  await useMissing()!.again();
  expect(await Promise.all([letters, picture])).toEqual(['letters', 'picture']);
  expect(reason()).toBeUndefined();
});

test('to try again is to ask also for what goes missing meanwhile', async () => {
  isOnline = false;
  let arrive = () => {};
  const first = untilHere(() => (isOnline ? new Promise<string>((resolve) => (arrive = () => resolve('first'))) : Promise.reject(new TypeError('Failed to fetch'))));
  await vi.waitFor(() => expect(reason()).toBe('offline'));
  isOnline = true;
  const again = useMissing()!.again();
  const late = vi.fn(async () => 'second').mockRejectedValueOnce(new TypeError('Failed to fetch')).mockRejectedValueOnce(new TypeError('Failed to fetch'));
  const second = untilHere(late);
  await vi.waitFor(() => expect(reason()).toBe('failed'));

  arrive();
  await again;
  expect(reason()).toBeUndefined();
  expect(await Promise.all([first, second])).toEqual(['first', 'second']);
});

test('a mistake in the code is not taken for a missing file', async () => {
  const mistake = new TypeError('x is not a function');
  await expect(untilHere(() => Promise.reject(mistake))).rejects.toBe(mistake);
  expect(reason()).toBeUndefined();
});

test('nobody is told of a file that nothing needs any more', async () => {
  isOnline = false;
  const closed = new AbortController();
  const letters = untilHere(file('letters'), closed.signal);
  await vi.waitFor(() => expect(reason()).toBe('offline'));
  closed.abort();
  await expect(letters).rejects.toBe(closed.signal.reason);
  expect(reason()).toBeUndefined();

  const load = file('picture');
  await expect(untilHere(load, closed.signal)).rejects.toBe(closed.signal.reason);
  expect(load).not.toHaveBeenCalled();
});

test('a failure that comes late does not bring back what is over', async () => {
  isOnline = false;
  const fail: (() => void)[] = [];
  const load = vi.fn(() => (isOnline ? Promise.resolve('letters') : new Promise<string>((_, reject) => fail.push(() => reject(new TypeError('Failed to fetch'))))));
  const letters = untilHere(load);
  fail.shift()!();
  await vi.waitFor(() => expect(reason()).toBe('offline'));
  // Asked for by itself, and before that has an answer, by the person.
  const { again } = useMissing()!;
  const slow = again().catch(() => {});
  isOnline = true;
  await again();
  expect(await letters).toBe('letters');

  isOnline = false;
  fail.shift()!();
  await slow;
  expect(reason()).toBeUndefined();
});
