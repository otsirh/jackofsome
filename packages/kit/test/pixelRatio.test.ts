import { afterEach, expect, test, vi } from 'vitest';
import { onPixelRatio } from '../src/usePixelRatio.ts';

afterEach(() => void vi.unstubAllGlobals());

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

/** A window that can be dragged to a screen of another sharpness, or zoomed. */
function browser(ratio: number) {
  const queries: Query[] = [];
  const window = {
    devicePixelRatio: ratio,
    matchMedia: (query: string) => {
      const asked = Number(/^\(resolution: ([\d.]+)dppx\)$/.exec(query)![1]);
      queries.push(new Query(asked, asked === window.devicePixelRatio));
      return queries.at(-1)!;
    },
  };
  vi.stubGlobal('window', window);
  return (ratio: number) => {
    window.devicePixelRatio = ratio;
    for (const query of [...queries]) query.check(ratio);
  };
}

test('every change of the pixel ratio is told once, also one back to where it was', () => {
  const change = browser(1);
  const told: number[] = [];
  const stop = onPixelRatio(() => told.push(window.devicePixelRatio));
  for (const ratio of [2, 1, 1.100000023841858, 1.25, 2, 1]) change(ratio);
  expect(told).toEqual([2, 1, 1.100000023841858, 1.25, 2, 1]);

  stop();
  change(3);
  change(1);
  expect(told).toHaveLength(6);
});
