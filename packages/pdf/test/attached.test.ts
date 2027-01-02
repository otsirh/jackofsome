import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFRef } from '@cantoo/pdf-lib';
import { deflateSync } from 'node:zlib';
import './ownWorker.ts';
import { describe, expect, test } from 'vitest';
import { rawPages, rawPdf, stream, type RawOptions, type Stream } from '../../e2e/src/samples/rawPdf.ts';
import { attach, attachedTo } from '../src/copy/attached.ts';
import { load, save } from '../src/write.ts';
import { attachedInEveryWay, EVERY_WAY, INVOICE, listedIn } from './attached.ts';

const n = PDFName.of;

/** A document with something of its own in the catalog and in the objects from 20 on. */
const documentWith = (catalog: string, objects: Record<number, string | Stream> = {}) =>
  rawPdf('any.pdf', { ...rawPages(['Page']), 1: `<< /Type /Catalog /Pages 2 0 R ${catalog} >>`, ...objects }).bytes;
/** A document with these files attached, each with its name. */
const withFiles = (...files: [name: string, content: string][]) => documentWith(
  `/Names << /EmbeddedFiles << /Names [${files.map(([name], index) => `(${index}) << /Type /Filespec /F (${name}) /EF << /F ${20 + index} 0 R >> >>`).join(' ')}] >> >>`,
  Object.fromEntries(files.map(([, content], index) => [20 + index, stream(content)])),
);

/** A new file of one empty page, with all that is attached to these. */
async function carriedOver(...files: Uint8Array[]): Promise<Uint8Array> {
  const result = await PDFDocument.create();
  result.addPage();
  const attached = [];
  for (const file of files) attached.push(...attachedTo(await load(file, null)));
  attach(result, attached);
  return save(result);
}
const namesIn = async (file: Uint8Array) => attachedTo(await load(file, null)).map(({ name }) => name);

test('a file comes along whichever way it is stored, and with it the name that readers show', async () => {
  const invoice = attachedInEveryWay();
  // The sample is what it is said to be.
  expect(await listedIn(invoice)).toEqual(EVERY_WAY);
  expect(await namesIn(invoice)).toEqual(Object.keys(EVERY_WAY));
  expect(await listedIn(await carriedOver(invoice))).toEqual(EVERY_WAY);
});

test.each<NonNullable<RawOptions['lock']>['revision']>([2, 3, 4, 5])('it comes along unlocked out of a locked document, and is known for the same one again (revision %i)', async (revision) => {
  const locked = attachedInEveryWay({ lock: { revision, user: 'secret' } });
  await expect(listedIn(locked)).rejects.toThrow('No password given');
  const result = await PDFDocument.create();
  result.addPage();
  attach(result, [...attachedTo(await load(locked, 'secret')), ...attachedTo(await load(attachedInEveryWay(), null))]);
  expect(await listedIn(await save(result))).toEqual(EVERY_WAY);
});

test.each<NonNullable<RawOptions['lock']>['revision'] | 'not at all'>(['not at all', 2, 3, 4, 5])('it comes along to the byte also if the document is wrong about its length (locked: %s)', async (revision) => {
  const { bytes } = rawPdf('invoice.pdf', {
    ...rawPages(['Invoice']),
    1: '<< /Type /Catalog /Pages 2 0 R /Names << /EmbeddedFiles << /Names [(1) << /F (factur-x.xml) /EF << /F 20 0 R >> >>] >> >> >>',
    20: stream(INVOICE, '/Length 3'),
  }, revision === 'not at all' ? {} : { lock: { revision, user: '' } });
  const [file] = attachedTo(await load(bytes, revision === 'not at all' ? null : ''));
  expect(Buffer.from(file!.contents).toString('latin1')).toBe(INVOICE);
});

