import { expect, test } from 'vitest';
import { breaths } from '../src/breath.ts';

test('during long work, everything else gets its turn now and then', async () => {
  let turns = 0;
  const others = setInterval(() => turns++, 1);
  const breathe = breaths();
  for (let step = 0; step < 30; step++) {
    // Nothing here waits for anything, so without the breaths there would be no turn at all.
    for (const start = performance.now(); performance.now() - start < 10;);
    await breathe();
  }
  clearInterval(others);
  expect(turns).toBeGreaterThan(1);
});
