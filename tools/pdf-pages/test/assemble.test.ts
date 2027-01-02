import {
  degrees, PDFArray, PDFDict, PDFDocument, PDFHexString, PDFInvalidObject, PDFName, PDFNumber, PDFRawStream, PDFString, decodePDFRawStream,
  type PDFContext, type PDFObject, type PDFRef, type PDFPage,
} from '@cantoo/pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import '../../../packages/pdf/test/ownWorker.ts';
import { describe, expect, test } from 'vitest';
import { rawPages, rawPdf, stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { drawnOn, shownBox } from '../../../packages/pdf/src/copy/drawn.ts';
import { attachedInEveryWay, listedIn } from '../../../packages/pdf/test/attached.ts';
import { assemble, type SourceData } from '../src/engine/assemble.ts';
import { movePages, SourceError, StillThereError, turnPages, type Page, type Turn } from '../src/engine/pages.ts';

const n = PDFName.of;
const page = (source: string, index: number, turn: Turn = 0): Page => ({ id: `${source}${index}`, source, index, turn });
const pdf = (bytes: Uint8Array, password: string | null = null) => ({ kind: 'pdf', bytes, password }) satisfies SourceData;

async function make(build: (doc: PDFDocument) => void | Promise<void>): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  await build(doc);
  return doc.save();
}
const withText = (doc: PDFDocument, ...texts: string[]): PDFPage[] =>
  texts.map((text) => {
    const added = doc.addPage([300, 400]);
    added.drawText(text, { x: 20, y: 200 });
    return added;
  });

/** A page with content written by hand, and resources that other pages may share. */
function drawn(doc: PDFDocument, content: string, resources: PDFObject): PDFPage {
  const added = doc.addPage([300, 400]);
  added.node.set(n('Contents'), doc.context.register(doc.context.flateStream(content)));
  added.node.set(n('Resources'), resources);
  return added;
}
/** A drawing kept in the file, for pages to show by name. */
const drawing = (doc: PDFDocument, content: string, extra: Parameters<PDFContext['stream']>[1] = {}) =>
  doc.context.register(doc.context.stream(content, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 100], ...extra }));
const resourceNames = (added: PDFPage, kind: string) => added.node.Resources()!.lookup(n(kind), PDFDict).keys().map((key) => key.decodeText());

async function texts(bytes: Uint8Array): Promise<string[]> {
  const doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  return Promise.all(Array.from({ length: doc.numPages }, async (_, index) => {
    const { items } = await (await doc.getPage(index + 1)).getTextContent();
    return items.map((item) => ('str' in item ? item.str : '')).join('');
  }));
}

/** Everything in the file, with the streams unpacked. A JPEG stays packed. */
async function everything(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes);
  return doc.context.enumerateIndirectObjects().map(([, object]) => {
    if (!(object instanceof PDFRawStream)) return String(object);
    const isJpeg = object.dict.get(n('Filter')) === n('DCTDecode');
    return `${object.dict} ${Buffer.from(isJpeg ? object.contents : decodePDFRawStream(object).decode()).toString('latin1')}`;
  }).join('\n').toLowerCase();
}
const hex = (text: string) => [...text].map((char) => char.charCodeAt(0).toString(16).padStart(2, '0')).join('');
const wide = (text: string) => [...text].map((char) => char.charCodeAt(0).toString(16).padStart(4, '0')).join('');
const contains = (haystack: string, text: string) => [text.toLowerCase(), hex(text), wide(text)].some((form) => haystack.includes(form));

test('pages from several files come out in the chosen order and rotation', async () => {
  const a = await make((doc) => void withText(doc, 'A1', 'A2', 'A3')[1]!.setRotation(degrees(270)));
  const b = await make((doc) => void withText(doc, 'B1', 'B2'));
  const result = await assemble(new Map([['a', pdf(a)], ['b', pdf(b)]]), [page('b', 1), page('a', 1, 180), page('a', 0, 90), page('b', 0)]);
  expect(await texts(result)).toEqual(['B2', 'A2', 'A1', 'B1']);
  const doc = await PDFDocument.load(result);
  expect(doc.getPages().map((added) => added.getRotation().angle)).toEqual([0, 90, 90, 0]);
});

describe('a page comes out turned the way it was shown', () => {
  /** How far pdf.js, which shows the pages, turns each of them. */
  const rotations = async (bytes: Uint8Array) => {
    const doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
    return Promise.all(Array.from({ length: doc.numPages }, async (_, index) => Number((await doc.getPage(index + 1)).rotate)));
  };
  // Only a multiple of 90 is allowed, but a file can say anything. Next to it is what pdf.js makes of it.
  const values: [string, number][] = [
    ['-90', 270], ['450', 90], ['45', 0], ['89.9', 0], ['/Ninety', 0], ['(90)', 90], ['<FEFF00390030>', 0], ['[90]', 90], ['null', 0], ['99 0 R', 0],
  ];
  const onPages = (doc: PDFDocument, value: PDFObject) => doc.getPages().forEach((added) => added.node.set(n('Rotate'), value));
  const above = (doc: PDFDocument, value: PDFObject) => doc.catalog.Pages().set(n('Rotate'), value);
  const places: [string, (doc: PDFDocument, value: PDFObject) => void][] = [
    ['on the page', onPages],
    ['in an object of its own', (doc, value) => onPages(doc, doc.context.register(value))],
    ['above the page', above],
    ['on the page and a good one above it', (doc, value) => {
      onPages(doc, value);
      above(doc, PDFNumber.of(90));
    }],
  ];

  test.each(places.flatMap(([place, put]) => values.map(([value, shown]) => ({ place, put, value, shown }))))(
    'with $value $place',
    async ({ put, value, shown }) => {
      const source = await make((doc) => {
        withText(doc, 'as it was', 'turned once');
        put(doc, PDFInvalidObject.of(new TextEncoder().encode(value))); // Written into the file as it is.
      });
      expect(await rotations(source)).toEqual([shown, shown]);
      const result = await assemble(new Map([['a', pdf(source)]]), [page('a', 0), page('a', 1, 90)]);
      expect(await rotations(result)).toEqual([shown, (shown + 90) % 360]);
    },
  );
});

