import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from 'vitest';

const ROOT = resolve(import.meta.dirname, '../../..');

/**
 * pdf.js comes in two builds. The default one is written for the newest browsers
 * only: in an older one it fails, and every PDF is turned away as damaged. Nothing
 * else would catch that, because the tests and our own browsers are new enough.
 */
test('pdf.js is only ever imported as its build for older browsers', () => {
  const imports = globSync('{apps,packages,tools}/*/{src,test}/**/*.{ts,tsx}', { cwd: ROOT }).flatMap((file) => {
    const source = readFileSync(resolve(ROOT, file), 'utf8');
    return [...source.matchAll(/(?:from|import)\s*\(?\s*['"](pdfjs-dist[^'"]*)['"]/g)].map((match) => `${file}: ${match[1]}`);
  });
  expect(imports).toContain('packages/pdf/src/open.ts: pdfjs-dist/legacy/build/pdf.mjs');
  expect(imports.filter((entry) => !entry.includes(': pdfjs-dist/legacy/'))).toEqual([]);
});
