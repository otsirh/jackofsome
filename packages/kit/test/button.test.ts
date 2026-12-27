import { expect, test } from 'vitest';
import { filesOf, read } from './code.ts';

test('no button is switched off past the kit, or it would lose the focus', () => {
  // From the name of an element to that of the next one, because `>` stands in every arrow function too.
  const switchedOff = filesOf('{apps,packages,tools}/*/src/**/*.tsx').filter((file) => /<button\b(?:(?!<[a-z/]).)*?\sdisabled\b/is.test(read(file)));
  expect(switchedOff).toEqual(['packages/kit/src/Button.tsx']);
});