describe('a page that the file lists twice', () => {
  const twice = () => make((doc) => {
    const [first] = withText(doc, 'A', 'B') as [PDFPage, PDFPage];
    doc.catalog.insertLeafNode(first.ref, 1);
  });

  test.each([[90, 0], [0, 90], [90, 270]] as const)('can be turned by %i in one place and by %i in the other', async (one, other) => {
    const result = await assemble(new Map([['a', pdf(await twice())]]), [page('a', 0, one), page('a', 1, other), page('a', 2)]);
    expect((await PDFDocument.load(result)).getPages().map((added) => added.getRotation().angle)).toEqual([one, other, 0]);
    expect(await texts(result)).toEqual(['A', 'A', 'B']);
  });

  test('can be put anywhere', async () => {
    // pdf.js takes such a file for damaged when the page comes last and is not the first one too.
    const result = await assemble(new Map([['a', pdf(await twice())]]), [page('a', 2), page('a', 0), page('a', 1)]);
    expect(await texts(result)).toEqual(['B', 'A', 'A']);
  });
});

test('nothing from a deleted page stays hidden in the file', async () => {
  const source = await make((doc) => {
    const [first, second] = withText(doc, 'KEEPTEXT', 'DELETEDTEXT') as [PDFPage, PDFPage];
    const form = doc.getForm();
    form.createTextField('form.name').addToPage(first);
    const secret = form.createTextField('form.secret');
    secret.setText('HIDDENVALUE');
    secret.addToPage(second);
    // Links are how pages usually hang on.
    first.node.addAnnot(doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 9, 9], Dest: [second.ref, 'Fit'] })));
  });
  // The library's own copying, to show what this protects from.
  const naive = await PDFDocument.create();
  naive.addPage((await naive.copyPages(await PDFDocument.load(source), [0]))[0]!);
  expect(contains(await everything(await naive.save()), 'HIDDENVALUE')).toBe(true);

  const all = await everything(await assemble(new Map([['a', pdf(source)]]), [page('a', 0)]));
  expect(contains(all, 'KEEPTEXT')).toBe(true);
  for (const text of ['DELETEDTEXT', 'HIDDENVALUE', 'secret']) expect(contains(all, text)).toBe(false);
  expect(all.match(/\/type \/page\b(?!s)/g)).toHaveLength(1);
});

test('forms stay fillable, also when both files use the same field name', async () => {
  const form = (value: string) => make((doc) => {
    const field = doc.getForm().createTextField('person.name');
    field.setText(value);
    field.addToPage(doc.addPage());
  });
  const result = await assemble(new Map([['a', pdf(await form('Maria'))], ['b', pdf(await form('Ivan'))]]), [page('a', 0), page('b', 0)]);
  const loaded = (await PDFDocument.load(result)).getForm();
  expect(loaded.getFields().map((field) => field.getName())).toEqual(['person.name', 'person_2.name']);
  expect(loaded.getTextField('person_2.name').getText()).toBe('Ivan');
  loaded.getTextField('person.name').setText('New');
  await loaded.doc.save();
});

test('two fields do not become one either if their files write the same name in two ways', async () => {
  // In UTF-16, and in UTF-8 as PDF 2.0 has it.
  const ways = [PDFHexString.fromText('Име'), PDFHexString.of(Buffer.from('\ufeffИме').toString('hex'))];
  const [a, b] = await Promise.all(ways.map((title) => make((doc) => {
    const field = doc.getForm().createTextField('name');
    field.addToPage(doc.addPage());
    field.acroField.dict.set(n('T'), title);
  })));
  const result = await assemble(new Map([['a', pdf(a!)], ['b', pdf(b!)]]), [page('a', 0), page('b', 0)]);
  const fields = await (await getDocument({ data: result.slice(), verbosity: 0 }).promise).getFieldObjects();
  expect([...fields!.keys()]).toEqual(['Име', 'Име_2']);
});

