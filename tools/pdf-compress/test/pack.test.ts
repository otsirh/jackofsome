import { decodePDFRawStream, PDFDict, PDFDocument, PDFRawStream, PDFString } from '@cantoo/pdf-lib';
import { deflateSync, inflateSync } from 'node:zlib';
import '../../../packages/pdf/test/ownWorker.ts';
import { expect, test } from 'vitest';
import { rawPages, rawPdf, stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { load } from '../src/engine/compress.ts';
import { pack } from '../src/engine/pack.ts';
import { ascii85, codec, fakeJpeg, hex, jpeg, lzwInFull, make, n, noise, page, picture, run, runs, texts, type Entries } from './helpers.ts';

const A4: [number, number] = [595, 842];
const text = (value: string) => new TextEncoder().encode(value);
const flate = (bytes: Uint8Array, level = 6) => new Uint8Array(deflateSync(bytes, { level }));
/** What Flate has packed, but it says that it took another effort for it. */
const saying = (effort: number, packed: Uint8Array) => packed.map((byte, at) => (at === 1 ? effort : byte));

/** What a program writes for a page when it takes no trouble: here 18 kB. */
const LINES = Array.from({ length: 330 }, (_, line) => `BT /F1 9 Tf 1 0 0 1 60 ${780 - line * 2} Tm (Item ${line}, ${line * 37} pieces) Tj ET`);
const CONTENT = text(LINES.join('\n'));
/** A page with this content, not packed. What it says of its length may be anything. */
const loosePage = (length: number | string = CONTENT.length) =>
  rawPdf('loose.pdf', { ...rawPages(['']), 5: stream(CONTENT, `/Length ${length}`), 6: String(CONTENT.length) }).bytes;

/** A file with streams that a reader finds from the catalog, by name. */
const holding = (streams: Record<string, [Uint8Array, Entries]>) => make((doc) => {
  doc.addPage(A4);
  const refs = Object.entries(streams).map(([name, [bytes, entries]]) => [name, doc.context.register(doc.context.stream(bytes, entries))]);
  doc.catalog.set(n('Held'), doc.context.obj(Object.fromEntries(refs)));
});
/** One of them, as it stands in a file. */
async function held(file: Uint8Array, name: string): Promise<PDFRawStream> {
  const doc = await PDFDocument.load(file, { updateMetadata: false });
  return doc.catalog.lookup(n('Held'), PDFDict).lookup(n(name)) as PDFRawStream;
}
const says = ({ dict }: PDFRawStream, key: string) => String(dict.lookup(n(key)));
/** The file as it comes out when no limit is ever met. */
const pressed = async (file: Uint8Array) => (await run(file, 1, codec().recode)).file;

// ------------------------------------------------------- what is loose

test('a page whose content is not packed at all gets under the limit with nothing lost', async () => {
  const bytes = loosePage();
  expect(bytes.length).toBeGreaterThan(18_000);
  const result = await run(bytes, 10_000, codec().recode);
  expect(result).toMatchObject({ recoded: 0, failed: 0, broken: 0 });
  expect(result.size).toBeLessThan(5000);
  expect(await texts(result.file)).toEqual(await texts(bytes));
  expect((await texts(result.file))[0]).toContain('Item 329, 12173 pieces');
});

const LOOSE: Record<string, [Uint8Array, Entries]> = {
  'not packed': [CONTENT, {}],
  'packed in a list of no ways': [CONTENT, { Filter: [] }],
  'not packed, with settings for how it is': [CONTENT, { DecodeParms: { Predictor: 12, Columns: 5 } }],
  'in letters': [hex(CONTENT), { Filter: 'ASCIIHexDecode' }],
  'in letters, said in a list': [ascii85(CONTENT), { Filter: ['ASCII85Decode'], DecodeParms: [null] }],
  'in runs': [runs(CONTENT), { Filter: 'RunLengthDecode' }],
  'in codes': [lzwInFull(CONTENT), { Filter: 'LZWDecode' }],
  'in codes that grow late': [lzwInFull(CONTENT, 0), { Filter: 'LZWDecode', DecodeParms: { EarlyChange: 0 } }],
  'packed with no effort': [flate(CONTENT, 0), { Filter: 'FlateDecode' }],
  'packed with no effort, though it says the opposite': [saying(0xda, flate(CONTENT, 0)), { Filter: 'FlateDecode' }],
  'packed in haste': [flate(CONTENT, 1), { Filter: 'FlateDecode' }],
  'packed in haste, said in a list': [flate(CONTENT, 1), { Filter: ['FlateDecode'], DecodeParms: [null] }],
  'codes in letters': [ascii85(lzwInFull(CONTENT)), { Filter: ['ASCII85Decode', 'LZWDecode'] }],
  'well packed, and then written in letters': [ascii85(flate(CONTENT)), { Filter: ['ASCII85Decode', 'FlateDecode'] }],
  'three times over': [hex(runs(flate(CONTENT, 0))), { Filter: ['ASCIIHexDecode', 'RunLengthDecode', 'FlateDecode'], DecodeParms: [null, null, { Predictor: 1 }] }],
};

test('whatever is packed loosely comes out as Flate packs it, and holds the same bytes', async () => {
  const source = await holding(LOOSE);
  const file = await pressed(source);
  for (const name of Object.keys(LOOSE)) {
    const after = await held(file, name);
    expect(new Uint8Array(inflateSync(after.contents)), name).toEqual(CONTENT);
    expect(says(after, 'Filter'), name).toMatch(/^(\[ )?\/FlateDecode( \])?$/);
    expect(after.contents.length, name).toBeLessThanOrEqual(flate(CONTENT).length + 200);
    // Settings that are left over would be taken for those of Flate.
    if (name !== 'three times over') expect(says(after, 'DecodeParms'), name).toMatch(/^(undefined|\[ null \])$/);
  }
});

test('rows that were changed so that they pack better stay changed, and it still says how', async () => {
  const rows = CONTENT.subarray(0, 121 * 150);
  const kept = { Predictor: 15, Colors: 3, Columns: 40 };
  const file = await pressed(await holding({
    Codes: [lzwInFull(rows, 0), { Filter: 'LZWDecode', DecodeParms: { EarlyChange: 0, ...kept } }],
    Letters: [ascii85(flate(rows, 9)), { Filter: ['ASCII85Decode', 'FlateDecode'], DecodeParms: [null, kept] }],
    Haste: [flate(rows, 1), { Filter: 'FlateDecode', DecodeParms: kept }],
    AroundAPicture: [lzwInFull(rows), { Filter: ['LZWDecode', 'DCTDecode'], DecodeParms: [kept, null] }],
    // Nobody undoes a guess that is said of letters.
    SaidOfLetters: [ascii85(flate(rows, 9)), { Filter: ['ASCII85Decode', 'FlateDecode'], DecodeParms: [kept, null] }],
  }));
  for (const name of ['Codes', 'Letters', 'Haste']) {
    const after = await held(file, name);
    expect(new Uint8Array(inflateSync(after.contents)), name).toEqual(rows);
    expect(says(after, 'Filter'), name).toBe('/FlateDecode');
    const parms = after.dict.lookup(n('DecodeParms'), PDFDict);
    for (const [key, value] of Object.entries(kept)) expect(String(parms.lookup(n(key))), `${name} ${key}`).toBe(String(value));
  }
  const around = await held(file, 'AroundAPicture');
  expect(new Uint8Array(inflateSync(around.contents))).toEqual(rows);
  expect([says(around, 'Filter'), says(around, 'DecodeParms')]).toEqual(['[ /FlateDecode /DCTDecode ]', '[ <<\n/Predictor 15\n/Colors 3\n/Columns 40\n>> null ]']);
  const after = await held(file, 'SaidOfLetters');
  expect([says(after, 'Filter'), says(after, 'DecodeParms')]).toEqual(['/FlateDecode', 'undefined']);
});

// pdf.js goes by the short names, and before the others. What it shows is what the person has seen, and has to be the same in every reader.
test('what says by short names how it is packed is packed again as well, and then says it by the names that all readers know', async () => {
  const rows = CONTENT.subarray(0, 121 * 150);
  const kept = { Predictor: 15, Colors: 3, Columns: 40 };
  const file = await pressed(await holding({
    Settings: [flate(rows, 1), { Filter: 'FlateDecode', DP: kept, DecodeParms: { Predictor: 1 } }],
    All: [ascii85(flate(rows, 1)), { F: ['ASCII85Decode', 'FlateDecode'], DP: [null, kept], Filter: 'LZWDecode' }],
  }));
  for (const name of ['Settings', 'All']) {
    const after = await held(file, name);
    expect(new Uint8Array(inflateSync(after.contents)), name).toEqual(rows);
    expect(after.contents.length, name).toBeLessThan(flate(rows, 1).length);
    expect([says(after, 'Filter'), says(after, 'DecodeParms').replace(/\s+/g, ' ')], name).toEqual(['/FlateDecode', '<< /Predictor 15 /Colors 3 /Columns 40 >>']);
    expect([after.dict.has(n('F')), after.dict.has(n('DP'))], name).toEqual([false, false]);
  }
});

test('around a picture only the letters go, and the picture itself and its settings stay', async () => {
  const photo = fakeJpeg(300, 200, 3, 3000);
  const fax = { K: -1, Columns: 1728 };
  const file = await pressed(await holding({
    Photo: [ascii85(photo), { Filter: ['ASCII85Decode', 'DCTDecode'] }],
    Fax: [hex(noise(900, 8)), { Filter: ['ASCIIHexDecode', 'CCITTFaxDecode'], DecodeParms: [null, fax] }],
    Twice: [ascii85(flate(photo)), { Filter: ['ASCII85Decode', 'FlateDecode', 'DCTDecode'], DecodeParms: [null, null, { ColorTransform: 1 }] }],
    Bare: [photo, { Filter: 'DCTDecode' }],
  }));
  expect((await held(file, 'Photo')).contents).toEqual(photo);
  expect(says(await held(file, 'Photo'), 'Filter')).toBe('/DCTDecode');
  expect((await held(file, 'Fax')).contents).toEqual(noise(900, 8));
  expect(says(await held(file, 'Fax'), 'Filter')).toBe('/CCITTFaxDecode');
  expect(says(await held(file, 'Fax'), 'DecodeParms')).toBe('<<\n/K -1\n/Columns 1728\n>>');
  expect((await held(file, 'Twice')).contents).toEqual(flate(photo));
  expect([says(await held(file, 'Twice'), 'Filter'), says(await held(file, 'Twice'), 'DecodeParms')])
    .toEqual(['[ /FlateDecode /DCTDecode ]', '[ null <<\n/ColorTransform 1\n>> ]']);
  expect((await held(file, 'Bare')).contents).toEqual(photo);
});

test('a picture whose samples are turned round stays packed: otherwise pdf.js turns them once more each time that it shows it', async () => {
  const doc = await PDFDocument.create();
  const samples = noise(300);
  const ref = picture(doc, hex(samples), { Width: 30, Height: 10, ColorSpace: 'DeviceGray', Filter: 'ASCIIHexDecode', Decode: [1, 0] });
  const plain = picture(doc, hex(samples), { Width: 30, Height: 10, ColorSpace: 'DeviceGray', Filter: 'ASCIIHexDecode' });
  page(doc, [100, 100], '/Im0 Do /Im1 Do', { Im0: ref, Im1: plain });
  await pack(doc);
  const [turned, asItIs] = [ref, plain].map((one) => doc.context.lookup(one) as PDFRawStream) as [PDFRawStream, PDFRawStream];
  expect(says(turned, 'Filter')).toBe('/FlateDecode');
  expect(new Uint8Array(inflateSync(turned.contents))).toEqual(samples);
  // Noise takes the fewest bytes as it is.
  expect(asItIs.dict.has(n('Filter'))).toBe(false);
});

test('a limit that packing alone meets costs no picture anything', async () => {
  const photo = fakeJpeg(1600, 1200, 3, 200_000);
  const source = await make((doc) => {
    page(doc, A4, 'q 595 0 0 842 0 0 cm /Im0 Do Q', { Im0: jpeg(doc, 1600, 1200, 200_000) });
    doc.getPages()[0]!.node.set(n('Contents'), doc.context.register(doc.context.stream(Uint8Array.from([...text('q 595 0 0 842 0 0 cm /Im0 Do Q\n'), ...new Uint8Array(300_000).fill(32)]))));
  });
  const { recode, calls } = codec();
  const result = await run(source, 250_000, recode);
  expect(result.size).toBeLessThan(205_000);
  expect(result.recoded).toBe(0);
  expect(calls).toEqual([]);
  const doc = await PDFDocument.load(result.file);
  expect(doc.context.enumerateIndirectObjects().some(([, object]) => object instanceof PDFRawStream && Buffer.from(object.contents).equals(photo))).toBe(true);
});

// ------------------------------------------------------- what is not ours

test('what is not ours to pack stays byte for byte, and so does all it says about itself', async () => {
  const zeros = new Uint8Array(2000);
  const codes = lzwInFull(CONTENT);
  const haste = flate(CONTENT, 1);
  const odd: Record<string, [Uint8Array, Entries]> = {
    // Programs look for these without reading the file, and in an archive they must be open.
    Description: [CONTENT, { Type: 'Metadata', Subtype: 'XML' }],
    DescriptionOfAKind: [CONTENT, { Subtype: 'XML' }],
    PackedDescription: [haste, { Type: 'Metadata', Subtype: 'XML', Filter: 'FlateDecode' }],
    InAnotherFile: [zeros, { F: PDFString.of('data.bin') }],
    InAnotherFilePacked: [zeros, { FFilter: 'FlateDecode' }],
    ShortNames: [haste, { Filter: 'Fl' }],
    ShortNamesInAnotherFile: [haste, { F: PDFString.of('data.bin'), Filter: 'FlateDecode', DP: { Predictor: 1 } }],
    Locked: [hex(CONTENT), { Filter: ['ASCIIHexDecode', 'Crypt'], DecodeParms: [null, { Name: 'Identity' }] }],
    Unknown: [hex(CONTENT), { Filter: ['ASCIIHexDecode', 'BrotliDecode'] }],
    NoFilter: [CONTENT, { Filter: PDFString.of('FlateDecode') }],
    SettingsOfAnotherKind: [haste, { Filter: 'FlateDecode', DecodeParms: [{ Predictor: 1 }] }],
    SettingsOfNoKind: [codes, { Filter: 'LZWDecode', DecodeParms: 7 }],
    // One reader takes this for a number and another for a yes.
    OddCodes: [lzwInFull(CONTENT, 2), { Filter: 'LZWDecode', DecodeParms: { EarlyChange: 2 } }],
    CodesSaidInWords: [codes, { Filter: 'LZWDecode', DecodeParms: { EarlyChange: PDFString.of('1') } }],
    // Of a damaged stream every reader shows what it can, and each something else.
    CutOffCodes: [codes.subarray(0, 900), { Filter: 'LZWDecode' }],
    CutOffLetters: [ascii85(CONTENT).subarray(0, 9000), { Filter: 'ASCII85Decode' }],
    CutOff: [haste.subarray(0, 900), { Filter: 'FlateDecode' }],
    WrongInTheMiddle: [haste.map((byte, at) => (at === 700 ? byte ^ 0xff : byte)), { Filter: 'FlateDecode' }],
    WrongAtTheEnd: [haste.map((byte, at) => (at === haste.length - 1 ? byte ^ 1 : byte)), { Filter: 'FlateDecode' }],
    NotFlateAtAll: [CONTENT, { Filter: 'FlateDecode' }],
    Empty: [new Uint8Array(), { Filter: 'FlateDecode' }],
    // Nothing to gain.
    WellPacked: [flate(CONTENT, 9), { Filter: 'FlateDecode' }],
    // It is not worth the time to look into everything that says so.
    SaidToBeWellPacked: [saying(0x9c, haste), { Filter: 'FlateDecode' }],
    Noise: [noise(5000), { Subtype: 'OpenType' }],
    PackedNoise: [flate(noise(5000), 1), { Filter: 'FlateDecode' }],
    Short: [text('q Q'), {}],
    Nothing: [new Uint8Array(), {}],
  };
  const source = await holding(odd);
  const file = await pressed(source);
  for (const name of Object.keys(odd)) {
    const [before, after] = [await held(source, name), await held(file, name)];
    expect(after.contents, name).toEqual(before.contents);
    expect(String(after.dict), name).toBe(String(before.dict));
  }
});

test('letters around something damaged go, and what is damaged stays byte for byte', async () => {
  const cut = flate(CONTENT, 1).subarray(0, 900);
  const file = await pressed(await holding({ Cut: [ascii85(cut), { Filter: ['ASCII85Decode', 'FlateDecode'] }] }));
  expect((await held(file, 'Cut')).contents).toEqual(cut);
  expect(says(await held(file, 'Cut'), 'Filter')).toBe('/FlateDecode');
});

test.each([['too short', 5000], ['too long', 30_000], ['nothing', 0], ['kept in another object', '6 0 R'], ['in an object that is not there', '9 0 R']])(
  'a stream whose length is said to be %s is packed as readers read it', async (_, length) => {
    const bytes = loosePage(length);
    const file = await pressed(bytes);
    expect(file.length).toBeLessThan(5000);
    const before = await texts(bytes);
    expect(before[0]).toContain('Item 329');
    expect(await texts(file)).toEqual(before);
  },
);

test('no more than so much of one file is unpacked, and the rest stays as it is', async () => {
  // A few kilobytes that hold twenty megabytes, as in a file made to take a reader down.
  const bomb = flate(new Uint8Array(20_000_000), 1);
  const names = ['A', 'B', 'C', 'D', 'E'];
  const doc = await load(await holding({
    ...Object.fromEntries(names.map((name) => [name, [bomb, { Filter: 'FlateDecode' }]])), Codes: [lzwInFull(CONTENT), { Filter: 'LZWDecode' }], Loose: [CONTENT, {}],
  }));
  await pack(doc, undefined, 50_000_000);
  const [after, codes, loose] = [names, ['Codes'], ['Loose']].map((some) => some.map((name) => doc.catalog.lookup(n('Held'), PDFDict).lookup(n(name)) as PDFRawStream));
  expect(after!.map(({ contents }) => Buffer.from(contents).equals(bomb))).toEqual([false, false, true, true, true]);
  expect(says(codes![0]!, 'Filter')).toBe('/LZWDecode');
  // What is not packed takes no unpacking.
  expect(says(loose![0]!, 'Filter')).toBe('/FlateDecode');
});

test('what has to be unpacked as a whole counts, too', async () => {
  const names = ['A', 'B', 'C', 'D'];
  const doc = await load(await holding(Object.fromEntries(names.map((name) => [name, [runs(CONTENT), { Filter: 'RunLengthDecode' }]]))));
  await pack(doc, undefined, CONTENT.length * 2.5);
  expect(names.map((name) => says(doc.catalog.lookup(n('Held'), PDFDict).lookup(n(name)) as PDFRawStream, 'Filter')))
    .toEqual(['/FlateDecode', '/FlateDecode', '/RunLengthDecode', '/RunLengthDecode']);
});

test('what has to be unpacked as a whole stays as it is if that would take too much memory', async () => {
  // Two million times the same: 128 letters in two bytes. That makes 270 MB out of 4.
  const letters = Uint8Array.from({ length: 4_220_000 }, (_, at) => (at % 2 === 0 ? 129 : 65));
  const file = await pressed(await holding({ Runs: [letters, { Filter: 'RunLengthDecode' }], Some: [letters.subarray(0, 40_000), { Filter: 'RunLengthDecode' }] }));
  expect(says(await held(file, 'Runs'), 'Filter')).toBe('/RunLengthDecode');
  expect(says(await held(file, 'Some'), 'Filter')).toBe('/FlateDecode');
});

test('it stops when told to, also in the middle of a stream', async () => {
  const doc = await load(await holding({ Photo: [noise(3_000_000), {}] }));
  const stop = new AbortController();
  const work = pack(doc, stop.signal);
  stop.abort(new Error('Another file'));
  await expect(work).rejects.toThrow('Another file');
});

// --------------------------------------------------- files made at random

test('files made at random hold the same bytes afterwards, and no more of them', async () => {
  let seed = 20261226;
  const some = (most: number) => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % most;
  const contents = [CONTENT, noise(700, 9), new Uint8Array(900), text('0 0 m 10 10 l S\n'), new Uint8Array(), noise(3000, 4).map((byte) => byte % 5)];
  const ways: [string, (bytes: Uint8Array) => Uint8Array][] = [
    ['ASCIIHexDecode', hex], ['ASCII85Decode', ascii85], ['RunLengthDecode', runs], ['LZWDecode', lzwInFull],
    ['FlateDecode', (bytes) => flate(bytes, some(10))],
  ];
  const plain: Uint8Array[] = [];
  const streams: Record<string, [Uint8Array, Entries]> = {};
  for (let index = 0; index < 300; index++) {
    let bytes = contents[some(contents.length)]!;
    plain.push(bytes);
    const filters: string[] = [];
    for (let left = some(4); left > 0; left--) {
      const [filter, how] = ways[some(ways.length)]!;
      bytes = how(bytes);
      filters.unshift(filter);
    }
    streams[`S${index}`] = [bytes, filters.length === 1 ? { Filter: filters[0] } : filters.length > 0 ? { Filter: filters, DecodeParms: filters.map(() => null) } : {}];
  }
  const source = await holding(streams);
  const file = await pressed(source);
  const [doc, was] = [await PDFDocument.load(file), await PDFDocument.load(source)];
  for (const [index, bytes] of plain.entries()) {
    const [after, before] = [doc, was].map((one) => one.catalog.lookup(n('Held'), PDFDict).lookup(n(`S${index}`)) as PDFRawStream) as [PDFRawStream, PDFRawStream];
    const what = `${index}: ${says(before, 'Filter')} is now ${says(after, 'Filter')}`;
    expect(Buffer.from(decodePDFRawStream(after).decode()).equals(bytes), what).toBe(true);
    // Nothing is left around it but Flate. What was packed well by then is not looked into.
    expect(says(after, 'Filter'), what).toMatch(/^(undefined|(\[ )?\/FlateDecode.*)$/);
    expect(after.sizeInBytes(), what).toBeLessThanOrEqual(before.sizeInBytes());
  }
});