test('the data of an invoice is still its data, with all that is said of it, and under the very name that programs look for', async () => {
  const saved = await carriedOver(attachedInEveryWay());
  const { catalog, context } = await PDFDocument.load(saved);
  const listed = catalog.lookup(n('Names'), PDFDict).lookup(n('EmbeddedFiles'), PDFDict).lookup(n('Names'), PDFArray).asArray();
  const associated = catalog.lookup(n('AF'), PDFArray).asArray();
  // It is one and the same object in both lists, and the only one that the document counts as its own.
  expect(associated).toHaveLength(1);
  expect(associated[0]).toBeInstanceOf(PDFRef);
  expect(listed).toContain(associated[0]);

  const spec = context.lookup(associated[0], PDFDict);
  const said = (dict: PDFDict) => Object.fromEntries(dict.entries().filter(([, value]) => !(value instanceof PDFRef)).map(([key, value]) => [key.decodeText(), String(value)]));
  const { EF, ...about } = said(spec);
  expect(EF).toBeDefined();
  expect(about).toEqual({ Type: '/Filespec', F: '(factur-x.xml)', UF: '(factur-x.xml)', Desc: '(Invoice data)', AFRelationship: '/Alternative' });
  const streams = spec.lookup(n('EF'), PDFDict);
  expect(streams.get(n('UF'))).toBe(streams.get(n('F')));
  const { Params, Length, ...file } = said((streams.lookup(n('F')) as PDFRawStream).dict);
  expect(file).toEqual({ Type: '/EmbeddedFile', Subtype: '/text#2Fxml', Filter: '/FlateDecode' });
  expect(Params!.replace(/\s+/g, ' ')).toBe(`<< /Size ${INVOICE.length} /ModDate (D:20241103101500+01'00') >>`);
  expect(Number(Length)).toBeGreaterThan(0);
});

describe('several files with one name', () => {
  test('can be told apart, and the first keeps its name', async () => {
    const saved = await carriedOver(
      withFiles(['factur-x.xml', 'one'], ['notes', 'first']), withFiles(['factur-x.xml', 'two'], ['notes', 'second']), withFiles(['factur-x (2).xml', 'three'], ['factur-x.xml', 'four']),
    );
    expect(await listedIn(saved)).toEqual({
      'factur-x.xml': 'one', 'factur-x (2).xml': 'two', 'factur-x (2) (2).xml': 'three', 'factur-x (3).xml': 'four', notes: 'first', 'notes (2)': 'second',
    });
  });

  test('are there once if they are the same', async () => {
    const [invoice, other] = [withFiles(['logo.png', 'the same'], ['a.xml', 'one']), withFiles(['logo.png', 'the same'], ['a.xml', 'two'])];
    expect(await listedIn(await carriedOver(invoice, other, invoice))).toEqual({ 'logo.png': 'the same', 'a.xml': 'one', 'a (2).xml': 'two' });
  });

  test('are found by halves too, whatever the letters', async () => {
    const saved = await PDFDocument.load(await carriedOver(withFiles(['b', '1'], ['\\344', '2'], ['a', '3'], ['Z', '4'], ['b', '5'])));
    const pairs = saved.catalog.lookup(n('Names'), PDFDict).lookup(n('EmbeddedFiles'), PDFDict).lookup(n('Names'), PDFArray);
    const keys = pairs.asArray().filter((key) => key instanceof PDFHexString).map((key) => Buffer.from(key.asBytes()));
    expect(keys).toHaveLength(5);
    expect(keys).toEqual([...keys].sort(Buffer.compare));
  });
});

describe('what only the document itself counts as its own', () => {
  const file = '<< /F (factur-x.xml) /AFRelationship /Data /EF << /F 20 0 R >> >>';

  test('comes along, and readers list it from then on', async () => {
    for (const own of [`[${file}]`, file]) {
      const invoice = documentWith(`/AF ${own}`, { 20: stream(INVOICE) });
      expect(await listedIn(invoice)).toEqual({});
      const saved = await carriedOver(invoice);
      expect(await listedIn(saved)).toEqual({ 'factur-x.xml': INVOICE });
      expect(attachedTo(await load(saved, null))).toMatchObject([{ name: 'factur-x.xml', isAssociated: true, about: { AFRelationship: n('Data') } }]);
    }
  });

  test('is not there twice if it is in the list of files as well, in other words', async () => {
    const listed = '/Names << /EmbeddedFiles << /Names [(1) << /F (factur-x.xml) /Desc (Invoice data) /EF << /F 20 0 R >> >>] >> >>';
    const invoice = documentWith(`/AF [${file}] ${listed}`, { 20: stream(INVOICE) });
    const attached = attachedTo(await load(invoice, null));
    expect(attached).toMatchObject([{ name: 'factur-x.xml', isAssociated: true, about: { AFRelationship: n('Data') } }]);
    expect(String(attached[0]!.about.Desc)).toBe('(Invoice data)');
  });
});

