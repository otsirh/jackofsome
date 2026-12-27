import {
  decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFInvalidObject, PDFName, PDFNull, PDFRef, type PDFObject, type PDFPage, type PDFRawStream,
} from '@cantoo/pdf-lib';
import { deflateSync } from 'node:zlib';
import { describe, expect, test } from 'vitest';
import { closed, settle } from '../src/engine/settle.ts';

// What the finished file looks like for each of these is tested in export.test.ts.

const n = PDFName.of;
const bytes = (text: string) => new Uint8Array(Buffer.from(text, 'latin1'));
const text = (content: Uint8Array) => Buffer.from(content).toString('latin1');

describe('content', () => {
  test.each([
    'q 1 0 0 1 5 5 cm q Q Q',
    'q BT /P <</MCID 0>> BDC (Q) Tj EMC ET Q\n',
    '0 0 9 9 re W n 0 0 m 9 9 l S 0 0 m 9 9 l 9 0 l h f* q Q',
    'BX /P BMC EMC EX q 9 0 0 9 0 0 cm BI /W 1 /H 1 /BPC 8 /CS /G ID Q\nEI Q\n',
    // Read by everyone as if they were not there, wherever the content stands.
    'ET EMC EX n f',
    // A text does not hold another one, so one ET ends both.
    'BT BT ET',
    // Marks keep words apart as well as a space does.
    'q/F1 9 Tf[(a)-1.5.5(b)]TJ<51>Tj(Q)Tj%Q\nQ',
    '',
  ])('that closes what it opens is the same: %s', (content) => {
    const given = bytes(content);
    expect(closed(given)).toBe(given);
  });

  test.each([
    ['q q Q', 'q q Q\nQ\n'],
    // The last one opened is the first one closed.
    ['q BX /P BMC BT /P BMC', 'q BX /P BMC BT /P BMC\nEMC ET EMC EX Q\n'],
    ['q BT q Q Q', 'q BT q Q Q\nET\n'],
    ['q BT BT', 'q BT BT\nET Q\n'],
    // A path is one thing, however many commands add to it.
    ['q 0 0 m 9 9 l 9 0 l h W*', 'q 0 0 m 9 9 l 9 0 l h W*\nn Q\n'],
    ['0 0 9 9 re q 5 5 l Q', '0 0 9 9 re q 5 5 l Q\nn\n'],
  ])('that leaves something open gets it closed: %s', (content, result) => {
    expect(text(closed(bytes(content)))).toBe(result);
  });

  test.each([
    ['Q 2 0 0 2 0 0 cm', '  2 0 0 2 0 0 cm\n\n'],
    // The numbers before it may be for the next command. If that needs none, readers step over them.
    ['q Q 7 7 Q l', 'q Q 7 7   l\nn\n'],
    ['q Q 7 7 Q 5 w q', 'q Q 7 7   5 w q\nQ\n'],
    ['q % Q\nQ (Q) Tj Q', 'q % Q\nQ (Q) Tj  \n\n'],
  ])('that closes what it did not open does not any more: %s', (content, result) => {
    expect(text(closed(bytes(content)))).toBe(result);
  });

  test.each([
    ['q 1 0 0RG5 w9 9 m0 9 lSQ', 'q 1 0 0\nRG\n5 w\n9 9 m\n0 9 l\nS\nQ\n\n'],
    ['fqBT(a) TjET', 'f\nq\nBT(a) Tj\nET\nQ\n'],
    ['fQ 5 w', 'f\n  5 w\n\n'],
    // The data of a small picture is no words, even without a space before it.
    ['qBI /W 1 ID fQ BTET EI Q', 'q\nBI /W 1 ID fQ BTET EI Q\n\n'],
    ['qBI /W 1 IDfQ BTET EI Q', 'q\nBI /W 1 IDfQ BTET EI Q\n\n'],
  ])('has its words put apart where only pdf.js tells them from each other: %s', (content, result) => {
    expect(text(closed(bytes(content)))).toBe(result);
  });

  test.each([
    ['q f (Q', 'q f\nQ\n'], ['q f <51', 'q f\nQ\n'], ['f [ (a) 5', 'f\n\n'], ['q f /P << /MCID 0', 'q f\nQ\n'],
    ['f % the end', 'f\n\n'], ['f % the end\n', 'f\n\n'], ['f 5 5', 'f\n\n'], ['f BI /W 1', 'f\n\n'], ['q f BI /W 9 /H 9 ID a Q', 'q f\nQ\n'],
  ])('ends with its last command: %s', (content, result) => {
    expect(text(closed(bytes(content)))).toBe(result);
  });
});