test('round buttons that are fields by themselves still exclude each other, and those of two files do not', async () => {
  const button = (left: number, value: string) => `<< /Type /Annot /Subtype /Widget /Rect [${left} 700 ${left + 20} 720] /FT /Btn /Ff ${1 << 15} /T (way) /AS /Off /AP << /N << /${value} 10 0 R /Off 10 0 R >> >> >>`;
  const { bytes } = rawPdf('form.pdf', {
    ...rawPages(['Form'], '/Annots [8 0 R 9 0 R]'),
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [8 0 R 9 0 R] >> >>',
    8: button(60, 'post'), 9: button(90, 'courier'), 10: stream('0 0 20 20 re f', '/Type /XObject /Subtype /Form /BBox [0 0 20 20]'),
  });
  const result = await assemble(new Map([['a', pdf(bytes)], ['b', pdf(bytes)]]), [page('a', 0), page('b', 0)]);
  const doc = await getDocument({ data: result, verbosity: 0 }).promise;
  const names = await Promise.all([1, 2].map(async (number) => (await (await doc.getPage(number)).getAnnotations()).map(({ fieldName }) => fieldName)));
  expect(names).toEqual([['way', 'way'], ['way_2', 'way_2']]);
});

test('of a signed form only the look of the signature comes along, and no rights that its author gave to Adobe Reader', async () => {
  const signature = '<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached /ByteRange [0 100 200 300] /Contents <00> >>';
  const { bytes } = rawPdf('form.pdf', {
    ...rawPages(['Form'], '/Annots [8 0 R]'),
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [8 0 R] /SigFlags 3 >> /Perms << /DocMDP 9 0 R /UR3 10 0 R >> >>',
    8: '<< /Type /Annot /Subtype /Widget /P 4 0 R /Rect [60 60 200 100] /FT /Sig /T (signature) /V 9 0 R /AP << /N 11 0 R >> >>',
    9: signature, 10: signature, 11: stream('0 0 99 99 re f', '/Type /XObject /Subtype /Form /BBox [0 0 140 40]'),
  });
  const result = await assemble(new Map([['a', pdf(bytes)]]), [page('a', 0)]);
  expect((await PDFDocument.load(result)).catalog.keys().map(String).sort()).toEqual(['/Pages', '/Type']);
  const all = await everything(result);
  expect(['0 0 99 99 re f', 'adbe.pkcs7'].map((text) => all.includes(text))).toEqual([true, false]);
});

test('links follow their page, by reference and by name', async () => {
  const source = await make((doc) => {
    const [first, , third] = withText(doc, 'one', 'two', 'three') as [PDFPage, PDFPage, PDFPage];
    const link = (extra: object) => first.node.addAnnot(doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 9, 9], ...extra })));
    link({ Dest: [third.ref, 'Fit'] });
    link({ A: { S: 'GoTo', D: n('chapter') } });
    doc.catalog.set(n('Dests'), doc.context.obj({ chapter: { D: [third.ref, 'Fit'] } }));
  });
  const doc = await PDFDocument.load(await assemble(new Map([['a', pdf(source)]]), [page('a', 2), page('a', 0)]));
  const annots = doc.getPage(1).node.Annots()!;
  expect(annots.size()).toBe(2);
  for (let index = 0; index < 2; index++) {
    expect(annots.lookup(index, PDFDict).lookup(n('Dest'), PDFArray).get(0)).toBe(doc.getPage(0).ref);
  }
});

test('page size set on the parent is kept', async () => {
  const source = await make((doc) => {
    const [first] = withText(doc, 'x') as [PDFPage];
    first.node.delete(n('MediaBox'));
    first.node.Parent()!.set(n('MediaBox'), doc.context.obj([0, 0, 123, 456].map((value) => PDFNumber.of(value))));
  });
  const doc = await PDFDocument.load(await assemble(new Map([['a', pdf(source)]]), [page('a', 0)]));
  expect(doc.getPage(0).getSize()).toEqual({ width: 123, height: 456 });
});

test('a file that pdf-lib unlocked and now takes for locked can be merged', async () => {
  const locked = await PDFDocument.create();
  locked.addPage([200, 200]).drawText('Locked away');
  locked.encrypt({ ownerPassword: 'abc', userPassword: 'abc' });
  const source = await (await PDFDocument.load(await locked.save(), { password: 'abc' })).save();
  await expect(PDFDocument.load(source)).rejects.toThrow('encrypted');
  const result = await assemble(new Map([['a', pdf(source)]]), [page('a', 0)]);
  expect((await PDFDocument.load(result)).getPageCount()).toBe(1);
});

test('files with a password can be merged', async () => {
  const locked = await PDFDocument.create();
  withText(locked, 'LOCKED');
  locked.encrypt({ userPassword: 'abc', ownerPassword: 'abc' });
  const result = await assemble(new Map([['a', pdf(await locked.save(), 'abc')]]), [page('a', 0)]);
  expect(await texts(result)).toEqual(['LOCKED']);
});

