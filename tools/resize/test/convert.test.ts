import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { convert, type Settings } from '../src/convert.ts';

const settings: Settings = { type: 'image/jpeg', maxBytes: null, maxSide: null };

beforeEach(() => void vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Something that comes only when the test says so. */
function onItsWay<T>(thing: T) {
  let come!: () => void;
  const here = new Promise<T>((resolve) => (come = () => resolve(thing)));
  return { here, come };
}

/** Gives the photo up, and says how that ends. */
async function giveUp(file: File) {
  const stop = new AbortController();
  const work = convert(file, settings, true, stop.signal);
  const end = work.then(() => 'made', (error: unknown) => (error === stop.signal.reason ? 'given up' : error));
  stop.abort();
  await vi.advanceTimersByTimeAsync(3000);
  return Promise.race([end, 'nothing yet']);
}

test('a photo that is given up before it comes ends the wait for it, and is not opened if it comes after all', async () => {
  const open = vi.fn();
  vi.stubGlobal('createImageBitmap', open);
  const { here, come } = onItsWay(new ArrayBuffer(5));
  const file = Object.assign(new File(['photo'], 'far.jpg'), { arrayBuffer: () => here });
  expect(await giveUp(file)).toBe('given up');

  come();
  await new Promise((resolve) => setImmediate(resolve));
  // By now another one is being worked on, and there may be no room for the pixels of both.
  expect(open).not.toHaveBeenCalled();
});

test('a photo that opens only after it was given up lets go of its pixels at once', async () => {
  const close = vi.fn();
  const { here, come } = onItsWay({ width: 8000, height: 6000, close });
  const open = vi.fn(() => here);
  vi.stubGlobal('createImageBitmap', open);
  const stop = new AbortController();
  const work = convert(new File(['photo'], 'large.jpg'), settings, true, stop.signal);
  await vi.waitFor(() => expect(open).toHaveBeenCalled());
  stop.abort();
  come();
  await expect(work).rejects.toBe(stop.signal.reason);
  expect(close).toHaveBeenCalled();
});
