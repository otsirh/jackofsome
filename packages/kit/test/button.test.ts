import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from 'vitest';

test('no button is switched off past the kit, or it would lose the focus', () => {
  const root = resolve(import.meta.dirname, '../../..');
  // From the name of an element to that of the next one, because `>` stands in every arrow function too.
  const switchedOff = globSync('{apps,packages,tools}/*/src/**/*.tsx', { cwd: root })
    .filter((file) => /<button\b(?:(?!<[a-z/]).)*?\sdisabled\b/is.test(readFileSync(resolve(root, file), 'utf8')));
  expect(switchedOff).toEqual(['packages/kit/src/Button.tsx']);
});
