import { expect, test } from 'vitest';
import { filesOf, read } from '../../kit/test/code.ts';

/**
 * pdf.js comes in two builds. The default one is written for the newest browsers only: in an older one it fails, and no
 * PDF opens. The tests in an old browser would catch that where they go, and this one everywhere.
 */
test('pdf.js is only ever imported as its build for older browsers', () => {
  const imports = filesOf('{apps,packages,tools}/*/{src,test}/**/*.{ts,tsx}').flatMap((file) =>
    [...read(file).matchAll(/(?:from|import)\s*\(?\s*['"](pdfjs-dist[^'"]*)['"]/g)].map((match) => `${file}: ${match[1]}`));
  expect(imports).toContain('packages/pdf/src/pdfjs.ts: pdfjs-dist/legacy/build/pdf.mjs');
  expect(imports.filter((entry) => !entry.includes(': pdfjs-dist/legacy/'))).toEqual([]);
});
