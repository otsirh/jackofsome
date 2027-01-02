import {
  decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFInvalidObject, PDFName, PDFRawStream, PDFStream, PDFString, StandardFonts,
  type PDFObject, type SaveOptions,
} from '@cantoo/pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import './ownWorker.ts';
import { describe, expect, test } from 'vitest';
import { stream } from '../../e2e/src/samples/rawPdf.ts';
import { load, partsOf, save } from '../src/write.ts';
import { packed, written as damaged } from './damaged.ts';

const A4: [number, number] = [595, 842];
const n = PDFName.of;
const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

/** The file as a reader would search it: what is written plainly can be found in it. */
const written = (bytes: Uint8Array) => Buffer.from(bytes).toString('latin1');

/** The text of each page, read by a reader that is not the library that wrote the file. */
async function texts(bytes: Uint8Array, password?: string): Promise<string[]> {
  const doc = await getDocument({ data: bytes.slice(), password, verbosity: 0 }).promise;
  return Promise.all(Array.from({ length: doc.numPages }, async (_, index) => {
    const { items } = await (await doc.getPage(index + 1)).getTextContent();
    return items.map((item) => ('str' in item ? item.str : '')).join('');
  }));
}

/** A page with a picture of its own, which is not packed, so that it can be looked for in the file. */
function pictured(doc: PDFDocument, mark: string): void {
  const picture = PDFRawStream.of(doc.context.obj({ Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }), Buffer.from(mark.padEnd(50_000, '.')));
  doc.addPage(A4).node.newXObject('Im', doc.context.register(picture));
}

// --------------------------------------------------------- what is left behind

describe('what nothing in the document points to', () => {
  test('the picture of a page that was taken out is not written again', async () => {
    const made = await PDFDocument.create();
    for (const mark of ['FIRST-PAGE', 'SECOND-PAGE', 'THIRD-PAGE']) pictured(made, mark);
    // The page goes, and its picture stays in the file.
    made.removePage(1);
    const source = await made.save();
    expect(written(source)).toContain('SECOND-PAGE');

    const result = await save(await load(source, null));
    expect(written(result)).not.toContain('SECOND-PAGE');
    expect(written(result)).toContain('FIRST-PAGE');
    expect(written(result)).toContain('THIRD-PAGE');
    expect(result.length).toBeLessThan(source.length - 50_000);
    expect((await PDFDocument.load(result)).getPageCount()).toBe(2);
  });

  test('an object that cannot be read still keeps what it points to', async () => {
    const made = await PDFDocument.create();
    made.addPage(A4);
    const kept = made.context.register(made.context.obj({ Marker: 'KeptByTheUnreadable' }));
    made.context.register(made.context.obj({ Marker: 'PointedToByNothing' }));
    const odd = made.context.register(made.context.obj({ Keeps: kept }));
    made.catalog.set(n('Odd'), odd);
    // Spoiled by hand, the way a careless program might have written it, and so that pdf.js cannot read it either.
    const text = written(await made.save({ useObjectStreams: false }));
    const pointer = `/Keeps ${kept.objectNumber} 0 R`;
    expect(text).toContain(pointer);
    expect(text).toContain('PointedToByNothing');
    const doc = await load(Buffer.from(text.replace(pointer, `${pointer} /Spoiled )`), 'latin1'), null);
    expect(doc.context.lookup(odd)).toBeInstanceOf(PDFInvalidObject);

    const result = await save(doc, { useObjectStreams: false });
    expect((await PDFDocument.load(result)).getPageCount()).toBe(1);
    expect(written(result)).not.toContain('PointedToByNothing');
    const [, number] = /\/Keeps (\d+) 0 R \/Spoiled \)/.exec(written(result))!;
    expect(written(result)).toMatch(new RegExp(`\n${number} 0 obj\n<<\n/Marker /KeptByTheUnreadable\n`));
  });
});

// ------------------------------------------------------------- how it is counted

