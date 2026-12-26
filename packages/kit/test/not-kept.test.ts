import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from 'vitest';

test('no browser is to keep what somebody types', () => {
  const root = resolve(import.meta.dirname, '../../..');
  // Without `autocomplete="off"` a longer text stays on the disk, in the file with which a browser brings its tabs back,
  // also after the browser is closed.
  const kept = globSync('{apps,packages,tools}/*/src/**/*.tsx', { cwd: root }).flatMap((file) => (
    // From the name of an element to that of the next one, because `>` stands in every arrow function too.
    [...readFileSync(resolve(root, file), 'utf8').matchAll(/<(?:textarea|input)\b(?:(?!<[a-z/]).)*/gis)]
      .filter(([field]) => !/\btype=(?:"file"|"checkbox"|\{widget\.kind\})/.test(field) && !field.includes('autoComplete="off"'))
      .map(([field]) => `${file}: ${field}`)
  ));
  expect(kept).toEqual([]);
});