test('a damaged list gives what there is in it', async () => {
  const good = (number: number) => `<< /F (${number}.txt) /EF << /F ${number} 0 R >> >>`;
  const files = { 20: stream('20'), 21: stream('21'), 22: stream('22'), 23: stream('23') };
  const invoice = documentWith('/Names << /EmbeddedFiles 30 0 R >> /AF [30 0 R null 99 0 R (text) 5 0 R]', {
    ...files,
    // It leads back to itself, to nothing, to a text and to a page.
    30: '<< /Kids [31 0 R 30 0 R 99 0 R (text) null 4 0 R 32 0 R] /Names 7 >>',
    // Without a name, with one that is a number, and with one too many at the end.
    31: `<< /Kids [30 0 R] /Names [null ${good(20)} 12 ${good(21)} (alone)] >>`,
    // Files that are not there, that are no files, or that are somewhere else.
    32: `<< /Names [(a) << /F (a.txt) /EF << /F 99 0 R >> >> (b) << /F (b.txt) /EF << /F 4 0 R >> >> (c) << /F (c.txt) >> (d) << /F (d.txt) /EF 7 >> (e) null (f) (text) (g) 20 0 R
      (h) << /UF () /F (C:\\\\) /EF << /UF 99 0 R /F 22 0 R >> >> () << /EF << /F 23 0 R >> >>] >>`,
  });
  expect(await namesIn(invoice)).toEqual(['20.txt', '21.txt', 'h', 'unnamed']);
  expect(await listedIn(await carriedOver(invoice))).toEqual({ '20.txt': '20', '21.txt': '21', h: '22', unnamed: '23' });
});

test('nothing comes along but the file and what readers show of it', async () => {
  const secret = '/PieceInfo << /Program << /Private 40 0 R >> >> /Metadata 40 0 R';
  const invoice = documentWith('/Names << /EmbeddedFiles << /Names [(1) 30 0 R] >> /JavaScript << /Names [(run) 41 0 R] >> >> /AF [30 0 R] /Collection << /View /T >>', {
    30: `<< /Type /Filespec /F (C:\\\\Users\\\\Maria\\\\a.txt) /Desc 40 0 R /RF << /F [(SECRET.txt) 40 0 R] >> /CI << /Subject (SECRET) >> /Thumb 40 0 R /EF << /F 31 0 R /Mac 40 0 R >> ${secret} >>`,
    31: stream(deflateSync('content'), `/Filter /FlateDecode /DecodeParms << /Globals 40 0 R >> /Params << /Size 7 /Mac << /ResFork 40 0 R /Creator (SECRET) >> >> ${secret}`),
    40: stream('SECRET'),
    41: '<< /S /JavaScript /JS (SECRET) >>',
  });
  const saved = await carriedOver(invoice);
  expect(await listedIn(saved)).toEqual({ 'a.txt': 'content' });
  const { context, catalog } = await PDFDocument.load(saved);
  const all = context.enumerateIndirectObjects().map(([, object]) =>
    `${object}${object instanceof PDFRawStream ? Buffer.from(object.contents).toString('latin1') : ''}`).join('\n');
  for (const word of ['SECRET', 'Maria', 'PieceInfo', 'JavaScript', 'Collection']) expect(all).not.toContain(word);
  expect(catalog.lookup(n('Names'), PDFDict).keys()).toEqual([n('EmbeddedFiles')]);
});

test('a document that nothing is attached to stays as it is', async () => {
  const { catalog } = await PDFDocument.load(await carriedOver(documentWith('/Names << /Dests << /Names [] >> >>')));
  expect([catalog.has(n('Names')), catalog.has(n('AF'))]).toEqual([false, false]);
});