describe('the objects of a file', () => {
  /** A page that was taken out of a book, and has the numbers that it had there. What it says of `missing` is not in the file. */
  const fromBook = (version = '1.7', missing = '156350 0 R') => {
    const file = packed({
      1: '<< /Type /Catalog /Pages 2 0 R >>', 2: '<< /Type /Pages /Kids [156340 0 R] /Count 1 >>',
      156340: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 156342 0 R >> >> /Contents [156341 0 R] /Missing ${missing} >>`,
      156341: stream('BT /F1 18 Tf 60 700 Td (From a book) Tj ET'), 156342: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    });
    return Buffer.from(file.replace('%PDF-1.7', `%PDF-${version}`), 'latin1');
  };
  /** The numbers of everything in a file, and how many there are by its own account. */
  async function counted(bytes: Uint8Array) {
    const { context } = await PDFDocument.load(bytes, { updateMetadata: false });
    return { numbers: context.enumerateIndirectObjects().map(([ref]) => `${ref}`), size: Number(/\/Size (\d+)/.exec(written(bytes))![1]) };
  }
  const fromOne = (count: number) => ({ numbers: Array.from({ length: count }, (_, index) => `${index + 1} 0 R`), size: count + 1 });
  const all = (doc: PDFDocument) => [doc.context.largestObjectNumber, String(doc.context.trailerInfo.Root), ...doc.context.enumerateIndirectObjects().map(([ref, object]) => `${ref} ${object}`)];

  // The newer one is packed. What the packs and the list of contents are in gets the next numbers, but never that of something missing.
  test.each([['1.4', fromOne(5)], ['1.7', { ...fromOne(8), numbers: [1, 2, 3, 4, 5, 7, 8].map((number) => `${number} 0 R`), size: 9 }]])(
    'are counted from one in the new file, whatever numbers they came with: version %s', async (version, expected) => {
      const doc = await load(fromBook(version), null);
      const result = await save(doc);
      expect(await counted(result)).toEqual(expected);
      expect(await texts(result)).toEqual(['From a book']);
      expect(written(await save(await load(result, null), { useObjectStreams: false }))).toContain('/Missing 6 0 R');
    });

  test.each(['8388606 0 R', '99999999999 0 R', '156341 7 R'])('leave what is missing so, and give nothing new a number beside it: %s', async (missing) => {
    const doc = await load(fromBook('1.7', missing), null);
    doc.getPage(0).drawText('Added', { x: 60, y: 600, size: 18, font: await doc.embedFont(StandardFonts.Helvetica) });
    const result = await save(doc);
    expect(await texts(result)).toEqual(['From a bookAdded']);
    expect((await counted(result)).size).toBeLessThan(20);
    const [page] = (await PDFDocument.load(result)).getPages();
    // Of something that is there, but not under this generation, nobody can read what it is, as before.
    expect(page!.node.lookup(n('Missing')) ?? PDFInvalidObject.of(new Uint8Array())).toBeInstanceOf(PDFInvalidObject);
  });

  test('have the numbers that they came with as long as the document is open', async () => {
    const doc = await load(fromBook(), null);
    await save(doc);
    const before = all(doc);
    expect(before).toContain('156342 0 R <<\n/Type /Font\n/Subtype /Type1\n/BaseFont /Helvetica\n>>');
    const [first, second] = [await save(doc), await save(doc)];
    expect(all(doc)).toEqual(before);
    expect(Buffer.compare(first, second)).toBe(0);
    // Also if it came to nothing.
    const { copyBytesInto } = PDFRawStream.prototype;
    PDFRawStream.prototype.copyBytesInto = () => { throw new Error('No room'); };
    await expect(save(doc)).rejects.toThrow('No room');
    PDFRawStream.prototype.copyBytesInto = copyBytesInto;
    expect(all(doc).slice(1)).toEqual(before.slice(1));
    expect(doc.context.register(doc.context.obj({})).objectNumber).toBeGreaterThan(156350);
  });

  test.each([['1.4', fromOne(9)], ['1.7', fromOne(11)]])('that came last and are not needed any more are not counted, and neither are gaps filled: version %s', async (version, expected) => {
    const made = Buffer.from(written(damaged({ 40: '<< /Marker /PointedToByNothing >>' })).replace('%PDF-1.7', `%PDF-${version}`), 'latin1');
    expect(await counted(await save(await load(made, null)))).toEqual(expected);
  });
});

test('a number that is too large for a whole one is written with a point', async () => {
  const numbers = ['7', '-4294967295', '4294967296', '-9223372036854775808', `1${'0'.repeat(24)}`, '12345678901.5', `9${'0'.repeat(400)}`, `-9${'0'.repeat(400)}`];
  const doc = await load(damaged({ 1: `<< /Type /Catalog /Pages 2 0 R /Large [${numbers.join(' ')}] >>` }), null);
  const [, list] = /\/Large \[ ([^\]]*) \]/.exec(written(await save(doc, { useObjectStreams: false })))!;
  expect(list!.split(' ')).toEqual([
    '7', '-4294967295', '4294967296.0', '-9223372036854776000.0', `1${'0'.repeat(24)}.0`, '12345678901.5', `170141183460469240000${'0'.repeat(18)}.0`, `-170141183460469240000${'0'.repeat(18)}.0`,
  ]);
});

// ------------------------------------------------------------------ what stays

/** What a reader finds in a file besides the text of its pages. */
async function contentsOf(bytes: Uint8Array) {
  const doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const info = (await doc.getMetadata()).info as Record<string, unknown>;
  const fields = ((await doc.getFieldObjects()) ?? new Map()) as Map<string, { value?: string }[]>;
  const attachments = ((await doc.getAttachments()) ?? new Map()) as Map<string, unknown>;
  const notes = (await (await doc.getPage(1)).getAnnotations()) as { subtype: string; url?: string }[];
  return {
    pages: doc.numPages,
    title: info.Title,
    author: info.Author,
    outline: (await doc.getOutline())?.map((item) => item.title),
    fields: [...fields].map(([name, parts]) => `${name}=${parts.map((part) => part.value ?? '').join('')}`),
    attachments: [...attachments.keys()],
    notes: notes.map((note) => `${note.subtype} ${note.url ?? ''}`.trim()).sort(),
  };
}

/** The bytes of the one file attached to a document, found the way the file itself lists it. */
async function attached(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes);
  const listed = doc.catalog.lookup(n('Names'), PDFDict).lookup(n('EmbeddedFiles'), PDFDict).lookup(n('Names'), PDFArray);
  const kept = listed.lookup(1, PDFDict).lookup(n('EF'), PDFDict).lookup(n('F'), PDFStream) as PDFRawStream;
  return Buffer.from(decodePDFRawStream(kept).decode()).toString();
}

describe('what the document still uses', () => {
  const ways: [string, SaveOptions][] = [['as the file was', {}], ['whole and anew', { rewrite: true }], ['loosely', { useObjectStreams: false }]];

  test.each(ways)('stays, whatever else goes (written %s)', async (_, options) => {
    const made = await PDFDocument.create();
    const { context } = made;
    made.setTitle('Application form');
    made.setAuthor('Somebody');
    const first = made.addPage(A4);
    first.drawText('Filled in and signed', { x: 40, y: 780, font: await made.embedFont(StandardFonts.Helvetica) });
    const field = made.getForm().createTextField('name');
    field.setText('Maria');
    field.addToPage(first, { x: 40, y: 700, width: 200, height: 24 });
    first.node.addAnnot(context.register(context.obj({
      Type: 'Annot', Subtype: 'Link', Rect: [40, 650, 200, 670], Border: [0, 0, 0], A: { Type: 'Action', S: 'URI', URI: PDFString.of('https://example.com/form') },
    })));
    await made.attach(new TextEncoder().encode('kept with the form'), 'note.txt', { mimeType: 'text/plain' });
    const [outline, chapter] = [context.nextRef(), context.nextRef()];
    context.assign(chapter, context.obj({ Title: PDFString.of('Chapter one'), Parent: outline, Dest: [first.ref, 'Fit'] }));
    context.assign(outline, context.obj({ Type: 'Outlines', First: chapter, Last: chapter, Count: 1 }));
    made.catalog.set(n('Outlines'), outline);
    // And something that nothing points to.
    context.register(PDFRawStream.of(context.obj({}), Buffer.from('NOBODY-WANTS-THIS'.padEnd(100_000, '.'))));
    const source = await made.save();
    expect(written(source)).toContain('NOBODY-WANTS-THIS');
    const before = await contentsOf(source);
    expect(before).toEqual({
      pages: 1, title: 'Application form', author: 'Somebody', outline: ['Chapter one'], fields: ['name=Maria'], attachments: ['note.txt'],
      notes: ['Link https://example.com/form', 'Widget'],
    });

    const result = await save(await load(source, null), options);
    expect(written(result)).not.toContain('NOBODY-WANTS-THIS');
    expect(await contentsOf(result)).toEqual(before);
    expect(await attached(result)).toBe('kept with the form');
    expect(await texts(result)).toEqual(['Filled in and signed']);
  });

  test('the list of what the glyphs of a font stand for stays as it came, however long its blocks are', async () => {
    const made = await PDFDocument.create();
    const { context } = made;
    const entries = Array.from({ length: 141 }, (_, index) => `<${(index + 32).toString(16)}> <${(index + 0x4e00).toString(16)}>\n`);
    const list = `1 begincodespacerange\n<00> <ff>\nendcodespacerange\n${entries.length} beginbfchar\n${entries.join('')}endbfchar\n`;
    const ToUnicode = context.register(context.flateStream(list));
    const courier = context.register(context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Courier', ToUnicode }));
    const name = made.addPage(A4).node.newFontDictionary('F', courier);

    const result = await PDFDocument.load(await save(await load(await made.save(), null)));
    const font = result.getPage(0).node.Resources()!.lookup(n('Font'), PDFDict).lookup(name, PDFDict);
    expect(Buffer.from(decodePDFRawStream(font.lookup(n('ToUnicode')) as PDFRawStream).decode()).toString()).toBe(list);
  });

  test('what was put on a page just before the saving is in the file', async () => {
    const other = await PDFDocument.create();
    other.addPage([200, 100]).drawText('From another file', { x: 10, y: 50, size: 12, font: await other.embedFont(StandardFonts.Courier) });
    const empty = await PDFDocument.create();
    empty.addPage(A4);

    const doc = await load(await empty.save(), null);
    const page = doc.getPages()[0]!;
    // The other file's page comes with its font, and until the saving only the page to be points to that.
    const [borrowed] = await doc.embedPdf(await other.save());
    page.drawPage(borrowed!, { x: 40, y: 600 });
    page.drawText('Written last', { x: 40, y: 780, size: 12, font: await doc.embedFont(StandardFonts.Helvetica) });
    page.drawImage(await doc.embedPng(PIXEL), { x: 40, y: 500, width: 20, height: 20 });
    await doc.attach(new TextEncoder().encode('kept with the form'), 'note.txt', { mimeType: 'text/plain' });
    const result = await save(doc);

    expect((await texts(result))[0]).toContain('Written last');
    expect((await texts(result))[0]).toContain('From another file');
    expect(await attached(result)).toBe('kept with the form');
    // Nothing that a page draws with is missing: every name in its lists leads to something.
    const reread = await PDFDocument.load(result);
    const lists = (resources: PDFDict) => ['Font', 'XObject'].flatMap((kind) => {
      const list = resources.lookup(n(kind));
      return list instanceof PDFDict ? list.keys().map((key) => [`${kind} ${key}`, list.lookup(key)] as const) : [];
    });
    const own = lists(reread.getPages()[0]!.node.Resources()!);
    expect(own.map(([name]) => name).sort()).toHaveLength(3);
    for (const [name, value] of own) expect(value, name).toBeDefined();
    const drawn = own.map(([, value]) => value).find((value) => value instanceof PDFStream && value.dict.lookup(n('Subtype')) === n('Form')) as PDFStream;
    const inner = lists(drawn.dict.lookup(n('Resources'), PDFDict));
    expect(inner).toHaveLength(1);
    for (const [name, value] of inner) expect(value, name).toBeInstanceOf(PDFDict);
  });
});

// -------------------------------------------------------------- what is added

describe('something can be put on a page', () => {
  const page = (says: string) => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 6 0 R ${says} >>`;
  const add = async (doc: PDFDocument, index: number) => doc.getPage(index).drawText('Added', { x: 60, y: 600, size: 18, opacity: 0.5, font: await doc.embedFont(StandardFonts.Helvetica) });
  /** Whether an object is written out within itself. Whoever writes that down never comes to an end. */
  const holdsItself = (object: PDFObject, within: PDFObject[] = []): boolean => within.includes(object) || partsOf(object).some((part) => holdsItself(part, [...within, object]));

  test.each<[string, Parameters<typeof damaged>[0]]>([
    ['what it draws with is listed in the page itself', { 3: page('/Resources 3 0 R /Font << /F1 9 0 R >>') }],
    ['the list above it leads to the page', { 2: '<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 /Resources 3 0 R >>', 3: page('/Font << /F1 9 0 R >>') }],
    ['the list of its fonts is the one that this is in', { 3: page('/Resources 10 0 R'), 10: '<< /Font 10 0 R /F1 9 0 R >>' }],
    ['the page is in place of its pictures and its states', { 3: page('/Resources << /Font << /F1 9 0 R >> /XObject 3 0 R /ExtGState 3 0 R >>') }],
    ['the lists of two pages lead to each other', {
      3: page('/Resources << /Font 10 0 R /XObject 4 0 R >>'), 4: page('/Resources << /Font 10 0 R /ExtGState 3 0 R >>').replace('6 0 R', '7 0 R'), 10: '<< /F1 9 0 R >>',
    }],
  ])('though %s', async (_, objects) => {
    const doc = await load(damaged(objects), null);
    for (const index of [0, 1]) await add(doc, index);
    for (const index of [0, 1]) expect(holdsItself(doc.getPage(index).node)).toBe(false);
    expect(await texts(await save(doc))).toEqual(['FirstAdded', 'SecondAdded', 'Third']);
  });

  test('and what all the pages draw with is in the file once, not once for each of them', async () => {
    const shared = (content: number) => page('/Resources 10 0 R').replace('6 0 R', `${content} 0 R`);
    const doc = await load(damaged({ 3: shared(6), 4: shared(7), 5: shared(8), 10: '<< /Font 11 0 R /XObject 12 0 R >>', 11: '<< /F1 9 0 R /Shared 9 0 R >>', 12: '<< /Shared null >>' }), null);
    for (const index of [0, 1, 2]) await add(doc, index);
    const result = await save(doc, { useObjectStreams: false });
    expect(written(result).match(/\/Shared/g)).toHaveLength(2);
    expect(await texts(result)).toEqual(['FirstAdded', 'SecondAdded', 'ThirdAdded']);
  });
});

// ---------------------------------------------------------------- locked files

describe('a locked file', () => {
  /** Two pages of text, locked against changes only (an empty password opens it) or against opening. */
  async function locked(password: string, packed: boolean): Promise<Uint8Array> {
    const doc = await PDFDocument.create();
    doc.setTitle('Молба');
    doc.setAuthor('Мария');
    doc.setModificationDate(new Date('2020-02-20T20:20:20Z'));
    for (const text of ['Locked away', 'And its second page']) doc.addPage(A4).drawText(text, { x: 40, y: 780, font: await doc.embedFont(StandardFonts.Helvetica) });
    doc.encrypt({ ownerPassword: 'owner', userPassword: password });
    return doc.save({ useObjectStreams: packed });
  }

  // Written the loose way, or the packed way, as most programs of today write.
  test.each([['', false], ['secret', false], ['', true], ['secret', true]])('locked with "%s", packed: %s, comes out open, and says so everywhere', async (password, packed) => {
    const source = await locked(password, packed);
    await expect(PDFDocument.load(source)).rejects.toThrow('encrypted');

    const result = await save(await load(source, password));
    expect(await texts(result)).toEqual(['Locked away', 'And its second page']);
    // Not even what the old file left behind says that the new one is locked.
    expect((await PDFDocument.load(result)).isEncrypted).toBe(false);
    expect(written(result)).not.toContain('/Encrypt');
  });

  // Of the packed way only. A file that pdf-lib locks and writes loosely is no use here: it leaves the words in it unlocked.
  test('still says what it is, whose, and when it was last changed', async () => {
    const result = await save(await load(await locked('secret', true), 'secret'));
    const reread = await PDFDocument.load(result, { updateMetadata: false });
    expect(reread.getTitle()).toBe('Молба');
    expect(reread.getAuthor()).toBe('Мария');
    expect(reread.getModificationDate()).toEqual(new Date('2020-02-20T20:20:20Z'));
  });

  // What pdf-lib makes of a locked file when nothing is swept after it: every reader opens the
  // new file, and pdf-lib takes it for locked, by the old list of contents written into it again.
  test.each([[''], ['secret']])('unlocked by a program that left the lock "%s" written in it, is read as the open file it is', async (password) => {
    const unlocked = await PDFDocument.load(await locked(password, true), { password, updateMetadata: false });
    const source = await unlocked.save({ updateFieldAppearances: false });
    await expect(PDFDocument.load(source)).rejects.toThrow('encrypted');
    expect(await texts(source)).toEqual(['Locked away', 'And its second page']);

    // Its list of contents does not lead to that lock, so a password makes no difference.
    for (const given of [null, password]) {
      const result = await save(await load(source, given));
      expect(await texts(result)).toEqual(['Locked away', 'And its second page']);
      const reread = await PDFDocument.load(result);
      expect(reread.isEncrypted).toBe(false);
      // That program lost the title: it is in there, but nothing leads to it, and no reader shows it.
      expect(reread.getTitle()).toBeUndefined();
      expect(written(result)).not.toContain('/Encrypt');
    }
  });
});
