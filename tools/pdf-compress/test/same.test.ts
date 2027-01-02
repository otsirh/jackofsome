import '../../../packages/pdf/test/ownWorker.ts';
import { expect, test } from 'vitest';
import { codec, jpeg, make, n, noise, run, shownOn, texts } from './helpers.ts';

/** Invoices put together into one file by a program that takes no trouble: every page brings its own font, and its own logo. */
const invoices = (pages: number) => make((doc) => {
  for (let index = 0; index < pages; index++) {
    const file = doc.context.register(doc.context.stream(noise(20_000), { Length1: 20_000 }));
    const descriptor = doc.context.register(doc.context.obj({ Type: 'FontDescriptor', FontName: 'Own', Flags: 32, FontFile2: file }));
    const font = doc.context.register(doc.context.obj({ Type: 'Font', Subtype: 'TrueType', BaseFont: 'Own', Encoding: 'WinAnsiEncoding', FontDescriptor: descriptor }));
    const page = doc.addPage([595, 842]);
    page.node.set(n('Contents'), doc.context.register(doc.context.flateStream(`q 200 0 0 150 60 660 cm /Logo Do Q BT /F1 12 Tf 60 600 Td (Invoice ${index + 1}) Tj ET`)));
    page.node.set(n('Resources'), doc.context.obj({ Font: { F1: font }, XObject: { Logo: jpeg(doc, 1600, 1200, 40_000) } }));
  }
});

test('what every page has a copy of counts once, before any picture loses anything for it', async () => {
  const source = await invoices(40);
  expect(source.length).toBeGreaterThan(40 * 60_000);
  const { recode, calls } = codec();
  const result = await run(source, 100_000, recode);
  expect(result.size).toBeLessThan(75_000);
  expect(result.recoded).toBe(0);
  expect(calls).toEqual([]);
  expect(await texts(result.file)).toEqual(Array.from({ length: 40 }, (_, index) => `Invoice ${index + 1}`));
});

test('a picture that every page has a copy of is stored again once, and every page shows the new one', async () => {
  const { recode, calls } = codec();
  const result = await run(await invoices(12), 50_000, recode);
  expect(result.size).toBeLessThanOrEqual(50_000);
  expect(result.recoded).toBe(1);
  expect(calls).toHaveLength(result.passes.length);
  const [first, ...others] = await Promise.all(Array.from({ length: 12 }, (_, index) => shownOn(result.file, 'Logo', index)));
  expect(first!.contents.length).toBeLessThan(30_000);
  for (const other of others) expect(other.contents).toEqual(first!.contents);
});