describe('resources that pages share', () => {
  // A page is left out, so what the other one asks for is called R1, R2 and so on, in the order in which it does.
  const keptOnly = async (build: (doc: PDFDocument) => void) => {
    const result = await assemble(new Map([['a', pdf(await make(build))]]), [page('a', 0)]);
    return { all: await everything(result), first: (await PDFDocument.load(result)).getPage(0) };
  };

  test('a page takes only what it draws from a list that all pages have', async () => {
    const { all, first } = await keptOnly((doc) => {
      const shared = doc.context.register(doc.context.obj({
        XObject: { Kept: drawing(doc, '0 0 9 9 re f % KEEPDRAWING'), Gone: drawing(doc, '0 0 9 9 re f % SECRETDRAWING') },
        ExtGState: { Faint: { CA: 0.5 }, Fainter: { CA: 0.25 } },
        // Stands in for plain colours without ever being named.
        ColorSpace: { DefaultRGB: ['CalRGB', { WhitePoint: [1, 1, 1] }] },
      }));
      drawn(doc, 'q /Faint gs /Kept Do Q', shared);
      drawn(doc, 'q /Fainter gs /Gone Do Q', shared);
    });
    expect(contains(all, 'KEEPDRAWING')).toBe(true);
    expect(contains(all, 'SECRETDRAWING')).toBe(false);
    expect(resourceNames(first, 'XObject')).toEqual(['R2']);
    expect(resourceNames(first, 'ExtGState')).toEqual(['R1']);
    expect(resourceNames(first, 'ColorSpace')).toEqual(['DefaultRGB']);
  });

  test('also when the list is kept above the pages', async () => {
    const { all, first } = await keptOnly((doc) => {
      const shared = doc.context.obj({ XObject: { Kept: drawing(doc, '% KEEPDRAWING'), Gone: drawing(doc, '% SECRETDRAWING') } });
      for (const added of [drawn(doc, '/Kept Do', shared), drawn(doc, '/Gone Do', shared)]) added.node.delete(n('Resources'));
      doc.catalog.Pages().set(n('Resources'), shared);
    });
    expect(contains(all, 'SECRETDRAWING')).toBe(false);
    expect(resourceNames(first, 'XObject')).toEqual(['R1']);
  });

  test('what a drawing asks the page for stays, whether or not it has a list of its own', async () => {
    const { all, first } = await keptOnly((doc) => {
      const font = () => doc.context.register(doc.context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica' }));
      const shared = doc.context.register(doc.context.obj({
        XObject: {
          // As files were written before drawings could have resources.
          Old: drawing(doc, '/Inner Do BT /F1 9 Tf ET'),
          Inner: drawing(doc, '% INNERDRAWING'),
          // Some readers turn to the page for what a drawing's own list lacks.
          New: drawing(doc, '/Lacking Do', { Resources: {} }),
          Lacking: drawing(doc, '% LACKINGDRAWING'),
          Gone: drawing(doc, '% SECRETDRAWING'),
        },
        Font: { F1: font(), F2: font() },
      }));
      drawn(doc, '/Old Do /New Do', shared);
      drawn(doc, '/Gone Do BT /F2 9 Tf ET', shared);
    });
    for (const text of ['INNERDRAWING', 'LACKINGDRAWING']) expect(contains(all, text)).toBe(true);
    expect(contains(all, 'SECRETDRAWING')).toBe(false);
    expect([...resourceNames(first, 'XObject'), ...resourceNames(first, 'Font')].sort()).toEqual(['R1', 'R2', 'R3', 'R4', 'R5']);
    expect(resourceNames(first, 'Font')).toHaveLength(1);
  });

  test('names are found however they are spelled', async () => {
    const { first } = await keptOnly((doc) => {
      const shared = doc.context.register(doc.context.obj({
        XObject: { Kept: drawing(doc, ''), 'Two words': drawing(doc, ''), 'A/B': drawing(doc, ''), Gone: drawing(doc, '') },
      }));
      // #70 is a p. Names end at brackets and slashes too, not only at spaces.
      drawn(doc, '[/Ke#70t Do]/Two#20words Do/A#2fB Do', shared);
    });
    expect(resourceNames(first, 'XObject').sort()).toEqual(['A/B', 'Kept', 'Two words']);
  });

  test('a page whose content cannot be read keeps its whole list', async () => {
    const source = await make((doc) => {
      const shared = doc.context.register(doc.context.obj({ XObject: { Kept: drawing(doc, ''), Other: drawing(doc, '') } }));
      // Packed in a way that only a reader of pictures would know.
      drawn(doc, '', shared).node.set(n('Contents'), doc.context.register(doc.context.stream('/Kept Do', { Filter: 'JPXDecode' })));
      drawn(doc, '/Other Do', shared);
    });
    const doc = await PDFDocument.load(await assemble(new Map([['a', pdf(source)]]), [page('a', 0)]));
    expect(resourceNames(doc.getPage(0), 'XObject').sort()).toEqual(['Kept', 'Other']);
  });

  test('what every file brings a copy of is in the new one once', async () => {
    const invoice = (index: number) => make((doc) => {
      const file = doc.context.register(doc.context.stream('the letters of the font', { Length1: 23 }));
      const font = doc.context.register(doc.context.obj({ Type: 'Font', Subtype: 'TrueType', BaseFont: 'Own', FontDescriptor: { Type: 'FontDescriptor', FontName: 'Own', FontFile2: file } }));
      const head = drawing(doc, '0 0 9 9 re f % LETTERHEAD', { Resources: { Font: { F1: font } } });
      drawn(doc, `/Head Do BT /F1 12 Tf 20 200 Td (Invoice ${index}) Tj ET`, doc.context.obj({ Font: { F1: font }, XObject: { Head: head } }));
    });
    const ids = Array.from({ length: 12 }, (_, index) => `${index + 1}`);
    const sources = new Map(await Promise.all(ids.map(async (id) => [id, pdf(await invoice(Number(id)))] as const)));
    const result = await assemble(sources, ids.map((id) => page(id, 0)));
    expect(await texts(result)).toEqual(ids.map((id) => `Invoice ${id}`));
    const all = await everything(result);
    for (const text of ['the letters of the font', 'letterhead']) expect(all.split(text), text).toHaveLength(2);
  });

  test('pages that share nothing more than they use still share it', async () => {
    const source = await make((doc) => {
      const shared = doc.context.register(doc.context.obj({ XObject: { Logo: drawing(doc, '% LOGO') } }));
      drawn(doc, '/Logo Do', shared);
      drawn(doc, '/Logo Do', shared);
    });
    const doc = await PDFDocument.load(await assemble(new Map([['a', pdf(source)]]), [page('a', 1), page('a', 0)]));
    expect(doc.getPage(0).node.get(n('Resources'))).toBe(doc.getPage(1).node.get(n('Resources')));
  });
});

describe('layers', () => {
  const layer = (doc: PDFDocument, title: string) => doc.context.register(doc.context.obj({ Type: 'OCG', Name: PDFString.of(title) }));
  const onLayer = '/OC /L1 BDC 0 0 9 9 re f EMC';
  const layersOf = (doc: PDFDocument) => {
    const properties = doc.catalog.lookup(n('OCProperties'), PDFDict);
    const count = (list: PDFObject | undefined) => (list instanceof PDFArray ? list.size() : 0);
    return { all: count(properties.lookup(n('OCGs'))), off: count(properties.lookup(n('D'), PDFDict).lookup(n('OFF'))) };
  };

  test('layers that are off stay off', async () => {
    const source = await make((doc) => {
      const hidden = layer(doc, 'hidden');
      drawn(doc, onLayer, doc.context.obj({ Properties: { L1: hidden } }));
      doc.catalog.set(n('OCProperties'), doc.context.obj({ OCGs: [hidden], D: { OFF: [hidden] } }));
    });
    const doc = await PDFDocument.load(await assemble(new Map([['a', pdf(source)]]), [page('a', 0)]));
    expect(layersOf(doc)).toEqual({ all: 1, off: 1 });
  });

  test('a layer that only deleted pages are drawn on is left out, name and all', async () => {
    const source = await make((doc) => {
      const [kept, secret] = [layer(doc, 'KEPTLAYER'), layer(doc, 'SECRETLAYER')];
      drawn(doc, onLayer, doc.context.obj({ Properties: { L1: kept } }));
      drawn(doc, onLayer, doc.context.obj({ Properties: { L1: secret } }));
      doc.catalog.set(n('OCProperties'), doc.context.obj({ OCGs: [kept, secret], D: { OFF: [secret] } }));
    });
    const result = await assemble(new Map([['a', pdf(source)]]), [page('a', 0)]);
    const all = await everything(result);
    expect(contains(all, 'KEPTLAYER')).toBe(true);
    expect(contains(all, 'SECRETLAYER')).toBe(false);
    expect(layersOf(await PDFDocument.load(result))).toEqual({ all: 1, off: 0 });
  });

  test('what is there on paper only stays so, and of several at most one is on', async () => {
    const source = await make((doc) => {
      const [paper, screen, other, secret] = ['paper', 'screen', 'other', 'secret'].map((title) => layer(doc, title)) as [PDFRef, PDFRef, PDFRef, PDFRef];
      const onLayers = '/OC /L1 BDC 0 0 9 9 re f EMC /OC /L2 BDC 0 0 9 9 re f EMC /OC /L3 BDC 0 0 9 9 re f EMC';
      drawn(doc, onLayers, doc.context.obj({ Properties: { L1: paper, L2: screen, L3: other } }));
      drawn(doc, onLayer, doc.context.obj({ Properties: { L1: secret } }));
      const AS = [
        ...['View', 'Print'].map((Event) => ({ Event, OCGs: [paper, secret, screen], Category: [Event] })),
        { Event: 'Export', OCGs: [secret], Category: ['Export'] },
      ];
      doc.catalog.set(n('OCProperties'), doc.context.obj({ OCGs: [paper, screen, other, secret], D: { AS, RBGroups: [[paper, other, secret], [screen, secret]] } }));
    });
    const doc = await PDFDocument.load(await assemble(new Map([['a', pdf(source)], ['b', pdf(source)]]), [page('a', 0), page('b', 0)]));
    const settings = doc.catalog.lookup(n('OCProperties'), PDFDict).lookup(n('D'), PDFDict);
    const layers = doc.catalog.lookup(n('OCProperties'), PDFDict).lookup(n('OCGs'), PDFArray).asArray();
    /** Each layer by its name and by which of the two files it is from. */
    const said = (list: PDFArray) => list.asArray().map((ref) => `${doc.context.lookup(ref, PDFDict).lookup(n('Name'), PDFString).decodeText()} ${layers.indexOf(ref) < 3 ? 'a' : 'b'}`);
    const uses = settings.lookup(n('AS'), PDFArray);
    expect(uses.asArray().map((_, index) => {
      const use = uses.lookup(index, PDFDict);
      return [String(use.lookup(n('Event'))), String(use.lookup(n('Category'))), ...said(use.lookup(n('OCGs'), PDFArray))];
    })).toEqual(['a', 'b'].flatMap((file) => ['View', 'Print'].map((event) => [`/${event}`, `[ /${event} ]`, `paper ${file}`, `screen ${file}`])));
    const choices = settings.lookup(n('RBGroups'), PDFArray);
    expect(choices.asArray().map((_, index) => said(choices.lookup(index, PDFArray)))).toEqual([['paper a', 'other a'], ['paper b', 'other b']]);
  });

  test('a file with layers that no kept page is drawn on gets no list of them', async () => {
    const source = await make((doc) => {
      withText(doc, 'x');
      doc.catalog.set(n('OCProperties'), doc.context.obj({ OCGs: [layer(doc, 'SECRETLAYER')], D: {} }));
    });
    const result = await assemble(new Map([['a', pdf(source)]]), [page('a', 0)]);
    expect(contains(await everything(result), 'SECRETLAYER')).toBe(false);
    expect((await PDFDocument.load(result)).catalog.has(n('OCProperties'))).toBe(false);
  });
});

/** The smallest valid JPEG header is enough: only its size is read here. */
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 10, 0, 20, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0, 0xff, 0xd9]);
const photo = (bytes = JPEG) => ({ kind: 'image', width: 20, height: 10, parts: [{ bytes, x: 0, y: 0, width: 20, height: 10 }] }) satisfies SourceData;

