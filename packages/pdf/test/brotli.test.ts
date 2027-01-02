import { brotliCompressSync, deflateSync, inflateSync } from 'node:zlib';
import { PDFName, PDFRawStream, PDFRef, type PDFDocument } from '@cantoo/pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import './ownWorker.ts';
import { readPdf, unpackPdf } from '../../e2e/src/readPdf.ts';
import { rawPages, rawPdf, stream, type Stream } from '../../e2e/src/samples/rawPdf.ts';
import { xfaForm } from '../../e2e/src/samples/xfaForm.ts';
import { blamesFile } from '../src/blame.ts';
import type { UnpackBrotli } from '../src/brotli.ts';
import { AT_ONCE } from '../src/content.ts';
import { fileIn } from '../src/objects.ts';
import { checkSaving, whyNotOpened } from '../src/open.ts';
import { load, save } from '../src/write.ts';
import { attachedInEveryWay } from './attached.ts';
import { PROGRAMS } from './fonts.ts';
import { allInBrotli, brotliPdf, byRows, inBrotli, LIST, PACK } from './inBrotli.ts';
import { letErrorsGo } from './rich.ts';

const latin = (bytes: Uint8Array) => Buffer.from(bytes).toString('latin1');
const spoiled = (file: string) => new Uint8Array(Buffer.from(file, 'latin1'));
const THREE = ['First', 'Second', 'Third'];
/** What the page with this text draws. */
const drawing = (text: string) => rawPages([text])[5] as Stream;

/** What pdf.js reads on each page, or why it cannot. */
async function texts(bytes: Uint8Array, password?: string): Promise<string[]> {
  const task = getDocument({ data: bytes.slice(), password, verbosity: 0 });
  onTestFinished(() => task.destroy());
  const doc = await task.promise;
  return Promise.all(Array.from({ length: doc.numPages }, async (_, index) => {
    const page = await doc.getPage(index + 1);
    return page.getTextContent().then(({ items }) => items.map((item) => ('str' in item ? item.str : '')).join(''), String);
  }));
}

/** What was asked of the worker: for each time, how many streams. */
const asked: number[] = [];
/** How much is to come out of a stream at most. */
let most = AT_ONCE;
beforeEach(() => {
  asked.length = 0;
  most = AT_ONCE;
  const { pdfjsWorker } = globalThis as unknown as { pdfjsWorker: { unpackBrotli: UnpackBrotli } };
  const { unpackBrotli } = pdfjsWorker;
  pdfjsWorker.unpackBrotli = (streams, asMuch) => {
    asked.push(streams.length);
    expect(asMuch).toBe(AT_ONCE);
    return unpackBrotli(streams, most);
  };
  return () => void (pdfjsWorker.unpackBrotli = unpackBrotli);
});

const streamIn = (doc: PDFDocument, number: number) => doc.context.lookup(PDFRef.of(number)) as PDFRawStream;
const said = ({ dict }: PDFRawStream, key: string) => String(dict.get(PDFName.of(key)));

// ------------------------------------------------------- everywhere in a file

/** A file with one page, of which this is the content. */
const onePage = (content: Stream, more: Record<number, string | Stream> = {}, page = '') => rawPdf('', { ...rawPages(['First'], page), 5: content, ...more }).bytes;
const FIRST = Buffer.from(drawing('First').body);
const PACKED = brotliCompressSync(FIRST);
/** The file is right about everything, but no list says where that is. */
const unlisted = (file: Uint8Array) => spoiled(latin(file).replace(/startxref\n\d+/, 'startxref\n7'));
const LOCK = { revision: 4, user: 'open' } as const;
/** At its end there is a trailer that says nothing of a lock. So the first thing that is read by it is still locked, and looks damaged. */
const silent = (file: Uint8Array) => spoiled(`${latin(file)}trailer\n<< /Root 1 0 R >>\n`);

