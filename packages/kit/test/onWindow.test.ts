import { beforeEach, expect, test, vi } from 'vitest';

let onWindow: typeof import('../src/onWindow.ts').onWindow;
/** How many listeners there are on the window. */
let count: number;

beforeEach(async () => {
  const window = new EventTarget();
  count = 0;
  const { addEventListener, removeEventListener } = window;
  window.addEventListener = (...all) => (count++, addEventListener.apply(window, all));
  window.removeEventListener = (...all) => (count--, removeEventListener.apply(window, all));
  vi.stubGlobal('window', window);
  // What was asked for in one test is not asked for in the next.
  vi.resetModules();
  ({ onWindow } = await import('../src/onWindow.ts'));
  return () => void vi.unstubAllGlobals();
});
const move = () => window.dispatchEvent(new Event('pointermove'));

test('a thousand that wait for the same thing have one listener between them, and none once they have gone', () => {
  const pages = Array.from({ length: 1000 }, () => vi.fn());
  const stops = pages.map((page) => onWindow('pointermove', page));
  expect(count).toBe(1);
  move();
  for (const page of pages) expect(page).toHaveBeenCalledTimes(1);

  stops[0]!();
  move();
  expect([pages[0], pages[1]].map((page) => page!.mock.calls.length)).toEqual([1, 2]);
  for (const stop of stops.slice(1)) stop();
  expect(count).toBe(0);
  move();
  expect(pages[1]).toHaveBeenCalledTimes(2);

  // And from the beginning again, with other pages.
  onWindow('pointermove', pages[2]!);
  expect(count).toBe(1);
  move();
  expect(pages[2]).toHaveBeenCalledTimes(3);
});

test('what several ask for is done once, for as long as there is one of them', () => {
  const act = vi.fn();
  const [first, second] = [onWindow('pointermove', act), onWindow('pointermove', act)];
  move();
  expect(act).toHaveBeenCalledTimes(1);
  first();
  move();
  expect(act).toHaveBeenCalledTimes(2);
  second();
  move();
  expect(act).toHaveBeenCalledTimes(2);
  expect(count).toBe(0);
});

test('whoever stops while it is told does not keep it from the others', () => {
  const done: string[] = [];
  const stop = onWindow('pointermove', () => {
    done.push('first');
    stop();
  });
  onWindow('pointermove', () => void done.push('second'));
  move();
  move();
  expect(done).toEqual(['first', 'second', 'second']);
});