describe('what is on several pages, and each of them shows another part of it', () => {
  const PARTS = ['ONFIRSTPAGE', 'ONSECONDPAGE', 'ONTHIRDPAGE'];
  /** Three pages with a picture as high as all of them. Each letter is a pixel. */
  const tall = () => make((doc) => {
    const pixels = PARTS.map((words) => `${'.'.repeat(300)}${words.padEnd(20, '.')}${'.'.repeat(280)}`).join('');
    const picture = doc.context.stream(pixels, { Type: 'XObject', Subtype: 'Image', Width: 20, Height: 90, ColorSpace: 'DeviceGray', BitsPerComponent: 8 });
    const resources = doc.context.obj({ XObject: { Im: doc.context.register(picture) } });
    for (const down of [800, 400, 0]) drawn(doc, `q 300 0 0 1200 0 ${-down} cm /Im Do Q`, resources);
  });

  test('a picture comes along with only the parts that the chosen pages show', async () => {
    const all = await everything(await assemble(new Map([['a', pdf(await tall())]]), [page('a', 2), page('a', 0)]));
    expect(PARTS.map((words) => contains(all, words))).toEqual([true, false, true]);
  });

  test('of a picture that several files have, each part that is shown is there once', async () => {
    const source = pdf(await tall());
    const result = await assemble(new Map([['a', source], ['b', source], ['c', source]]), [page('a', 0), page('b', 0), page('c', 2)]);
    const [a, b, c] = (await PDFDocument.load(result)).getPages().map(({ node }) => node.Resources()!.lookup(n('XObject'), PDFDict).values()[0]);
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    const all = await everything(result);
    expect(PARTS.map((words) => all.split(words.toLowerCase()).length - 1)).toEqual([1, 0, 1]);
  });

  /** The two halves of a double page, cut in two by a program that left all of it on both of them. Behind them a page with a link to the left one. */
  const cutInTwo = () => make((doc) => {
    const Font = { F1: { Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica' } };
    const [left, right] = [0, 150].map((from) => {
      const half = drawn(doc, 'BT /F1 12 Tf 20 200 Td (LEFTHALF) Tj 150 0 Td (RIGHTHALF) Tj ET', doc.context.obj({ Font }));
      half.setCropBox(from, 0, 150, 400);
      return half;
    }) as [PDFPage, PDFPage];
    right.node.set(n('Contents'), left.node.get(n('Contents'))!);
    const [last] = withText(doc, 'LAST') as [PDFPage];
    last.node.addAnnot(doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 50, 50], Dest: [left.ref, 'Fit'] })));
  });
  const chosen = [page('a', 2), page('a', 0, 90)];

  test('the pages that carry more than they show are named, and the file comes along', async () => {
    const error = await assemble(new Map([['a', pdf(await cutInTwo())]]), chosen).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(StillThereError);
    const { pages, bytes } = error as StillThereError;
    expect(pages).toEqual([chosen[1]]);
    expect(await texts(bytes)).toEqual(['LAST', 'LEFTHALF']);
    expect(contains(await everything(bytes), 'RIGHTHALF')).toBe(true);
  });

  test('as a picture, such a page carries nothing, and links still lead to it', async () => {
    const pictures = new Map([['a0', { bytes: JPEG, width: 150, height: 400 }]]);
    const result = await assemble(new Map([['a', pdf(await cutInTwo())]]), chosen, undefined, pictures);
    expect(contains(await everything(result), 'RIGHTHALF')).toBe(false);
    const doc = await PDFDocument.load(result);
    const [last, picture] = doc.getPages() as [PDFPage, PDFPage];
    expect([picture.getSize(), picture.getRotation().angle]).toEqual([{ width: 150, height: 400 }, 90]);
    expect(resourceNames(picture, 'XObject')).toHaveLength(1);
    expect(last.node.Annots()!.lookup(0, PDFDict).lookup(n('Dest'), PDFArray).get(0)).toBe(picture.ref);
  });

  test('as a picture, a page larger than any may be in units of one point has larger ones', async () => {
    const pictures = new Map([['a0', { bytes: JPEG, width: 36_000, height: 9000 }]]);
    const picture = (await PDFDocument.load(await assemble(new Map([['a', pdf(await cutInTwo())]]), chosen, undefined, pictures))).getPage(1);
    expect([picture.getSize(), picture.node.get(n('UserUnit'))]).toEqual([{ width: 12_000, height: 3000 }, PDFNumber.of(3)]);
  });

  test('nobody is asked about pages that are all in the new file', async () => {
    const result = await assemble(new Map([['a', pdf(await cutInTwo())]]), [page('a', 1), page('a', 0)]);
    expect(await texts(result)).toEqual(['RIGHTHALF', 'LEFTHALF']);
  });
});