test.each<[what: string, file: Uint8Array, shown: string[], password?: string]>([
  ['all that there is', brotliPdf(rawPages(THREE)), THREE],
  ['only what was changed last', brotliPdf({ 7: drawing('Changed') }, { before: rawPdf('', rawPages(THREE)).bytes }), ['First', 'Changed', 'Third']],
  ['what was changed, and changed once more', brotliPdf({ 9: drawing('Again') }, { before: brotliPdf({ 7: drawing('Changed') }, { before: brotliPdf(rawPages(THREE)) }) }), ['First', 'Changed', 'Again']],
  ['all of it, where no list says where it is', unlisted(brotliPdf(rawPages(THREE))), THREE],
  ['all of a locked file', brotliPdf(rawPages(THREE), { lock: LOCK }), THREE, 'open'],
  ['all of a locked file, where no list says where it is', unlisted(brotliPdf(rawPages(THREE), { lock: LOCK })), THREE, 'open'],
  ['all of a locked file, and one of its trailers does not say that it is locked', silent(unlisted(brotliPdf(rawPages(THREE), { lock: LOCK }))), THREE, 'open'],
  ['a pack, and only another pack says so', brotliPdf({ ...rawPages(THREE), 20: '/BrotliDecode' }, {
    how: (one, columns, number) => (number === PACK ? { ...inBrotli(one), dictionary: `${one.dictionary} /Filter 20 0 R` } : inBrotli(one, columns)),
  }), THREE],
  ['a content, in letters besides', onePage(stream(`${PACKED.toString('hex')}>`, '/Filter [/ASCIIHexDecode /BrotliDecode]')), ['First']],
  ['a content, twice', onePage(stream(brotliCompressSync(PACKED), '/Filter [/BrotliDecode /BrotliDecode] /DecodeParms [null null]')), ['First']],
  ['a content, and then the rows of that were changed', onePage(stream(deflateSync(byRows(PACKED, PACKED.length)), `/Filter [/FlateDecode /BrotliDecode] /DecodeParms [<< /Predictor 12 /Columns 8 0 R >> null]`), { 8: `${PACKED.length}` }), ['First']],
  ['a content, by a name with a number in it', onePage({ ...inBrotli(drawing('First')), dictionary: '/Filter /Brotli#44ecode' }), ['First']],
  ['a content, by the short key', onePage({ ...inBrotli(drawing('First')), dictionary: '/F /BrotliDecode' }), ['First']],
  ['a content, where others say how', onePage({ ...inBrotli(drawing('First'), 10), dictionary: '/Filter 8 0 R /DecodeParms 9 0 R' }, { 8: '[10 0 R]', 9: '[11 0 R]', 10: '/BrotliDecode', 11: '<< /Predictor 12 /Columns 12 0 R >>', 12: '10' }), ['First']],
  ['a part of a content', rawPdf('', { ...rawPages(['First'], '/Contents [5 0 R 8 0 R]'), 8: inBrotli(stream('BT /F1 20 Tf 60 600 Td (and more) Tj ET')) }).bytes, ['Firstand more']],
  ['an empty content', onePage(stream('', '/Filter /BrotliDecode')), ['']],
  ['a content with the end of its last line counted', onePage({ dictionary: `/Filter /BrotliDecode /Length ${PACKED.length + 1}`, body: PACKED }), ['First']],
  ['a content with a wrong length', onePage({ dictionary: '/Filter /BrotliDecode /Length 3', body: Buffer.concat([PACKED, Buffer.from('\r')]) }), ['First']],
])('a file is shown and can be saved that is packed with Brotli, and then it is not any more: %s', async (_, file, shown, password) => {
  expect(await texts(file, password)).toEqual(shown);
  const saved = await save(await load(file, password ?? null));
  expect(await texts(saved)).toEqual(shown);
  expect(unpackPdf({ bytes: saved })).not.toMatch(/Brotli/);
});

test.each<[what: string, file: Uint8Array]>([
  ...Object.entries(PROGRAMS).map(([program, print]): [string, Uint8Array] => [`the fonts of ${program}, and the tables of what their letters stand for`, print(['Page one', 'Page two'])]),
  ['files that are attached', attachedInEveryWay()],
  ['a form that is there as XFA too', xfaForm([['form[0].#subform[0].Name[0]', '/FT /Tx /V (Ana)']], '<form><Name>Ana</Name></form>')],
])('what a file has in it comes along, if it is packed with Brotli: %s', async (_, file) => {
  const all = await readPdf({ bytes: file });
  const packed = await allInBrotli(file);
  expect(latin(packed)).toMatch(/Brotli/);
  const saved = await save(await load(packed, null));
  expect(unpackPdf({ bytes: saved })).not.toMatch(/Brotli/);
  for (const bytes of [packed, saved]) {
    const { info, ...rest } = await readPdf({ bytes });
    expect(rest).toEqual({ ...all, info: undefined });
    expect(info.IsXFAPresent).toBe(all.info.IsXFAPresent);
  }
});

