import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { STAYS_HERE } from '../src/staysHere.ts';

test('no browser is to keep what somebody types, or to send it away', () => {
  const root = resolve(import.meta.dirname, '../../..');
  // Without `autocomplete="off"` a longer text stays on the disk, in the file with which a browser brings its tabs back,
  // also after the browser is closed. Without the others Edge sends it to Microsoft, and Chrome may send it to Google.
  const others = globSync('{apps,packages,tools}/*/src/**/*.tsx', { cwd: root }).flatMap((file) => (
    // From the name of an element to that of the next one, because `>` stands in every arrow function too.
    [...readFileSync(resolve(root, file), 'utf8').matchAll(/<(?:textarea|input)\b(?:(?!<[a-z/]).)*/gis)]
      .filter(([field]) => !/\btype=(?:"file"|"checkbox"|\{widget\.kind\})/.test(field) && !field.includes('{...STAYS_HERE}'))
      .map(([field]) => `${file}: ${field}`)
  ));
  expect(others).toEqual([]);
  // React knows only two of them by name.
  expect(renderToStaticMarkup(createElement('textarea', STAYS_HERE)).toLowerCase())
    .toBe('<textarea autocomplete="off" spellcheck="false" writingsuggestions="false"></textarea>');
});