test('a photo becomes an A4 page that fits it', async () => {
  const result = await assemble(new Map([['i', photo()]]), [page('i', 0, 90)]);
  const added = (await PDFDocument.load(result)).getPage(0);
  expect(added.getWidth()).toBeCloseTo(841.89);
  expect(added.getRotation().angle).toBe(90);
});

test('a picture that is read in pieces gets a page as wide as A4 and as long as it takes', async () => {
  const long = (width: number, height: number, ...parts: [x: number, y: number, width: number, height: number][]): SourceData =>
    ({ kind: 'image', width, height, parts: parts.map(([x, y, width, height]) => ({ bytes: JPEG, x, y, width, height })) });
  const result = await assemble(new Map([
    ['chat', long(1080, 24_000, [0, 0, 1080, 12_064], [0, 12_000, 1080, 12_000])], ['timeline', long(24_000, 1080, [0, 0, 24_000, 1080])],
    ['roll', long(1000, 50_000, [0, 0, 1000, 50_000])], ['phone', long(1170, 2532, [0, 0, 1170, 2532])],
  ]), ['chat', 'timeline', 'roll', 'phone'].map((id) => page(id, 0)));
  const [chat, timeline, roll, phone] = (await PDFDocument.load(result)).getPages().map(({ node }) => ({
    size: shownBox(node).slice(2), unit: node.get(n('UserUnit')),
    // Where each picture begins and ends across the page and up.
    pictures: [...drawnOn(node)].filter(({ kind }) => kind === 'picture').map(({ matrix: [across, , , up, x, y] }) => [x, y, x + across, y + up].map(Math.round)),
  }));
  expect(chat).toMatchObject({ size: [595.28, expect.closeTo(13_228.44)], unit: undefined, pictures: [[0, 6579, 595, 13_228], [0, 0, 595, 6614]] });
  expect(timeline).toMatchObject({ size: [expect.closeTo(13_228.44), 595.28], pictures: [[0, 0, 13_228, 595]] });
  // No page may be longer than 14,400 units. They are larger ones here.
  expect(roll).toMatchObject({ size: [expect.closeTo(198.43), expect.closeTo(9921.33)], unit: PDFNumber.of(3), pictures: [[0, 0, 198, 9921]] });
  // One screen of a phone is seen whole, and can be printed.
  expect(phone).toMatchObject({ size: [595.28, 841.89], pictures: [[103, 0, 492, 842]] });
});