// ----------------------------------------------------- how it is packed then

const PHOTO = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);
const ROWS = Uint8Array.from({ length: 60 }, (_, at) => (at * 7) & 255);
const scan = (says: string, body: Uint8Array) => stream(brotliCompressSync(body), `/Type /XObject /Subtype /Image /Width 10 /Height 6 /ColorSpace /DeviceGray /BitsPerComponent 8 ${says}`);

test.each<[what: string, scan: Stream, ways: string, settings: string, content: Uint8Array]>([
  ['a picture is packed with Flate', scan('/Filter /BrotliDecode', ROWS), '/FlateDecode', 'undefined', ROWS],
  ['rows that were changed stay as they are, and the settings too', scan('/Filter [/BrotliDecode] /DecodeParms [<< /Predictor 15 /Columns 10 >>]', byRows(ROWS, 10)), '/FlateDecode', '<<\n/Predictor 15\n/Columns 10\n>>', byRows(ROWS, 10)],
  ['under it a photo is packed already', scan('/Filter [/BrotliDecode /DCTDecode]', PHOTO), '/DCTDecode', 'undefined', PHOTO],
  ['so is a fax, and its settings stay', scan('/Filter [/BrotliDecode /CCITTFaxDecode] /DecodeParms [null << /K -1 >>]', PHOTO), '/CCITTFaxDecode', '<<\n/K -1\n>>', PHOTO],
])('%s', async (_, picture, ways, settings, content) => {
  const found = streamIn(await load(onePage(drawing('First'), { 8: picture }), null), 8);
  expect([said(found, 'Filter'), said(found, 'DecodeParms')]).toEqual([ways, settings]);
  expect(new Uint8Array(ways === '/FlateDecode' ? inflateSync(found.contents) : found.contents)).toEqual(content);
});

test('where a file is only looked at, a picture stays as it is, because to pack it anew takes long', async () => {
  const doc = await checkSaving(onePage(inBrotli(drawing('First')), { 8: scan('/Filter /BrotliDecode', ROWS) }), null);
  expect([5, 8].map((number) => said(streamIn(doc, number), 'Filter'))).toEqual(['/FlateDecode', '/BrotliDecode']);
});

test.each([
  ["in PNG's way", 12, byRows(ROWS, 10)],
  ["in TIFF's way", 2, ROWS.map((value, at) => (at % 10 === 0 ? value : value - ROWS[at - 1]!))],
])('pdf.js shows a picture as it is whose rows were changed %s', async (_, way, rows) => {
  const file = onePage(stream('q 10 0 0 6 0 0 cm /Im Do Q'), { 3: '<< /XObject << /Im 8 0 R >> >>', 8: scan(`/Filter /BrotliDecode /DecodeParms << /Predictor ${way} /Columns 10 >>`, rows) });
  const task = getDocument({ data: file, verbosity: 0 });
  onTestFinished(() => task.destroy());
  const page = await (await task.promise).getPage(1);
  const { argsArray } = await page.getOperatorList();
  const id = argsArray.flat().find((one) => typeof one === 'string' && one.startsWith('img_')) as string;
  const { data } = await new Promise<{ data: Uint8Array }>((resolve) => void page.objs.get(id, resolve));
  const dots = data.length / ROWS.length;
  expect(Array.from(ROWS, (_, at) => data[at * dots])).toEqual([...ROWS]);
});

// ------------------------------------------------------ what cannot be read

