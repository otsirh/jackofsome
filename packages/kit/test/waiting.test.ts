import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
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

describe('what is long in coming', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  const pass = (seconds: number) => vi.advanceTimersByTimeAsync(seconds * 1000);
  /** A file of the site that says nothing until the test lets it come or fail. */
  function silent(name: string) {
    let [arrive, fail] = [() => {}, () => {}];
    const coming = new Promise<string>((resolve, reject) => {
      arrive = () => resolve(name);
      fail = () => reject(new TypeError('Failed to fetch'));
    });
    return { load: vi.fn(() => coming), arrive, fail };
  }

  test('is said to be so after ten seconds, and goes on by itself when it is here, however late', async () => {
    const { load, arrive } = silent('letters');
    const letters = untilHere(load);
    await pass(9);
    expect(reason()).toBeUndefined();
    await pass(1);
    expect(reason()).toBe('slow');
    await pass(600);
    expect(reason()).toBe('slow');

    arrive();
    expect(await letters).toBe('letters');
    expect(reason()).toBeUndefined();
    // Whoever has waited for so long has not begun anew.
    expect(load).toHaveBeenCalledTimes(1);
  });

  test('is not spoken of if it comes in time', async () => {
    const { load, arrive } = silent('letters');
    const letters = untilHere(load);
    await pass(9);
    arrive();
    await letters;
    await pass(60);
    expect(reason()).toBeUndefined();
  });

  test('may fail after all, and then can be asked for again', async () => {
    const { load, fail } = silent('letters');
    const letters = untilHere(load);
    await pass(10);
    isOnline = false;
    fail();
    await pass(0);
    expect(reason()).toBe('offline');

    isOnline = true;
    load.mockImplementation(async () => 'letters');
    await useMissing()!.again();
    expect(await letters).toBe('letters');
    expect(reason()).toBeUndefined();
  });

  test('is spoken of once, for all of it, until the last of it is here', async () => {
    const [letters, picture] = [silent('letters'), silent('picture')];
    const all = [untilHere(letters.load)];
    await pass(5);
    all.push(untilHere(picture.load));
    await pass(5);
    const said = useMissing();
    expect(reason()).toBe('slow');
    await pass(5);
    // The very same, so that nothing on the screen changes and nobody hears it twice.
    expect(useMissing()).toBe(said);

    letters.arrive();
    await pass(0);
    expect(useMissing()).toBe(said);
    picture.arrive();
    expect(await Promise.all(all)).toEqual(['letters', 'picture']);
    expect(reason()).toBeUndefined();
  });

  test('gives way to what has failed, and is neither asked for again nor waited for with that', async () => {
    const letters = silent('letters');
    const late = untilHere(letters.load);
    await pass(10);
    isOnline = false;
    const picture = file('picture');
    const lost = untilHere(picture);
    await pass(0);
    expect(reason()).toBe('offline');

    isOnline = true;
    await useMissing()!.again();
    expect(await lost).toBe('picture');
    expect(reason()).toBe('slow');
    expect(letters.load).toHaveBeenCalledTimes(1);
    letters.arrive();
    await late;
    expect(reason()).toBeUndefined();
  });

  test('is said to be so also when it was asked for again, in place of what was said before', async () => {
    isOnline = false;
    const load = vi.fn(file('letters'));
    const letters = untilHere(load);
    await pass(0);
    expect(reason()).toBe('offline');
    isOnline = true;
    const second = silent('letters');
    load.mockImplementation(second.load);
    const again = useMissing()!.again();
    // Without a connection the page asks every few seconds, and does not begin to count anew each time.
    await pass(5);
    void useMissing()!.again();
    await pass(4);
    expect(reason()).toBe('offline');
    await pass(1);
    expect(reason()).toBe('slow');
    second.arrive();
    await again;
    expect(await letters).toBe('letters');
    expect(reason()).toBeUndefined();
  });

  test('does not keep the one that failed from being tried again', async () => {
    isOnline = false;
    const [letters, picture] = [vi.fn(file('letters')), file('picture')];
    const both = Promise.all([untilHere(letters), untilHere(picture)]);
    await pass(0);
    const second = silent('letters');
    letters.mockImplementation(second.load);
    // One of the two is silent now, and the other one fails once more. The answer to that does not wait for the first.
    const answer = vi.fn();
    useMissing()!.again().catch(answer);
    await pass(0);
    expect(answer).toHaveBeenCalled();

    isOnline = true;
    void useMissing()!.again();
    second.arrive();
    expect(await both).toEqual(['letters', 'picture']);
    expect(reason()).toBeUndefined();
  });

  test('is not spoken of once nobody needs it any more', async () => {
    const [closed, left] = [new AbortController(), new AbortController()];
    const letters = untilHere(silent('letters').load, closed.signal);
    await pass(10);
    expect(reason()).toBe('slow');
    closed.abort();
    await expect(letters).rejects.toBe(closed.signal.reason);
    expect(reason()).toBeUndefined();

    const picture = untilHere(silent('picture').load, left.signal);
    await pass(9);
    left.abort();
    await expect(picture).rejects.toBe(left.signal.reason);
    await pass(60);
    expect(reason()).toBeUndefined();
  });

  test('has the site asked for something small now and then, or Chrome does not notice that a connection is dead', async () => {
    const asked = vi.fn(async (..._: [address: string, how: RequestInit]) => new Response());
    vi.stubGlobal('fetch', asked);
    const onTheirWay = () => asked.mock.calls.filter(([, { signal }]) => !signal!.aborted);
    const [letters, picture] = [silent('letters'), silent('picture')];
    const all = [untilHere(letters.load), untilHere(picture.load)];
    await pass(9);
    expect(asked).not.toHaveBeenCalled();
    await pass(1);
    // One question does for both.
    expect(onTheirWay()).toEqual([['/', expect.objectContaining({ method: 'HEAD', cache: 'no-store' })]]);
    // Again and again, because Chrome looks only if nothing has come for ten seconds by then. That it fails as well says nothing new.
    asked.mockClear();
    asked.mockRejectedValue(new TypeError('Failed to fetch'));
    await pass(10);
    expect(onTheirWay()).toHaveLength(1);

    letters.arrive();
    picture.arrive();
    await Promise.all(all);
    asked.mockClear();
    await pass(60);
    expect(asked).not.toHaveBeenCalled();
  });
});
