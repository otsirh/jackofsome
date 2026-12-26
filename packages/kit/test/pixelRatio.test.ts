import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest';
import { onPixelRatio } from '../src/usePixelRatio.ts';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** A question to the browser about its screen. It says something only when the answer to it changes, and never what the ratio is. */
class Query extends EventTarget {
  constructor(private readonly asked: number, public matches: boolean) {
    super();
  }

  check(ratio: number): void {
    const matches = this.asked === ratio;
    if (matches === this.matches) return;
    this.matches = matches;
    this.dispatchEvent(new Event('change'));
  }
}

/** A window that can be dragged to a screen of another sharpness, or zoomed. Asked about the screen, Safari leaves its zoom out. */
function browser(screen: number, { isSafari = false } = {}) {
  let zoom = 1;
  const queries: Query[] = [];
  const answer = () => (isSafari ? screen : screen * zoom);
  const window = Object.assign(new EventTarget(), {
    devicePixelRatio: screen,
    matchMedia: (query: string) => {
      const asked = Number(/^\(resolution: ([\d.]+)dppx\)$/.exec(query)![1]);
      queries.push(new Query(asked, asked === answer()));
      return queries.at(-1)!;
    },
  });
  vi.stubGlobal('window', window);

  const frame = (hasNewSize: boolean, meanwhile = () => {}) => {
    window.devicePixelRatio = screen * zoom;
    if (hasNewSize) window.dispatchEvent(new Event('resize'));
    for (const query of [...queries]) query.check(answer());
    meanwhile();
    vi.runAllTimers();
  };
  return {
    queries,
    drag(to: number) {
      screen = to;
      frame(false);
    },
    /** `meanwhile` is what else there is to do before the browser is done with the frame. */
    zoom(to: number, meanwhile?: () => void) {
      zoom = to;
      frame(true, meanwhile);
    },
  };
}

test('every change of the pixel ratio is told once, also one back to where it was', () => {
  const { drag } = browser(1);
  const told: number[] = [];
  const stop = onPixelRatio(() => told.push(window.devicePixelRatio));
  for (const ratio of [2, 1, 1.100000023841858, 1.25, 2, 1]) drag(ratio);
  expect(told).toEqual([2, 1, 1.100000023841858, 1.25, 2, 1]);

  stop();
  drag(3);
  drag(1);
  expect(told).toHaveLength(6);
});

test.each([{ isSafari: false }, { isSafari: true }])('zooming is told once too, and another screen also while the browser is zoomed: %o', (which) => {
  const { drag, zoom } = browser(2, which);
  const told: number[] = [];
  onTestFinished(onPixelRatio(() => told.push(window.devicePixelRatio)));
  zoom(1.25);
  drag(1);
  // The window gets another size, and nothing else.
  zoom(1.25);
  zoom(1.5);
  drag(3);
  zoom(1);
  expect(told).toEqual([2.5, 1.25, 1.5, 4.5, 3]);
});

test('however many listen, the browser is asked once, and one who stops does not stop the others', () => {
  const { drag, queries } = browser(1);
  const told: string[] = [];
  const first = onPixelRatio(() => told.push('first'));
  const asked = queries.length;
  const second = onPixelRatio(() => told.push('second'));
  expect(queries).toHaveLength(asked);
  drag(2);
  expect(told).toEqual(['first', 'second']);

  first();
  drag(1);
  expect(told.slice(2)).toEqual(['second']);
  second();
  drag(2);
  expect(told).toHaveLength(3);

  // The next one to come asks anew.
  onTestFinished(onPixelRatio(() => told.push('third')));
  drag(1);
  expect(told.slice(3)).toEqual(['third']);
});

test('a new ratio is told after the new size that zooming gives the page, so that nothing is drawn for one of them alone', () => {
  const { zoom } = browser(1);
  const told: string[] = [];
  onTestFinished(onPixelRatio(() => told.push('ratio')));
  zoom(2, () => told.push('size'));
  expect(told).toEqual(['size', 'ratio']);
});
