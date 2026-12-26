import { expect, test, vi } from 'vitest';
import { breathe } from '../src/breathe.ts';

const work = (milliseconds: number) => {
  for (const start = performance.now(); performance.now() - start < milliseconds;);
};

test('during long work, everything else gets its turn now and then', async () => {
  let turns = 0;
  const others = setInterval(() => turns++, 1);
  for (let step = 0; step < 30; step++) {
    // Nothing here waits for anything, so without the breaths there would be no turn at all.
    work(10);
    await breathe();
  }
  clearInterval(others);
  expect(turns).toBeGreaterThan(1);
});

test('steps that take next to no time do not wait for one after each', async () => {
  const breaths = vi.spyOn(globalThis, 'MessageChannel');
  const start = performance.now();
  for (let step = 0; step < 10_000; step++) await breathe();
  expect(breaths.mock.calls.length).toBeLessThanOrEqual(1 + (performance.now() - start) / 50);
});
