import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { watchNear } from '../src/watchNear.ts';

/** What a browser says of an element: whether it is near, and how wide it was at that moment. 0 is for one that is in no place. */
type Said = [isIntersecting: boolean, width: number];

/** How often the browser was asked, and is now. */
let asked = 0;
let isAsked = false;
let margin: string | undefined;
let say: (...said: Said[]) => void;

beforeEach(() => {
  [asked, isAsked, margin] = [0, false, undefined];
  vi.stubGlobal('IntersectionObserver', class {
    constructor(tell: (entries: object[]) => void, options: IntersectionObserverInit) {
      margin = options.rootMargin;
      say = (...said) => tell(said.map(([isIntersecting, width]) => ({ isIntersecting, boundingClientRect: { width } })));
    }

    observe() {
      asked++;
      isAsked = true;
    }

    unobserve() {
      isAsked = false;
    }

    disconnect() {
      isAsked = false;
    }
  });
});
afterEach(() => void vi.unstubAllGlobals());

/** An element that is so wide, or in no place at all. */
const element = (width: number) => ({ getBoundingClientRect: () => ({ width }) }) as Element;

test('what is near is told, and what is no more', () => {
  const told = vi.fn();
  const stop = watchNear(element(100), 800, told);
  expect(margin).toBe('800px 0px');
  say([true, 100]);
  say([false, 100]);
  expect(told.mock.calls).toEqual([[true], [false]]);
  stop();
  expect(isAsked).toBe(false);
});

test('of several things that are said at once, the last one counts', () => {
  const told = vi.fn();
  watchNear(element(100), 800, told);
  say([false, 100], [true, 100]);
  say([true, 100], [false, 100]);
  say([false, 100], [true, 100], [false, 100], [true, 100]);
  expect(told.mock.calls).toEqual([[true], [false], [true]]);
});

test('what was only put at another place in its list is not gone', () => {
  const told = vi.fn();
  watchNear(element(100), 800, told);
  say([true, 100]);
  // That is what Chrome 109 says of it.
  say([false, 0]);
  expect(told.mock.calls).toEqual([[true]]);
  // Its new place may be far from the screen, so the browser is asked again. It answers anew whatever it said before.
  expect({ asked, isAsked }).toEqual({ asked: 2, isAsked: true });
  say([false, 100]);
  expect(told.mock.calls).toEqual([[true], [false]]);
});

test('what is hidden is not near, and nobody asks for ever', () => {
  const told = vi.fn();
  watchNear(element(0), 800, told);
  say([false, 0]);
  expect(told.mock.calls).toEqual([[false]]);
  expect(asked).toBe(1);
});
