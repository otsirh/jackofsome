import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { transformWithOxc } from 'vite';
import { expect, test } from 'vitest';
import { OLDEST } from '../src/oldBrowser.ts';

/** Whether the oldest browsers can read a script at all. If they cannot, it has to be written in another way for them. */
async function isReadable(script: string): Promise<boolean> {
  const oldest = Object.entries(OLDEST).map(([browser, version]) => browser + version);
  const [forThem, forToday] = await Promise.all([oldest, 'esnext'].map((target) => transformWithOxc(script, 'script.mjs', { target, sourcemap: false })));
  return forThem!.code === forToday!.code;
}

// `ageBrowser()` takes functions away. Syntax cannot be taken away: a new browser goes on reading what an old one gives up on.
test('the worker of pdf.js, which the build does not touch, can be read by the oldest browsers', async () => {
  const worker = createRequire(import.meta.url).resolve('pdfjs-dist/legacy/build/pdf.worker.min.mjs');
  expect(await isReadable(readFileSync(worker, 'utf8'))).toBe(true);
  // And this is what it looks like when they cannot.
  expect(await isReadable('export const letter = /[\\p{L}--[a-z]]/v;')).toBe(false);
  expect(await isReadable('export const read = () => { using file = open(); return file.text; };')).toBe(false);
});