describe('a page', () => {
  async function made(...contents: string[]): Promise<{ page: PDFPage; parts: PDFRef[] }> {
    const doc = await PDFDocument.create();
    const page = doc.addPage();
    const parts = contents.map((content) => doc.context.register(doc.context.flateStream(content)));
    page.node.set(n('Contents'), doc.context.obj(parts));
    return { page, parts };
  }
  const partsOf = ({ node }: PDFPage) => node.lookup(n('Contents'), PDFArray).asArray();
  const contentsOf = (page: PDFPage) => partsOf(page).map((part) => text(decodePDFRawStream(page.doc.context.lookup(part) as PDFRawStream).decode()));

  test('that closes what it opens keeps its content as it is stored', async () => {
    const { page, parts } = await made('q', 'Q');
    settle(page.node);
    expect(partsOf(page)).toEqual(parts);
  });

  test('gets its content written anew if something is left open', async () => {
    const { page } = await made('q', '5 w');
    settle(page.node);
    expect(contentsOf(page)).toEqual(['q\n5 w\nQ\n']);
  });

  test('loses the parts that are not there', async () => {
    const { page, parts } = await made('q', 'Q');
    page.node.set(n('Contents'), page.doc.context.obj([parts[0]!, PDFRef.of(999), PDFNull, parts[1]!]));
    settle(page.node);
    expect(partsOf(page)).toEqual(parts);
    for (const nothing of [PDFNull, PDFRef.of(999), page.doc.context.obj({})]) {
      page.node.set(n('Contents'), nothing);
      settle(page.node);
      expect(partsOf(page)).toEqual([]);
    }
  });

  test('keeps a part that says in a wrong way how it is packed', async () => {
    const { page, parts } = await made('q');
    parts.push(page.doc.context.register(page.doc.context.stream('5 w', { Filter: 5 })));
    page.node.set(n('Contents'), page.doc.context.obj(parts));
    settle(page.node);
    expect(contentsOf(page)).toEqual(['q\n5 w\nQ\n']);
  });

  test('keeps a part that says by a short name how it is packed, as pdf.js reads it', async () => {
    const { page, parts } = await made('q');
    for (const entries of [{ F: 'FlateDecode' }, { F: ['Fl'], Filter: 'ASCIIHexDecode' }]) parts.push(page.doc.context.register(page.doc.context.stream(deflateSync('5 w'), entries)));
    page.node.set(n('Contents'), page.doc.context.obj(parts));
    settle(page.node);
    expect(contentsOf(page)).toEqual(['q\n5 w\n5 w\nQ\n']);
  });

  test('is taken for well made if its content cannot be read', async () => {
    const { page, parts } = await made('q');
    parts.push(page.doc.context.register(page.doc.context.stream('?', { Filter: 'Whatever' })));
    page.node.set(n('Contents'), page.doc.context.obj(parts));
    settle(page.node);
    expect(partsOf(page)).toEqual(parts);
  });

  describe.each([['Font', '/F1 9 Tf'], ['XObject', '/X1 Do'], ['ExtGState', '/G1 gs']])('whose list for %s is none', (kind, command) => {
    const OTHER = { ColorSpace: { C1: 'DeviceGray' } };
    async function without(list: (page: PDFPage) => PDFObject, content: string) {
      const { page, parts } = await made(content);
      const { context } = page.doc;
      const resources = context.obj(OTHER);
      resources.set(n(kind), list(page));
      page.node.set(n('Resources'), context.register(resources));
      settle(page.node);
      const isAsStored = partsOf(page).every((part, index) => part === parts[index]);
      const contents = contentsOf(page);
      // Whatever becomes of it, something can be drawn on the page now.
      expect(() => page.drawText('Here')).not.toThrow();
      return { isAsStored, contents, resources, own: page.node.Resources()! };
    }
    const none = ({ doc }: PDFPage) => doc.context.obj([]);
    const unreadable = ({ doc }: PDFPage) => doc.context.register(PDFInvalidObject.of(bytes(')')));

    test('loses that list if it asks for nothing in there', async () => {
      const { isAsStored, resources, own } = await without(none, '5 w');
      expect(isAsStored).toBe(true);
      expect(own.has(n('ColorSpace'))).toBe(true);
      // Another page may have the same list.
      expect(resources.lookup(n(kind))).toBeInstanceOf(PDFArray);
    });

    // pdf.js gives up there, so nobody has seen what comes after it.
    test.each([
      ['if it asks for something in there', none, `5 w ${command} 6 w`], ['if there is no telling what is in the list', unreadable, '5 w 6 w'],
    ])('is drawn as one thing of its own, with that list, %s', async (_, list, content) => {
      const { contents, resources, own } = await without(list, content);
      expect(contents).toEqual(['/Page Do']);
      const drawing = own.lookup(n('XObject'), PDFDict).lookup(n('Page')) as PDFRawStream;
      expect(text(decodePDFRawStream(drawing).decode())).toBe(content);
      expect(drawing.dict.lookup(n('Resources'))).toBe(resources);
      expect(own.has(n('ColorSpace'))).toBe(false);
    });
  });

  test('cannot be drawn on if nobody can tell what it draws, nor what is in a list of it', async () => {
    const { page } = await made();
    const { context } = page.doc;
    const part = context.register(context.stream('?', { Filter: 'Whatever' }));
    page.node.set(n('Resources'), context.obj({ Font: context.register(PDFInvalidObject.of(bytes(')'))) }));
    page.node.set(n('Contents'), context.obj([part, part]));
    expect(() => settle(page.node)).toThrow('Nobody can tell');
    // One part alone becomes that drawing as it is, and nobody has to know what is in it.
    page.node.set(n('Contents'), part);
    settle(page.node);
    expect(contentsOf(page)).toEqual(['/Page Do']);
    const drawing = () => page.node.Resources()!.lookup(n('XObject'), PDFDict).lookup(n('Page')) as PDFRawStream;
    expect(drawing().dict.get(n('Filter'))).toBe(n('Whatever'));
    // Also if it says by a short name that it is not packed. pdf.js goes by that, and the drawing has to say it too.
    page.node.set(n('Contents'), context.register(context.stream('5 w', { F: null, Filter: 'FlateDecode' })));
    settle(page.node, true);
    expect(['F', 'Filter'].map((key) => String(drawing().dict.get(n(key), true)))).toEqual(['null', '/FlateDecode']);
  });
});