describe('where something is wrong', () => {
  letErrorsGo();
  const broken = inBrotli(drawing('Second'));
  broken.body = broken.body.slice(0, -4);

  test('a stream that is damaged stays as it is, and all others come along', async () => {
    const third = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources 3 0 R /Contents [7 0 R 9 0 R] >>';
    const file = rawPdf('', { ...rawPages(THREE), 5: inBrotli(drawing('First')), 7: broken, 8: third, 9: inBrotli(drawing('Third')) }).bytes;
    expect(await texts(file)).toEqual(['First', '', 'Third']);
    const saved = await save(await load(file, null));
    expect(await texts(saved)).toEqual(['First', '', 'Third']);
    expect(latin(saved).match(/\/BrotliDecode/g)).toHaveLength(1);
    expect(latin(saved)).toContain(latin(broken.body));
  });


  test('a stream counts as damaged too if its settings cannot be read', async () => {
    const odd = stream(deflateSync(inBrotli(drawing('Second')).body), '/Filter [/FlateDecode /BrotliDecode] /DecodeParms [<< /Predictor 9 0 R >> null]');
    const file = latin(onePage(inBrotli(drawing('First')), { 8: odd, 9: '1' }));
    // The list of contents leads to the ninth object, and now there is another one.
    const doc = await load(spoiled(file.replace('\n9 0 obj', '\n0 0 obj')), null);
    expect([5, 8].map((number) => said(streamIn(doc, number), 'Filter'))).toEqual(['/FlateDecode', '[ /FlateDecode /BrotliDecode ]']);
  });

  test('of a damaged pack pdf.js shows nothing, and neither does the new file', async () => {
    const cut = (number: number) => brotliPdf({ ...rawPages(THREE), 12: '<< /Title (Gone) >>' }, {
      how: (one, columns, own) => (own === number ? { ...inBrotli(one, columns), body: inBrotli(one, columns).body.slice(0, -2) } : inBrotli(one, columns)),
    });
    // The pages from the second one on are in there, and the browser is not to blame for it.
    const task = getDocument({ data: cut(PACK + 1), verbosity: 0 });
    onTestFinished(() => task.destroy());
    expect(blamesFile(await (await task.promise).getPage(2).catch((error: unknown) => error))).toBe(true);
    await expect(load(cut(PACK), null)).rejects.toThrow('does not say');
    await expect(load(cut(LIST), null)).rejects.toThrow('does not say');
    const reason = await getDocument({ data: cut(PACK), verbosity: 0 }).promise.then(() => 'opened', whyNotOpened);
    expect(reason).toBe('invalid');
  });

  test('a few bytes with gigabytes in them stay as they are, and if the file cannot be read without them, it is not saved', async () => {
    // Here it is only what counts as gigabytes.
    const ENDLESS = brotliCompressSync(Buffer.alloc(1_000_000));
    most = 400_000;
    const attached = { 8: stream(ENDLESS, '/Type /EmbeddedFile /Filter /BrotliDecode') };
    const doc = await load(onePage(inBrotli(drawing('First')), attached), null);
    expect([said(streamIn(doc, 8), 'Filter'), streamIn(doc, 8).contents.length]).toEqual(['/BrotliDecode', ENDLESS.length]);
    expect(said(streamIn(doc, 5), 'Filter')).toBe('/FlateDecode');
    const pack = brotliPdf(rawPages(THREE), { how: (one, columns, number) => (number === PACK ? { ...inBrotli(one), body: ENDLESS } : inBrotli(one, columns)) });
    await expect(load(pack, null)).rejects.toThrow('than there is room for');
  });

  test.each(['Int8Array', 'CompressionStream'] as const)('a lack of room is not taken for damage: %s', async (name) => {
    const { [name]: real } = globalThis;
    vi.stubGlobal(name, class { constructor() { throw new RangeError('Array buffer allocation failed'); } });
    onTestFinished(() => void vi.stubGlobal(name, real));
    await expect(load(onePage(inBrotli(drawing('First'))), null)).rejects.toThrow('allocation failed');
  });
});

