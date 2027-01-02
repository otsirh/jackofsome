import { PDFDocument, PDFRawStream, type PDFDict } from '@cantoo/pdf-lib';
import '../../../packages/pdf/test/ownWorker.ts';
import { expect, test } from 'vitest';
import { codec, jpeg, make, n, noise, page, run, texts, type Entries } from './helpers.ts';

/** What a drawing program keeps for itself: the whole drawing, packed by the program, so that it gets no smaller. */
const own = (doc: PDFDocument, length: number): Entries => ({ Illustrator: { Private: { AIPrivateData1: doc.context.register(doc.context.stream(noise(length, 7))) } } });
const DRAWN = 'BT /F1 20 Tf 60 700 Td (Summer fair) Tj ET q 400 0 0 300 60 300 cm /Im0 Do Q';

/** A poster with a photo of 200 kB, and what the program hangs on its page. */
const poster = (length: number, change: (doc: PDFDocument, node: PDFDict) => void = () => {}) => make((doc) => {
  const { node } = page(doc, [595, 842], DRAWN, { Im0: jpeg(doc, 1600, 1200, 200_000) });
  node.set(n('PieceInfo'), doc.context.obj(own(doc, length)));
  change(doc, node);
});
const holds = async (file: Uint8Array, length: number) =>
  (await PDFDocument.load(file)).context.enumerateIndirectObjects().some(([, object]) => object instanceof PDFRawStream && Buffer.from(object.contents).equals(noise(length, 7)));

test('what a drawing program keeps for itself goes before a picture gets any coarser', async () => {
  const { recode, calls } = codec();
  const result = await run(await poster(500_000), 250_000, recode);
  expect(result).toMatchObject({ leftOut: true, recoded: 0 });
  expect(calls).toEqual([]);
  expect(result.size).toBeLessThan(205_000);
  expect(await holds(result.file, 500_000)).toBe(false);
  expect(await texts(result.file)).toEqual(['Summer fair']);
});

test('it stays if the limit can be met without a loss', async () => {
  // Blanks that take nothing once they are packed.
  const source = await poster(500_000, (doc, node) => node.set(n('Contents'), doc.context.register(doc.context.stream(`${DRAWN}${' '.repeat(300_000)}`))));
  const result = await run(source, 750_000, codec().recode);
  expect(result).toMatchObject({ leftOut: false, recoded: 0 });
  expect(result.size).toBeLessThan(705_000);
  expect(await holds(result.file, 500_000)).toBe(true);
});

test('if that is not enough, the pictures have to give only the rest', async () => {
  const [given, bare] = [codec(), codec()];
  const result = await run(await poster(500_000), 120_000, given.recode);
  expect(result.leftOut).toBe(true);
  expect(result.recoded).toBe(1);
  expect(result.size).toBeLessThanOrEqual(120_000);
  // As gently as if the program had left nothing in the file.
  await run(await poster(0, (_, node) => node.delete(n('PieceInfo'))), 120_000, bare.recode);
  expect(given.calls).toEqual(bare.calls);
});

test('a little of it stays, since next to nothing would come of leaving it out', async () => {
  const { recode } = codec();
  const result = await run(await poster(3000), 120_000, recode);
  expect(result).toMatchObject({ leftOut: false, recoded: 1 });
  expect(result.size).toBeLessThanOrEqual(120_000);
  expect(await holds(result.file, 3000)).toBe(true);
});

test('a little of it goes if exactly that is too much', async () => {
  const result = await run(await poster(3000), 203_000, codec().recode);
  expect(result).toMatchObject({ leftOut: true, recoded: 0 });
  expect(result.size).toBeLessThanOrEqual(203_000);
});

test('it is found on a drawing and on the document as well, and a picture that is called the same stays', async () => {
  const source = await make((doc) => {
    const placed = doc.context.register(doc.context.stream('0 0 50 50 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 50, 50], PieceInfo: own(doc, 60_000) }));
    const { node } = page(doc, [595, 842], '/Placed Do q 400 0 0 300 60 300 cm /PieceInfo Do Q', { Placed: placed, PieceInfo: jpeg(doc, 400, 300, 10_000) });
    node.set(n('PieceInfo'), doc.context.obj({ Nothing: null }));
    doc.catalog.set(n('PieceInfo'), doc.context.obj(own(doc, 50_000)));
  });
  const result = await run(source, 20_000, codec().recode);
  expect(result).toMatchObject({ leftOut: true, recoded: 0 });
  expect(result.size).toBeLessThan(12_000);
  expect((await PDFDocument.load(result.file)).getPage(0).node.Resources()!.toString()).toContain('/PieceInfo');
});

test('it is not said to be left out of a file in which there was none', async () => {
  const source = await make((doc) => void page(doc, [595, 842], DRAWN, { Im0: jpeg(doc, 1600, 1200, 200_000) }));
  expect(await run(source, 100_000, codec().recode)).toMatchObject({ leftOut: false, recoded: 1 });
});