test('a photo that was added twice is in the new file once, on both of its pages', async () => {
  // As large as a photo is: with a small one the pages around it would be most of the file.
  const ending = (last: number) => photo(Uint8Array.from([...JPEG, ...Array<number>(50_000).fill(1), last]));
  const made = async (second: SourceData) => assemble(new Map([['a', ending(1)], ['b', second]]), [page('a', 0), page('b', 0, 90)]);
  const [same, other] = [await made(ending(1)), await made(ending(2))];
  expect(other.length / same.length).toBeGreaterThan(1.9);

  const pictures = async (bytes: Uint8Array) => (await PDFDocument.load(bytes)).getPages()
    .map(({ node }) => node.Resources()!.lookup(n('XObject'), PDFDict).values().map((ref) => node.context.lookup(ref)));
  const [[first], [second]] = await pictures(same) as [PDFObject[], PDFObject[]];
  expect(first).toBeInstanceOf(PDFRawStream);
  expect(second).toBe(first);
  expect(new Set((await pictures(other)).flat()).size).toBe(2);
  // Each page still turns it its own way.
  expect((await PDFDocument.load(same)).getPages().map((added) => added.getRotation().angle)).toEqual([0, 90]);
});

test('no file brings along its title, its author or what else it says about itself', async () => {
  const about = (title: string, author: string) => make((doc) => {
    withText(doc, 'Page');
    doc.setTitle(title);
    doc.setAuthor(author);
    // Most programs say it twice: in the list of the file, and in a description in XML (XMP).
    const description = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><dc:title>About ${title}</dc:title><dc:creator>By ${author}</dc:creator></x:xmpmeta>`;
    doc.catalog.set(n('Metadata'), doc.context.register(doc.context.stream(description, { Type: 'Metadata', Subtype: 'XML' })));
  });
  const files = [await about('Dismissal', 'Petrova'), await about('Salaries', 'Dimitrov')] as const;
  const words = ['Dismissal', 'Petrova', 'Salaries', 'Dimitrov', 'xmpmeta'];
  const before = (await Promise.all(files.map(everything))).join('\n');
  for (const word of words) expect(contains(before, word), word).toBe(true);

  const result = await assemble(new Map([['a', pdf(files[0])], ['b', pdf(files[1])]]), [page('a', 0), page('b', 0)]);
  expect(await texts(result)).toEqual(['Page', 'Page']);
  const after = await everything(result);
  for (const word of words) expect(contains(after, word), word).toBe(false);
});

describe('files that are attached to a document as a whole', () => {
  const withFiles = async (page: string, files: Record<string, string>) => pdf(await make(async (doc) => {
    withText(doc, page);
    for (const [name, content] of Object.entries(files)) await doc.attach(Buffer.from(content), name);
  }));
  const together = (sources: Record<string, SourceData>, order: string[], withAttached?: Set<string>) =>
    assemble(new Map(Object.entries(sources)), order.map((id) => page(id, 0)), undefined, undefined, withAttached);

  test('stay behind without a trace, but for those that are asked for', async () => {
    const sources = { a: await withFiles('Invoice', { 'factur-x.xml': 'TOTAL' }), b: await withFiles('Terms', { 'notes.txt': 'SECRET' }) };
    const without = await together(sources, ['a', 'b']);
    expect(await listedIn(without)).toEqual({});
    const all = await everything(without);
    for (const word of ['Filespec', 'EmbeddedFile', 'factur-x.xml', 'TOTAL', 'notes.txt', 'SECRET']) expect(contains(all, word), word).toBe(false);

    const one = await together(sources, ['a', 'b'], new Set(['a']));
    expect(await texts(one)).toEqual(['Invoice', 'Terms']);
    expect(await listedIn(one)).toEqual({ 'factur-x.xml': 'TOTAL' });
    for (const word of ['notes.txt', 'SECRET']) expect(contains(await everything(one), word), word).toBe(false);
  });

  test('come along only with a page of their document', async () => {
    const sources = { a: await withFiles('Letter', {}), b: await withFiles('Offer', { 'prices.csv': 'SECRET' }) };
    const result = await together(sources, ['a'], new Set(['a', 'b']));
    expect(await listedIn(result)).toEqual({});
    expect(contains(await everything(result), 'SECRET')).toBe(false);
  });

  test('stay behind if they are locked apart from the rest, for nobody could open them in the new file', async () => {
    const sources = { a: pdf(attachedInEveryWay({ lock: { revision: 5, user: 'secret', onlyFiles: true } }), '') };
    const result = await together(sources, ['a'], new Set(['a']));
    expect(await texts(result)).toEqual(['Invoice']);
    expect(await listedIn(result)).toEqual({});
    expect(contains(await everything(result), 'EmbeddedFile')).toBe(false);
  });

  test('are all there when two invoices are put together, and what both bring is there once', async () => {
    const invoice = (total: string) => withFiles(total, { 'factur-x.xml': total, 'terms.txt': 'The same terms' });
    // The first is the one whose page comes first.
    const result = await together({ a: await invoice('100'), b: await invoice('200') }, ['b', 'a'], new Set(['a', 'b']));
    expect(await listedIn(result)).toEqual({ 'factur-x.xml': '200', 'factur-x (2).xml': '100', 'terms.txt': 'The same terms' });
  });
});

test('a broken file is named', async () => {
  const error = await assemble(new Map([['bad', pdf(new Uint8Array([1, 2, 3]))]]), [page('bad', 0)]).catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(SourceError);
  expect((error as SourceError).source).toBe('bad');
});

describe('when whoever asked for the file has left', () => {
  /** A file that notes when it is reached for, and may be the moment of leaving. */
  const watched = <T extends { bytes: Uint8Array }>(read: string[], id: string, data: T, onRead?: () => void): T => ({
    ...data,
    get bytes() {
      read.push(id);
      onRead?.();
      return data.bytes;
    },
  });
  const pages = [page('a', 0), page('b', 0)];

  test('no other file is read', async () => {
    const source = pdf(await make((doc) => void withText(doc, 'text')));
    const stop = new AbortController();
    const read: string[] = [];
    const sources = new Map([['a', watched(read, 'a', source, () => stop.abort())], ['b', watched(read, 'b', source)]]);
    await expect(assemble(sources, pages, stop.signal)).rejects.toThrow(/abort/i);
    expect(read).toEqual(['a']);
    await expect(assemble(sources, pages, stop.signal)).rejects.toThrow(/abort/i);
    expect(read).toEqual(['a']);
  });

  test('nothing comes out, however far it had got', async () => {
    const stop = new AbortController();
    const last = { ...photo(), parts: [watched([], 'b', photo().parts[0]!, () => stop.abort())] };
    const sources = new Map<string, SourceData>([['a', pdf(await make((doc) => void withText(doc, 'text')))], ['b', last]]);
    await expect(assemble(sources, pages, stop.signal)).rejects.toThrow(/abort/i);
  });
});

test('moving and turning', () => {
  const pages = [0, 1, 2, 3].map((index) => page('a', index));
  const order = (list: Page[]) => list.map((item) => item.index).join('');
  expect(order(movePages(pages, new Set(['a0']), 4))).toBe('1230');
  expect(order(movePages(pages, new Set(['a3', 'a1']), 0))).toBe('1302');
  expect(movePages(pages, new Set(['a1']), 2)).toBe(pages);
  expect(turnPages([page('a', 0, 270)], new Set(['a0']))[0]!.turn).toBe(0);
});