test('an attached file that is still locked is not touched, and with the password it is packed anew', async () => {
  const file = rawPdf('', {
    ...rawPages(['First'], ''), 1: '<< /Type /Catalog /Pages 2 0 R /Names << /EmbeddedFiles << /Names [(a.txt) 8 0 R] >> >> >>', 5: inBrotli(drawing('First')),
    8: '<< /Type /Filespec /F (a.txt) /EF << /F 9 0 R >> >>', 9: inBrotli(stream('What is attached', '/Type /EmbeddedFile')),
  }, { lock: { revision: 4, user: 'open', onlyFiles: true } }).bytes;
  const [, kept] = /\/Type \/EmbeddedFile[^]*?stream\n([^]*?)\nendstream/.exec(latin(file))!;
  const closed = await load(file, '');
  expect([said(streamIn(closed, 5), 'Filter'), latin(streamIn(closed, 9).contents)]).toEqual(['/FlateDecode', kept]);
  // Only for what the page draws, each time that it was read. Nobody could tell what comes out of bytes that are locked.
  expect(new Set(asked)).toEqual(new Set([1]));
  const open = streamIn(await load(file, 'open'), 9);
  expect(latin(inflateSync(open.contents))).toBe('What is attached');
});

test('an attached file with a wrong length has in it what was unpacked, and not what was there before', async () => {
  const { dictionary, body } = inBrotli(stream('What is attached', '/Type /EmbeddedFile'));
  const doc = await load(onePage(drawing('First'), { 8: { dictionary: `${dictionary} /Length 3`, body } }), null);
  expect(latin(inflateSync(fileIn(streamIn(doc, 8))))).toBe('What is attached');
});

// ---------------------------------------------------------- and who is asked

test('nobody is asked for a file that only has the word in it', async () => {
  const word = '<< /Title (/Filter /BrotliDecode) /Type /BrotliDecode /BrotliDecode (Brotli) >>';
  const doc = await load(rawPdf('', { ...rawPages(THREE), 20: word }).bytes, null);
  expect(doc.getPageCount()).toBe(3);
  expect(asked).toEqual([]);
});

test('thousands of streams go together, after the lists and the packs', async () => {
  const many = Object.fromEntries(Array.from({ length: 3000 }, (_, index) => [1000 + index, stream(`${index}`)]));
  const file = brotliPdf({ 7: drawing('Changed') }, { before: brotliPdf({ ...rawPages(THREE), ...many }) });
  const doc = await load(file, null);
  expect(latin(inflateSync(streamIn(doc, 3999).contents))).toBe('2999');
  // Two lists, two packs, and then all the rest. Of the second page there are two contents, and only the later one counts.
  expect(asked).toEqual([2, 2, 3003]);
});

/** Stands for a worker in which pdf.js runs. It hands over what it is asked to the one that the tests have. */
class StandInWorker extends EventTarget {
  isOver = false;
  constructor() {
    super();
    workers.push(this);
  }
  postMessage({ brotli, most }: { brotli: Parameters<UnpackBrotli>[0]; most: number }) {
    if (isSilent) return;
    const { pdfjsWorker } = globalThis as unknown as { pdfjsWorker: { unpackBrotli: UnpackBrotli } };
    void pdfjsWorker.unpackBrotli(structuredClone(brotli), most).then((unpacked) => this.dispatchEvent(new MessageEvent('message', { data: { unpacked } })));
  }
  terminate() {
    this.isOver = true;
  }
}
const workers: StandInWorker[] = [];
let isSilent = false;

describe('a worker', () => {
  beforeEach(() => {
    workers.length = 0;
    isSilent = false;
    vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });
    vi.stubGlobal('fetch', async () => new Response('', { headers: { 'Content-Type': 'application/wasm' } }));
    vi.stubGlobal('Worker', StandInWorker);
  });
  afterEach(() => void vi.unstubAllGlobals());

  test('is there for one file, and only if that needs it', async () => {
    await load(rawPdf('', rawPages(THREE)).bytes, null);
    expect(workers).toHaveLength(0);
    const file = brotliPdf(rawPages(THREE));
    // The same file twice at a time.
    const docs = await Promise.all([load(file, null), load(file, null)]);
    expect(docs.map((doc) => doc.getPageCount())).toEqual([3, 3]);
    expect(workers.map(({ isOver }) => isOver)).toEqual([true, true]);
  });

  test('ends as soon as nobody waits for the file any more', async () => {
    isSilent = true;
    const leaving = new AbortController();
    const loading = load(brotliPdf(rawPages(THREE)), null, { givenUp: leaving.signal });
    await vi.waitFor(() => expect(workers).toHaveLength(1));
    leaving.abort(new Error('left'));
    await expect(loading).rejects.toThrow('left');
    expect(workers[0]!.isOver).toBe(true);
  });
});
