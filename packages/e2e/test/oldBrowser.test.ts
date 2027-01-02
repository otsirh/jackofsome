import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { transformWithOxc } from 'vite';
import { expect, test } from 'vitest';
import { ageStyle, OLDEST } from '../src/oldBrowser.ts';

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

// `ageStyle()` does to a style what the oldest browsers do to it. There is no such browser here to hold it against.
test('an old browser leaves out of a style what it cannot read, and goes by the rest', () => {
  expect(ageStyle('.a,.b:has(.c){top:0}.d{top:0}')).toBe('.d{top:0}');
  expect(ageStyle('@media print{.a:not(:has(.b)){top:0}.c{top:0}}@media print{.d{top:0}}')).toBe('@media print{.c{top:0}}@media print{.d{top:0}}');
  // In these two it passes over the one that it does not know.
  for (const forgiving of ['.a:is(.b,.c:has(.d)){top:0}', ':where(.a:has(.b)) .c{top:0}']) expect(ageStyle(forgiving)).toBe(forgiving);

  expect(ageStyle('.a{color:red;color:light-dark(red,blue);top:0}')).toBe('.a{color:red;top:0}');
  // With a `var()` in it, it is found out only when the value is needed. By then what came before it is forgotten.
  expect(ageStyle('.a{color:red;color:color-mix(in oklab, var(--b), white 55%);top:0}')).toBe('.a{color:red;color:var(--nothing);top:0}');
  expect(ageStyle('.a{background:var(--b,color-mix(in oklab, var(--c) 7%, transparent)) 0 0}')).toBe('.a{background:var(--b,var(--nothing)) 0 0}');

  expect(ageStyle('.a{float:inline-start;top:0}')).toBe('.a{top:0}');
  // It knows the word, and does nothing by it.
  expect(ageStyle('.a{align-items:safe center}')).toBe('.a{align-items:center}');
  expect(ageStyle('.a{color:red;paint-order:stroke;margin:0}.b{paint-order:stroke}')).toBe('.a{color:red;margin:0}.b{}');
  expect(ageStyle('.a{color:light-dark(red,blue);paint-order:stroke}', { isSafari: true })).toBe('.a{paint-order:stroke}');
  const afloat = '.a{position:fixed;inset-inline:16px;width:fit-content;max-width:40rem}';
  expect(ageStyle(afloat)).toBe(afloat);
  expect(ageStyle(afloat, { isSafari: true })).toBe('.a{position:fixed;inset-inline:16px;width:max-content;max-width:min(100%,40rem)}');

  // A style can ask for what it needs.
  expect(ageStyle('@supports not selector(:has(a)){.a{top:0}}')).toBe('@media all{.a{top:0}}');
  expect(ageStyle('@supports (color:color-mix(in oklab, red, blue)){@media print{.a{top:0}}}')).toBe('@media not all{@media print{.a{top:0}}}');
  expect(ageStyle('@supports not (float: inline-start){.a{top:0}}')).toBe('@media all{.a{top:0}}');
  expect(ageStyle('@supports (display:grid){.a{top:0}}')).toBe('@supports (display:grid){.a{top:0}}');
});
