import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFPage, PDFRawStream, PDFString, type PDFContext, type PDFObject, type PDFRef } from '@cantoo/pdf-lib';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { deflateSync, inflateSync } from 'node:zlib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, test } from 'vitest';
import { promise } from '../../kit/test/promise.ts';
import { attach, attachedTo } from '../src/copy/attached.ts';
import { PageCopier } from '../src/copy/pages.ts';
import { leaveBehind } from '../src/copy/shared.ts';
import { REFUSING } from '../src/endless.ts';
import { load } from '../src/write.ts';

// In some of the files that are made up here two fonts are written in each other, and pdf.js itself would wait for them for ever.
const script = `${readFileSync(`${process.cwd()}/node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs`, 'utf8')}\n${REFUSING}\n//# sourceURL=worker`;
await import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(script).toString('base64')}`);

// Whatever hangs on the pages that are left out, no way may lead to it from those that are kept.

const n = PDFName.of;
type Dict = Extract<NonNullable<Parameters<PDFContext['stream']>[1]>, Record<string, unknown>>;

/** A new file with only these pages of the document, saved and read again. */
async function keep(doc: PDFDocument, kept: number[]): Promise<PDFDocument> {
  const result = await PDFDocument.create();
  const copier = new PageCopier(result);
  for (const page of copier.copy(doc, kept)) result.addPage(page);
  copier.finish();
  return PDFDocument.load(await result.save());
}

/** All that is written in a file. What is packed twice or more is unpacked as often. */
function textIn({ context }: PDFDocument): string {
  return context.enumerateIndirectObjects().flatMap(([, object]) => {
    if (!(object instanceof PDFRawStream)) return [String(object)];
    const columns = object.dict.lookupMaybe(n('DecodeParms'), PDFDict)?.lookup(n('Columns'), PDFNumber).asNumber();
    if (columns) return [String(object.dict), inRows(inflateSync(object.contents), columns)];
    const found = [String(object.dict)];
    for (let bytes: Uint8Array | undefined = object.contents; bytes; bytes = inflated(bytes)) found.push(Buffer.from(bytes).toString('latin1'));
    return found;
  }).join('\n');
}
function inflated(bytes: Uint8Array): Uint8Array | undefined {
  try {
    return inflateSync(bytes);
  } catch {
    return undefined;
  }
}

/** A picture of which only a part was kept is stored as PNG does it: each row as how it differs from what is before and above. */
function inRows(bytes: Uint8Array, columns: number): string {
  let [all, above] = ['', new Uint8Array(columns + 1)];
  for (let start = 0; start < bytes.length; start += columns + 1) {
    const row = new Uint8Array(columns + 1);
    for (let at = 1; at <= columns; at++) {
      const guess = [0, row[at - 1]!, above[at]!, (row[at - 1]! + above[at]!) >> 1][bytes[start]!];
      if (guess === undefined) throw new Error('This way to store a row is not known here');
      row[at] = bytes[start + at]! + guess;
    }
    all += Buffer.from(row.subarray(1)).toString('latin1');
    above = row;
  }
  return all;
}

describe('what is only on a page that is left out stays behind', () => {
  const put = (page: PDFPage, entries: Dict) => page.doc.context.obj(entries).entries().forEach(([key, value]) => page.node.set(key, value));
  const add = ({ context }: PDFDocument, entries: Dict | PDFObject[]) => context.register(context.obj(entries as Dict));
  const stream = ({ context }: PDFDocument, content: string, entries: Dict = {}) => context.register(context.flateStream(content, entries));
  const form = (doc: PDFDocument, content: string, entries: Dict = {}) => stream(doc, content, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 9, 9], ...entries });
  const font = (doc: PDFDocument, BaseFont: string) => add(doc, { Type: 'Font', Subtype: 'Type1', BaseFont });
  const draw = (doc: PDFDocument, content: string, Resources: Dict | PDFRef = {}): PDFPage => {
    const page = doc.addPage([300, 400]);
    put(page, { Contents: stream(doc, content), Resources });
    return page;
  };
  const annotate = (page: PDFPage, entries: Dict): PDFRef => {
    const note = add(page.doc, { Type: 'Annot', Rect: [0, 0, 9, 9], ...entries });
    page.node.addAnnot(note);
    return note;
  };

  /** The words with KEPT and with LEFT in them that come along with the first of two pages. */
  const wordsWithFirst = async (build: (doc: PDFDocument) => void): Promise<string[]> => {
    const made = await PDFDocument.create();
    build(made);
    expect(textIn(made)).toMatch(/LEFT[A-Z]+/);
    const doc = await keep(await PDFDocument.load(await made.save({ updateFieldAppearances: false })), [0]);
    return [...new Set(textIn(doc).match(/(?:KEPT|LEFT)[A-Z]+/g))].sort();
  };

  /** Whatever may have a list of its own, or the one of the whole file. Each of these asks for the drawing that is called Kept there. */
  const OWNERS: [what: string, make: (doc: PDFDocument, list: Dict) => { content?: string; list?: Dict; note?: Dict }][] = [
    ['a drawing', (doc, list) => ({ content: '/Own Do', list: { XObject: { Own: form(doc, '/Kept Do', list) } } })],
    ['a mask', (doc, list) => ({ content: '/Own gs', list: { ExtGState: { Own: { SMask: { S: 'Alpha', G: form(doc, '/Kept Do', list) } } } } })],
    ['a pattern', (doc, list) => ({ content: '/Pattern cs /Own scn', list: { Pattern: { Own: stream(doc, '/Kept Do', { PatternType: 1, ...list }) } } })],
    ['a font made of drawings', (doc, list) => ({ content: 'BT /Own 9 Tf ET', list: { Font: { Own: { Type: 'Font', Subtype: 'Type3', CharProcs: { a: stream(doc, '/Kept Do') }, ...list } } } })],
    ['the look of a note', (doc, list) => ({ note: { Subtype: 'Stamp', AP: { N: form(doc, '/Kept Do', list) } } })],
    ['the look of a box that is ticked', (doc, list) => ({ note: { Subtype: 'Widget', FT: 'Btn', AS: 'Off', AP: { N: { Yes: form(doc, '/Kept Do', list) } } } })],
    ['the icon of a button', (doc, list) => ({ note: { Subtype: 'Widget', FT: 'Btn', Ff: 1 << 16, MK: { I: form(doc, '/Kept Do', list) } } })],
    ['a mark for what is to be blacked out', (doc, list) => ({ note: { Subtype: 'Redact', RO: form(doc, '/Kept Do', list) } })],
  ];
  test.each(OWNERS)('though %s has the list of the whole file', async (_, make) => {
    expect(await wordsWithFirst((doc) => {
      const Resources = add(doc, { XObject: { Kept: form(doc, '% KEPTDRAWING'), Left: form(doc, '% LEFTDRAWING') } });
      const { content = '', list, note } = make(doc, { Resources });
      const page = draw(doc, content, list);
      if (note) annotate(page, note);
      draw(doc, '/Left Do', Resources);
    })).toEqual(['KEPTDRAWING']);
  });

  test('though it is in the list of the form, or of a field', async () => {
    expect(await wordsWithFirst((doc) => {
      const listOf = (kind: string) => ({ Font: { Helv: font(doc, `KEPTFONT${kind}`) }, XObject: { Kept: form(doc, `% KEPTDRAWING${kind}`), Left: form(doc, `% LEFTDRAWING${kind}`) } });
      const page = draw(doc, '');
      // How the field looks says nothing of where its names come from, so it is the form that is asked. Of a field's own list only the fonts are for something.
      const field = annotate(page, { Subtype: 'Widget', FT: 'Tx', T: PDFString.of('name'), DR: listOf('OFFIELD'), AP: { N: form(doc, '/Kept Do') } });
      doc.catalog.set(n('AcroForm'), doc.context.obj({ Fields: [field], DR: listOf('OFFORM') }));
      draw(doc, '');
    })).toEqual(['KEPTDRAWINGOFFORM', 'KEPTFONTOFFIELD', 'KEPTFONTOFFORM']);
  });

  test('though something on the page has the same name', async () => {
    expect(await wordsWithFirst((doc) => {
      const Own = form(doc, '/A Do', { Resources: { XObject: { A: form(doc, '% KEPTDRAWING') } } });
      const list = { XObject: { Own, A: form(doc, '% LEFTDRAWING'), B: form(doc, '% LEFTPICTURE') }, Font: { B: font(doc, 'KEPTFONT') } };
      draw(doc, '/Own Do BT /B 9 Tf (A) Tj ET', list);
      draw(doc, '/A Do /B Do', list);
    })).toEqual(['KEPTDRAWING', 'KEPTFONT']);
  });

  test('but not what the page asks for in an odd way', async () => {
    // Between a name and the command that asks for it may be a remark, a number too many, or the end of a part of the content.
    expect(await wordsWithFirst((doc) => {
      const XObject = Object.fromEntries(['A', 'B', 'C', 'D', 'Left'].map((name) => [name, form(doc, `% ${name === 'Left' ? '' : 'KEPT'}${name}${name}`)]));
      put(draw(doc, '', { XObject, Font: { F: font(doc, 'KEPTFONT') } }), {
        Contents: ['/A % the logo\nDo /B 12 Do /C', 'Do BT /F 12', 'Tf ET /D\0Do'].map((part) => stream(doc, part)),
      });
      draw(doc, '/Left Do', { XObject: { ...XObject, Left: form(doc, '% LEFTDRAWING') } });
    })).toEqual(['KEPTAA', 'KEPTBB', 'KEPTCC', 'KEPTDD', 'KEPTFONT']);
  });

  test('though the drawings on the page draw one another in every way there is', async () => {
    // On each of these steps two drawings draw both of the next step, which is more ways than anybody could count.
    expect(await wordsWithFirst((doc) => {
      const steps = Array.from({ length: 60 }, () => [doc.context.nextRef(), doc.context.nextRef()] as const);
      const listAt = (step: number) => ({ XObject: step < steps.length ? { A: steps[step]![0], B: steps[step]![1] } : { A: form(doc, '% KEPTDRAWING') } });
      steps.forEach((both, step) => both.forEach((ref) => doc.context.assign(ref, doc.context.lookup(form(doc, '/A Do /B Do', { Resources: listAt(step + 1) }))!)));
      draw(doc, '/A Do /B Do', listAt(0));
      draw(doc, '% LEFTCONTENT');
    })).toEqual(['KEPTDRAWING']);
  });

  /** What a button may lead to, and nothing else on its page does. */
  const LEADS: [what: string, make: (doc: PDFDocument, other: PDFPage) => Dict][] = [
    ['a blank page, which has its size from the list that it is in', (doc, other) => {
      doc.catalog.Pages().set(n('MediaBox'), doc.context.obj([0, 0, 300, 400]));
      for (const key of ['Contents', 'MediaBox']) other.node.delete(n(key));
      put(other, { Resources: { Font: { F1: font(doc, 'LEFTFONT') } } });
      return { S: 'GoTo', D: [other.ref, 'Fit'] };
    }],
    ['a page that does not say that it is one', (doc, other) => {
      other.node.delete(n('Type'));
      put(other, { Contents: stream(doc, '% LEFTCONTENT') });
      return { S: 'GoTo', D: [other.ref, 'Fit'] };
    }],
    ['an article that goes on there', (doc) => {
      const [thread, bead] = [doc.context.nextRef(), doc.context.nextRef()];
      doc.context.assign(thread, doc.context.obj({ F: bead, I: { Title: PDFString.of('LEFTARTICLE') } }));
      doc.context.assign(bead, doc.context.obj({ T: thread, N: bead, V: bead, R: [0, 0, 9, 9], Name: PDFString.of('LEFTPART') }));
      doc.catalog.set(n('Threads'), doc.context.obj([thread]));
      return { S: 'Thread', B: bead };
    }],
    ['a layer that something is drawn on there', (doc, other) => {
      const layer = add(doc, { Type: 'OCG', Name: PDFString.of('LEFTLAYER') });
      put(other, { Resources: { Properties: { L1: layer } } });
      doc.catalog.set(n('OCProperties'), doc.context.obj({ OCGs: [layer], D: {} }));
      return { S: 'SetOCGState', State: ['Toggle', layer] };
    }],
    // The structure for screen readers. That an element is one, it need not say.
    ['what is read out there', (doc) => ({ S: 'GoTo', D: [0, 'Fit'], SD: [add(doc, { S: 'P', ActualText: PDFString.of('LEFTTEXT') }), 'Fit'] })],
    ['the part of a print run that it is in', (doc) => ({ S: 'GoToDp', Dp: add(doc, { DPM: { Name: PDFString.of('LEFTNAME') } }) })],
    // No reader knows of this one. But whoever puts it there gets all the others along with it.
    ['the bookmarks', (doc, other) => {
      const [list, first, second] = [doc.context.nextRef(), doc.context.nextRef(), doc.context.nextRef()];
      doc.context.assign(list, doc.context.obj({ First: first, Last: second }));
      doc.context.assign(first, doc.context.obj({ Title: PDFString.of('LEFTCHAPTER'), Parent: list, Next: second }));
      doc.context.assign(second, doc.context.obj({ Title: PDFString.of('LEFTBOOKMARK'), Dest: [other.ref, 'Fit'] }));
      doc.catalog.set(n('Outlines'), list);
      return { S: 'GoTo', D: [0, 'Fit'], Bookmark: first };
    }],
  ];
  test.each(LEADS)('though a button leads to %s', async (_, make) => {
    expect(await wordsWithFirst((doc) => {
      const [page, other] = [draw(doc, ''), draw(doc, '')];
      annotate(page, { Subtype: 'Widget', FT: 'Btn', Ff: 1 << 16, T: PDFString.of('KEPTBUTTON'), A: make(doc, other) });
    })).toEqual(['KEPTBUTTON']);
  });

  // A field may have another one above it, and says which. In a damaged file, or in one made for this, that may be anything.
  test.each<[string, (doc: PDFDocument, other: PDFPage, own: PDFPage) => PDFObject]>([
    ['the page that it is on', (_doc, _other, own) => own.ref],
    ['a page that does not say that it is one', (doc, other) => {
      other.node.delete(n('Type'));
      put(other, { Contents: stream(doc, '% LEFTCONTENT') });
      return other.ref;
    }],
    ['the list of the pages, with what they share', (doc) => {
      const list = doc.catalog.get(n('Pages'))!;
      doc.context.lookup(list, PDFDict).set(n('Resources'), doc.context.obj({ XObject: { Left: form(doc, '% LEFTDRAWING') } }));
      return list;
    }],
    ['an article', (doc) => {
      const thread = add(doc, { F: { R: [0, 0, 9, 9] }, I: { Title: PDFString.of('LEFTARTICLE') } });
      doc.catalog.set(n('Threads'), doc.context.obj([thread]));
      return thread;
    }],
    ['a bookmark', (doc, other) => {
      const bookmark = add(doc, { Title: PDFString.of('LEFTBOOKMARK'), Dest: [other.ref, 'Fit'] });
      doc.catalog.set(n('Outlines'), doc.context.obj({ First: bookmark, Last: bookmark }));
      return bookmark;
    }],
  ])('though it is where the field above a kept one should be: %s', async (_, make) => {
    const made = await PDFDocument.create();
    const [page, other] = [draw(made, ''), draw(made, '')];
    const field = annotate(page, { Subtype: 'Widget', FT: 'Tx', T: PDFString.of('name'), V: PDFString.of('KEPTTEXT'), Parent: make(made, other, page) });
    made.catalog.set(n('AcroForm'), made.context.obj({ Fields: [field] }));
    const doc = await keep(await PDFDocument.load(await made.save({ updateFieldAppearances: false })), [0]);
    expect(textIn(doc)).not.toMatch(/LEFT/);
    expect(doc.getForm().getTextField('name').getText()).toBe('KEPTTEXT');
  });

  test.each<[string, (above: PDFRef) => PDFRef[] | Dict]>([
    ['Threads', (above) => [above]], ['Outlines', (above) => ({ First: above })],
  ])('but not the field above a kept one, though a damaged file has it in another list too: %s', async (list, make) => {
    const made = await PDFDocument.create();
    const above = made.context.nextRef();
    const field = annotate(draw(made, ''), { Subtype: 'Widget', Parent: above });
    made.context.assign(above, made.context.obj({ FT: 'Tx', T: PDFString.of('name'), V: PDFString.of('KEPTTEXT'), Kids: [field] }));
    made.catalog.set(n('AcroForm'), made.context.obj({ Fields: [above] }));
    made.catalog.set(n(list), made.context.obj(make(above) as Dict));
    const doc = await keep(await PDFDocument.load(await made.save({ updateFieldAppearances: false })), [0]);
    expect(doc.getForm().getTextField('name').getText()).toBe('KEPTTEXT');
  });

  // Only a word of theirs is wrong, and to most readers it does not matter.
  test.each(['Page', 'Pages', 'Catalog', 'StructElem'])('but not a field, or the one above it, that says to be something else: %s', async (Type) => {
    const made = await PDFDocument.create();
    const above = made.context.nextRef();
    const field = annotate(draw(made, ''), { Type, Subtype: 'Widget', Parent: above, Contents: PDFString.of('Your name') });
    made.context.assign(above, made.context.obj({ Type, FT: 'Tx', T: PDFString.of('name'), V: PDFString.of('KEPTTEXT'), Kids: [field] }));
    made.catalog.set(n('AcroForm'), made.context.obj({ Fields: [above] }));
    const doc = await keep(await PDFDocument.load(await made.save({ updateFieldAppearances: false })), [0]);
    expect(doc.getForm().getTextField('name').getText()).toBe('KEPTTEXT');
    expect(doc.getPage(0).node.Annots()!.lookup(0, PDFDict).lookup(n('Parent'))).toBe(doc.getForm().getTextField('name').acroField.dict);
  });

  test.each(['Page', 'Pages', 'Catalog', 'StructElem'])('but not what a button does, or a font of drawings, that says to be something else: %s', async (Type) => {
    expect(await wordsWithFirst((doc) => {
      const letters = add(doc, { Type, Subtype: 'Type3', CharProcs: { a: stream(doc, '/L Do') }, Resources: { XObject: { L: form(doc, '% KEPTLETTER') } } });
      const page = draw(doc, 'BT /F1 9 Tf (a) Tj ET', { Font: { F1: letters } });
      annotate(page, { Subtype: 'Widget', FT: 'Btn', Ff: 1 << 16, T: PDFString.of('KEPTBUTTON'), A: add(doc, { Type, S: 'URI', URI: PDFString.of('KEPTADDRESS') }) });
      draw(doc, '% LEFTPAGE');
    })).toEqual(['KEPTADDRESS', 'KEPTBUTTON', 'KEPTLETTER']);
  });

  // Without the layer, what is hidden on it would be there to see.
  test('though it is also a layer that the kept page is drawn on, of which no more than that is taken', async () => {
    expect(await wordsWithFirst((doc) => {
      const layer = add(doc, { Type: 'OCG', Name: PDFString.of('KEPTLAYER') });
      const group = add(doc, { Type: 'OCMD', OCGs: [layer], P: 'AllOn' });
      draw(doc, '/OC /L BDC EMC', { Properties: { L: group } });
      const other = draw(doc, '% LEFTPAGE');
      put(other, { Annots: [layer, group] });
      for (const [ref, text] of [[layer, 'LEFTNOTE'], [group, 'LEFTGROUP']] as const) {
        const entries = { Subtype: 'Stamp', Rect: [0, 0, 9, 9], Contents: PDFString.of(text), AP: { N: form(doc, '% LEFTLOOK') }, P: other.ref };
        for (const [key, value] of doc.context.obj(entries).entries()) doc.context.lookup(ref, PDFDict).set(key, value);
      }
      doc.context.lookup(group, PDFDict).set(n('P'), n('AllOn'));
      doc.catalog.set(n('OCProperties'), doc.context.obj({ OCGs: [layer], D: { OFF: [layer] } }));
    })).toEqual(['KEPTLAYER']);
  });

  // In a damaged file, or in one made for this, anything may be there.
  test.each<[string, (doc: PDFDocument, other: PDFPage) => PDFObject]>([
    ['a page', (_, other) => other.ref],
    ['a page that does not say that it is one', (_, other) => {
      other.node.delete(n('Type'));
      return other.ref;
    }],
    ['a page that is in no list', (doc) => add(doc, { Type: 'Page', Contents: stream(doc, '% LEFTCONTENT'), Data: PDFString.of('LEFTWORD') })],
    ['the list of the pages', (doc) => doc.catalog.get(n('Pages'))!],
    ['the whole document', (doc) => {
      doc.catalog.set(n('Data'), PDFString.of('LEFTWORD'));
      return doc.context.trailerInfo.Root!;
    }],
    ['a part of the structure', (doc) => add(doc, { Type: 'StructElem', S: 'P', ActualText: PDFString.of('LEFTTEXT') })],
    ['an article', (doc) => {
      const thread = add(doc, { F: { R: [0, 0, 9, 9] }, I: { Title: PDFString.of('LEFTARTICLE') } });
      doc.catalog.set(n('Threads'), doc.context.obj([thread]));
      return thread;
    }],
    ['a bookmark', (doc, other) => {
      const bookmark = add(doc, { Title: PDFString.of('LEFTBOOKMARK'), Dest: [other.ref, 'Fit'] });
      doc.catalog.set(n('Outlines'), doc.context.obj({ First: bookmark, Last: bookmark }));
      return bookmark;
    }],
  ])('though it is among the notes of a kept page: %s', async (_, make) => {
    expect(await wordsWithFirst((doc) => {
      const [page, other] = [draw(doc, ''), draw(doc, '% LEFTPAGE')];
      put(other, { Data: PDFString.of('LEFTDATA') });
      const note = annotate(page, { Subtype: 'Text', Contents: PDFString.of('KEPTNOTE') });
      put(page, { Annots: [make(doc, other), note] as unknown as Dict[string] });
    })).toEqual(['KEPTNOTE']);
  });

  test('though it is a note that is on no page any more, and one that is answers it', async () => {
    expect(await wordsWithFirst((doc) => {
      const removed = add(doc, { Type: 'Annot', Subtype: 'Text', Rect: [0, 0, 9, 9], Contents: PDFString.of('LEFTNOTE') });
      annotate(draw(doc, ''), { Subtype: 'Text', Contents: PDFString.of('KEPTANSWER'), IRT: removed });
    })).toEqual(['KEPTANSWER']);
  });

  // No program writes such an entry, and no reader minds it. But a file can be damaged like this, or made for it.
  test.each<[string, (doc: PDFDocument, other: PDFPage) => PDFRef]>([
    ['the commands of that page', (doc, other) => {
      const content = stream(doc, '% LEFTCONTENT');
      put(other, { Contents: content });
      return content;
    }],
    ['the list of its commands', (doc, other) => {
      const parts = add(doc, [stream(doc, '% LEFTCONTENT'), stream(doc, '% LEFTPART')]);
      put(other, { Contents: parts });
      return parts;
    }],
    ['a part of its commands', (doc, other) => {
      const parts = [stream(doc, '% LEFTCONTENT'), stream(doc, '% LEFTPART')];
      put(other, { Contents: parts });
      return parts[1]!;
    }],
    ['the commands of a page that does not say that it is one', (doc, other) => {
      const content = stream(doc, '% LEFTCONTENT');
      put(other, { Contents: content });
      other.node.delete(n('Type'));
      return content;
    }],
    ['the commands of a page that is in no list', (doc) => {
      const content = stream(doc, '% LEFTCONTENT');
      add(doc, { Type: 'Page', Contents: content });
      return content;
    }],
    ['a picture on it', (doc, other) => {
      const picture = stream(doc, 'LEFTPICTURE', { Type: 'XObject', Subtype: 'Image', Width: 11, Height: 1, ColorSpace: 'DeviceGray', BitsPerComponent: 8 });
      put(other, { Contents: stream(doc, '/X Do'), Resources: { XObject: { X: picture } } });
      return picture;
    }],
    ['a drawing on it', (doc, other) => {
      const drawing = form(doc, '% LEFTDRAWING');
      put(other, { Contents: stream(doc, '/X Do'), Resources: { XObject: { X: drawing } } });
      return drawing;
    }],
    ['a pattern on it', (doc, other) => {
      const pattern = stream(doc, '% LEFTPATTERN', { PatternType: 1 });
      put(other, { Contents: stream(doc, '/Pattern cs /X scn'), Resources: { Pattern: { X: pattern } } });
      return pattern;
    }],
    // To pdf.js such a drawing does not have to say what it is.
    ['the look of a note on it', (doc, other) => {
      const look = stream(doc, '% LEFTLOOK');
      annotate(other, { Subtype: 'Stamp', AP: { N: look } });
      return look;
    }],
    ['the look of a box on it, once that is ticked', (doc, other) => {
      const look = stream(doc, '% LEFTLOOK');
      annotate(other, { Subtype: 'Widget', FT: 'Btn', T: PDFString.of('box'), AS: 'Off', AP: { N: { Yes: look } } });
      return look;
    }],
    ['what is written in a field on it', (doc, other) => {
      const text = stream(doc, 'LEFTVALUE');
      annotate(other, { Subtype: 'Widget', FT: 'Tx', T: PDFString.of('name'), V: text });
      return text;
    }],
    ['what is written in a note on it, in bold letters and others', (doc, other) => {
      const text = stream(doc, '<body><b>LEFTRICH</b></body>');
      annotate(other, { Subtype: 'FreeText', RC: text });
      return text;
    }],
    ['what is read out of it', (doc, other) => {
      const said = add(doc, { ActualText: PDFString.of('LEFTTEXT') });
      put(other, { Contents: stream(doc, '/Span /X BDC EMC'), Resources: { Properties: { X: said } } });
      return said;
    }],
  ])('though something leads there that has no business to: %s', async (_, make) => {
    expect(await wordsWithFirst((doc) => {
      const [page, other] = [draw(doc, '% KEPTCONTENT\nBT /F1 9 Tf (a) Tj ET'), draw(doc, '% LEFTPAGE')];
      const stray = make(doc, other);
      const Resources = { Font: { F1: add(doc, { Type: 'Font', Subtype: 'Type1', BaseFont: 'KEPTFONT', FirstChar: stray }) } };
      put(page, { MediaBox: [0, 0, 300, stray], Resources });
      annotate(page, { Subtype: 'Text', Contents: PDFString.of('KEPTNOTE'), AP: stray, Border: [0, 0, stray] });
    })).toEqual(['KEPTCONTENT', 'KEPTFONT', 'KEPTNOTE']);
  });

  test('though it is said to be see-through in what is see-through in a picture', async () => {
    expect(await wordsWithFirst((doc) => {
      const picture = (word: string, more: Dict = {}) => stream(doc, word, { Type: 'XObject', Subtype: 'Image', Width: word.length, Height: 1, ColorSpace: 'DeviceGray', BitsPerComponent: 8, ...more });
      const other = picture('LEFTPICTURE');
      draw(doc, '/X Do', { XObject: { X: picture('KEPTPICTURE', { SMask: picture('KEPTMASK', { SMask: other, Mask: other }) }) } });
      draw(doc, '/X Do', { XObject: { X: other } });
    })).toEqual(['KEPTMASK', 'KEPTPICTURE']);
  });

  test('but not what the kept page draws as well', async () => {
    expect(await wordsWithFirst((doc) => {
      const [page, other] = [draw(doc, ''), draw(doc, '% LEFTPAGE')];
      // A page may draw all that is on another one, or a part of it.
      const [shared, whole, look] = [stream(doc, '% KEPTCONTENT'), form(doc, '% KEPTDRAWING'), stream(doc, '% KEPTLOOK')];
      const picture = stream(doc, 'KEPTPICTURE', { Type: 'XObject', Subtype: 'Image', Width: 11, Height: 1, ColorSpace: 'DeviceGray', BitsPerComponent: 8, SMask: stream(doc, 'KEPTMASK', { Subtype: 'Image' }) });
      const list = { XObject: { Whole: whole, X: picture } };
      put(page, { Contents: [shared, stream(doc, '/Whole Do /X Do')], Resources: list });
      put(other, { Contents: [shared, whole, look], Resources: list });
      annotate(page, { Subtype: 'Stamp', AP: { N: look } });
      const [value, rich] = [stream(doc, 'KEPTVALUE'), stream(doc, '<body><b>KEPTRICH</b></body>')];
      const field = add(doc, { FT: 'Tx', T: PDFString.of('name'), V: value, RV: rich });
      for (const one of [page, other]) annotate(one, { Subtype: 'Widget', Parent: field, RC: rich });
      // Each part of what a box looks like may be an object of its own.
      const states = add(doc, { Yes: stream(doc, '% KEPTTICK'), Off: stream(doc, '% KEPTEMPTY') });
      annotate(page, { Subtype: 'Widget', FT: 'Btn', T: PDFString.of('box'), AS: 'Off', AP: add(doc, { N: states }), MK: add(doc, { CA: PDFString.of('4'), IF: add(doc, { SW: 'KEPTFIT' }) }) });
    })).toEqual(['KEPTCONTENT', 'KEPTDRAWING', 'KEPTEMPTY', 'KEPTFIT', 'KEPTLOOK', 'KEPTMASK', 'KEPTPICTURE', 'KEPTRICH', 'KEPTTICK', 'KEPTVALUE']);
  });

  test('but not what the page may draw, if nobody can read what it does', async () => {
    expect(await wordsWithFirst((doc) => {
      const picture = (word: string) => stream(doc, word, { Type: 'XObject', Subtype: 'Image', Width: word.length, Height: 1, ColorSpace: 'DeviceGray', BitsPerComponent: 8 });
      const inner = form(doc, '/P Do', { Resources: { XObject: { P: picture('KEPTPICTURE') } } });
      const letters = { Type: 'Font', Subtype: 'Type3', CharProcs: { a: stream(doc, '/L Do') }, Resources: { XObject: { L: form(doc, '% KEPTLETTER') } } };
      const layers = ['KEPTLAYER', 'LEFTLAYER'].map((Name) => add(doc, { Type: 'OCG', Name: PDFString.of(Name) })) as [PDFRef, PDFRef];
      doc.catalog.set(n('OCProperties'), doc.context.obj({ OCGs: layers }));
      const page = draw(doc, '', { XObject: { Inner: inner }, Font: { F1: letters }, ExtGState: { G: { SMask: { S: 'Alpha', G: form(doc, '% KEPTMASK') } } }, Properties: { L: layers[0] } });
      // Packed in a way that only a reader of pictures would know.
      put(page, { Contents: doc.context.register(doc.context.stream('/Inner Do', { Filter: 'JPXDecode' })) });
      annotate(page, { Subtype: 'Link', A: { S: 'SetOCGState', State: ['Toggle', ...layers] } });
      draw(doc, '% LEFTPAGE', { Properties: { L: layers[1] } });
    })).toEqual(['KEPTLAYER', 'KEPTLETTER', 'KEPTMASK', 'KEPTPICTURE']);
  });

  // Which one is chosen is said by a name. Some programs write it, or what the button stands for, as a text.
  test.each<[string, PDFObject, string]>([
    ['a kept one', n('KEPTC'), '/KEPTC'], ['a kept one, as a text', PDFString.of('KEPTTHIRD'), '(KEPTTHIRD)'], ['none', n('Off'), '/Off'],
    ['that one', n('LEFTB'), '/Off'], ['that one, as a text', PDFString.of('LEFTSECOND'), '/Off'],
  ])('though it is a button of the same group, of which is chosen: %s', async (_, chosen, still) => {
    const made = await PDFDocument.create();
    const [page, other] = [draw(made, ''), draw(made, '')];
    const group = made.context.nextRef();
    const button = (on: PDFPage, state: string) => annotate(on, { Subtype: 'Widget', Parent: group, AS: 'Off', AP: { N: { [state]: form(made, '') } } });
    const Kids = [button(page, 'KEPTA'), button(other, 'LEFTB'), button(page, 'KEPTC')];
    // What each of them stands for, by its place among them.
    const Opt = ['KEPTFIRST', 'LEFTSECOND', 'KEPTTHIRD'].map((text) => PDFString.of(text));
    made.context.assign(group, made.context.obj({ FT: 'Btn', Ff: 1 << 15, T: PDFString.of('one of three'), V: chosen, DV: chosen, Opt, Kids }));
    made.catalog.set(n('AcroForm'), made.context.obj({ Fields: [group] }));

    const doc = await keep(await PDFDocument.load(await made.save({ updateFieldAppearances: false })), [0]);
    expect(textIn(doc)).not.toMatch(/LEFT/);
    const { acroField } = doc.getForm().getRadioGroup('one of three');
    expect(['V', 'DV'].map((key) => String(acroField.dict.get(n(key))))).toEqual([still, still]);
    expect(acroField.getOnValues().map(String)).toEqual(['/KEPTA', '/KEPTC']);
    expect(acroField.getExportValues()!.map((text) => text.decodeText())).toEqual(['KEPTFIRST', 'KEPTTHIRD']);
  });
});

const COMMANDS = {
  XObject: (name: string) => `/${name} Do`,
  Font: (name: string) => `BT /${name} 9 Tf ET`,
  // What only says how to paint is not to be seen before something is painted.
  ExtGState: (name: string) => `/${name} gs 0 0 9 9 re f`,
  Pattern: (name: string) => `/Pattern cs /${name} scn 0 0 9 9 re f`,
  Shading: (name: string) => `/${name} sh`,
  Properties: (name: string) => `/Span /${name} BDC EMC`,
};
type Kind = keyof typeof COMMANDS;
const KINDS = Object.keys(COMMANDS) as Kind[];
/** So few that the same name stands for one thing in this list and for another one in that. */
const NAMES = ['A', 'B', 'C', 'D'];

type List = { [kind in Kind]?: Record<string, Thing> };
/** A picture with a word in each of its rows. Where a part of it is drawn, the other rows are cut off, and still in the file. */
interface Tall {
  ref: PDFRef;
  rows: string[];
}
const ROWS = 12;
/** All that is drawn here is as large as this, so that nothing but the part itself cuts anything off. */
const SIDE = 9;
/** The rows from one up to another. */
interface Part {
  of: Tall;
  from: number;
  to: number;
}
/** Something that has a word of its own in it, such as WORD12D. */
interface Thing {
  word: string;
  ref: PDFRef;
  /** What comes along with it in any case. */
  parts: Thing[];
  /** What is asked for by name when it is drawn, and the list that it has for that, if it has one. */
  asks: (readonly [Kind, string])[];
  list?: List;
  shows?: Part[];
  /** Whether it is a font whose letters are in the file. */
  isInside?: boolean;
}
interface Field {
  ref: PDFRef;
  name: string;
  words: string[];
  above?: Field;
  /** A list of its own, for the fonts that it may be filled in with. */
  list?: List;
  /** What the one is called that it says it is to be filled in with. The form has it. */
  font?: string;
  /** Of several buttons, the one that is chosen. */
  chosen?: Note;
}
interface Note {
  ref: PDFRef;
  /** Undefined if it is on no page any more, and something still leads to it. */
  page?: number;
  words: string[];
  looks: Thing[];
  field?: Field;
  /** It comes along only with this page, or with another one in its place. */
  leadsTo?: number;
  /** How far down on that page. No two places are as far down, so this says which one is meant. */
  top?: number;
  /** This is the window of that one. It comes along only if both are on one page: alone it has nothing to show. */
  comment?: Note;
  /** Whose words it says: its own, or those of its comment, if it knows that one. */
  speaker?: Note;
  /** The first note of its group. To a reader, this one says the same. */
  first?: Note;
}

/**
 * A document of pages that share what they can in every way there is, and what should come along with some of them. `on` gets to
 * know what each word is on. Several documents may have one in common, and then no word is in two of them.
 */
function maze(doc: PDFDocument, seed: number, on: Map<string, string>) {
  const { context, catalog } = doc;
  const next = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32;
  const chance = (share: number) => next() < share;
  const upTo = (most: number) => Math.floor(next() * (most + 1));
  const one = <T>(of: readonly T[]): T => of[upTo(of.length - 1)]!;
  const several = <T>(most: number, make: (index: number) => T): T[] => Array.from({ length: upTo(most) }, (_, index) => make(index));
  const put = (page: PDFPage, entries: Dict) => context.obj(entries).entries().forEach(([key, value]) => page.node.set(key, value));

  const word = (what: string) => {
    const own = `WORD${on.size}D`;
    on.set(own, what);
    return own;
  };
  const text = (what: string) => PDFString.of(word(what));
  /** Packed twice, so that whoever unpacks it once finds nothing. */
  const packed = (what: string) => context.register(context.flateStream(deflateSync(word(what))));
  /** What programs hang on anything for themselves. */
  const hung = (): Dict => (chance(0.7) ? {} : one<() => Dict>([
    () => ({ PieceInfo: { Editor: { Private: packed('a private copy') } } }),
    () => ({ Metadata: packed('a description') }),
    () => ({ AF: [{ Type: 'Filespec', EF: { F: packed('a file out of sight') } }] }),
  ])());

  // ---------------------------------------------------------------- resources

  const all: List = {};
  const allRef = context.nextRef();
  const made = Object.fromEntries(KINDS.map((kind) => [kind, []])) as unknown as Record<Kind, Thing[]>;
  const layers: Thing[] = [];
  const talls = several(2, (): Tall => {
    const rows = Array.from({ length: ROWS }, (_, row) => word(`row ${row + 1} of a tall picture`));
    return { rows, ref: context.register(context.flateStream(rows.map((own) => own.padEnd(10)).join(''), { Type: 'XObject', Subtype: 'Image', Width: 10, Height: ROWS, ColorSpace: 'DeviceGray', BitsPerComponent: 8 })) };
  });
  const thing = (kind: Kind, depth: number): Thing => {
    if (made[kind].length > 0 && chance(0.4)) return one(made[kind]);
    const added = make[kind](depth);
    made[kind].push(added);
    return added;
  };
  const listOf = (share: number, depth: number): List => Object.fromEntries(KINDS.filter(() => chance(share)).map((kind) => [
    kind, Object.fromEntries(NAMES.filter(() => chance(share)).map((name) => [name, thing(kind, depth)])),
  ]));
  /** The tall pictures are in each of them, whether anything asks for them or not. */
  const written = (list: List) => context.obj(Object.fromEntries(Object.entries({ XObject: {}, ...list }).map(([kind, entries]) => [
    kind, Object.fromEntries([...Object.entries(entries).map(([name, { ref }]) => [name, ref]), ...(kind === 'XObject' ? talls.map(({ ref }, at) => [`T${at}`, ref]) : [])]),
  ])));
  /** The list of the whole file, one that is made for this, or none. */
  const listed = (depth: number): { list?: List; entry: Dict } => {
    if (depth < 3 && chance(0.4)) {
      const list = listOf(0.5, depth + 1);
      return { list, entry: { Resources: written(list) } };
    }
    return chance(0.5) ? { list: all, entry: { Resources: allRef } } : { entry: {} };
  };
  /** `share` is how often it has a part of a tall picture. */
  const asking = (share = 0.15): { asks: Thing['asks']; shows: Part[]; content: string; ref?: PDFRef } => {
    const asks = several(3, () => [one(KINDS), one(NAMES)] as const);
    const shows = talls.filter(() => chance(share)).map((of): Part => {
      const [from, to] = one([[0, 4], [2, 7], [5, 9], [8, ROWS], [0, ROWS]] as const);
      return { of, from, to };
    });
    const high = SIDE / ROWS;
    const parts = shows.map(({ of, from, to }) => `q 0 ${SIDE - to * high + 0.1} ${SIDE} ${(to - from) * high - 0.2} re W n ${SIDE} 0 0 ${SIDE} 0 0 cm /T${talls.indexOf(of)} Do Q`);
    return { asks, shows, content: [...parts, ...asks.map(([kind, name]) => COMMANDS[kind](name))].join('\n') };
  };
  const letters: ReturnType<typeof asking>[] = [];
  const drawing = (what: string, depth: number, entries: Dict): Thing => {
    const { asks, shows, content } = asking();
    const { list, entry } = listed(depth);
    const own = word(what);
    // If this is no layer but a text to be read out, it says nothing here: that is for a part of what is drawn, which asks for it by name.
    const layer = chance(0.1) ? thing('Properties', depth) : undefined;
    const ref = context.register(context.flateStream(`% ${own}\n${content}`, { ...entries, ...entry, ...(layer && { OC: layer.ref }), ...hung() }));
    return { word: own, ref, asks, shows, list, parts: layer && layers.includes(layer) ? [layer] : [] };
  };
  const form = (what: string, depth: number) => drawing(what, depth, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 9, 9] });
  const plain = (own: string, entries: Dict, parts: Thing[] = []): Thing => ({ word: own, ref: context.register(context.obj({ ...entries, ...hung() })), asks: [], parts });
  const picture = (what: string, parts: Thing[] = []): Thing => {
    const own = word(what);
    const [SMask] = parts;
    const entries = { Type: 'XObject', Subtype: 'Image', Width: own.length, Height: 1, ColorSpace: 'DeviceGray', BitsPerComponent: 8, ...(SMask && { SMask: SMask.ref }), ...hung() };
    return { word: own, ref: context.register(context.flateStream(own, entries)), asks: [], parts };
  };
  const make: Record<Kind, (depth: number) => Thing> = {
    XObject: (depth) => (chance(0.5) ? form('a drawing', depth) : picture('a picture', chance(0.3) ? [picture('what is see-through in a picture')] : [])),
    Font: (depth) => {
      const own = word('a font');
      if (chance(0.5)) return plain(own, { Type: 'Font', Subtype: 'Type1', BaseFont: own });
      const { list, entry } = listed(depth);
      // The same letters may be in several fonts.
      const letter = letters.length > 0 && chance(0.3) ? one(letters) : asking();
      letters.push(letter);
      letter.ref ??= context.register(context.flateStream(`9 0 d0\n${letter.content}`));
      return { ...plain(own, { Type: 'Font', Subtype: 'Type3', Name: own, CharProcs: { a: letter.ref }, ...entry }), asks: letter.asks, shows: letter.shows, list, isInside: true };
    },
    ExtGState: (depth) => {
      const [mask, font] = [chance(0.5) && form('a mask', depth + 1), chance(0.2) && thing('Font', depth + 1)];
      return plain(word('a setting'), { Type: 'ExtGState', Word: PDFString.of([...on.keys()].at(-1)!), ...(mask && { SMask: { S: 'Luminosity', G: mask.ref } }), ...(font && { Font: [font.ref, 9] }) }, [mask, font].filter((part) => part !== false));
    },
    Pattern: (depth) => {
      if (chance(0.6)) return drawing('a pattern', depth, { Type: 'Pattern', PatternType: 1, PaintType: 1, TilingType: 1, BBox: [0, 0, 9, 9], XStep: 9, YStep: 9 });
      const state = thing('ExtGState', depth + 1);
      const own = word('a pattern that goes from one colour to another');
      return plain(own, { Type: 'Pattern', PatternType: 2, Shading: { ShadingType: 2, Word: PDFString.of(own) }, ExtGState: state.ref }, [state]);
    },
    Shading: () => {
      const own = word('a change of colour');
      return plain(own, { ShadingType: 2, ColorSpace: 'DeviceRGB', Word: PDFString.of(own) });
    },
    Properties: () => {
      const isLayer = chance(0.6);
      const own = word(isLayer ? 'the name of a layer' : 'what is said instead');
      // Many programs give their layers the same names.
      const added = plain(own, isLayer ? { Type: 'OCG', Name: PDFString.of(chance(0.3) ? 'Layer 1' : own), Usage: { CreatorInfo: { Creator: PDFString.of(own), Subtype: 'Artwork' } } } : { ActualText: PDFString.of(own) });
      if (isLayer) layers.push(added);
      return added;
    },
  };
  for (const [kind, entries] of Object.entries(listOf(0.8, 0))) all[kind as Kind] = entries;
  context.assign(allRef, written(all));

  // -------------------------------------------------------------------- pages

  const contents: Thing[] = [];
  const pages = Array.from({ length: 5 }, (_, index) => {
    const page = doc.addPage([300, 400]);
    const parts = Array.from({ length: 1 + upTo(2) }, (): Thing => {
      if (contents.length > 0 && chance(0.2)) return one(contents);
      const { asks, shows, content } = asking(0.4);
      const own = word(`page ${index + 1}`);
      contents.push({ word: own, ref: context.register(context.flateStream(`% ${own}\n${content}`)), asks, shows, parts: [] });
      return contents.at(-1)!;
    });
    const own = chance(0.3) ? listOf(0.5, 1) : undefined;
    put(page, {
      Contents: parts.map(({ ref }) => ref), ...hung(),
      ...(chance(0.2) && { Thumb: packed('a small picture of a page') }), ...(chance(0.2) && { Vendor_Data: packed('an entry that nobody knows') }),
    });
    // Some have no list, and then it is the one above them that counts. That one also has what is of a kind that their own list lacks.
    page.node.delete(n('Resources'));
    if (own || chance(0.5)) page.node.set(n('Resources'), own ? written(own) : allRef);
    return { page, contents: parts, list: own ? { ...all, XObject: {}, ...own } : all, notes: [] as Note[] };
  });
  catalog.Pages().set(n('Resources'), allRef);

  const somewhere = () => upTo(pages.length - 1);
  /** Places that have a name, which may tell what is there. Every file has one that is called the same. */
  const places = Array.from({ length: 2 + upTo(2) }, (_, at) => {
    const [own, page] = [word('the name of a place'), somewhere()];
    // No two are as far down, and all of them are on the page.
    const top = Number(own.slice(4, -1)) / 10;
    return { name: at === 0 ? 'here' : own, page, top, goal: [pages[page]!.page.ref, 'XYZ', 0, top, 0] };
  });
  const toPlace = (): Dict => ({ S: 'GoTo', D: PDFString.of(one(places).name) });
  for (const { page } of pages) {
    if (chance(0.3)) put(page, { AA: { [one(['O', 'C'])]: toPlace() } });
    // A page may show what is on it one after the other.
    if (chance(0.2)) put(page, { PresSteps: { Type: 'NavNode', NA: toPlace(), Next: { Type: 'NavNode', PA: toPlace() } } });
  }

  const addNote = (page: number | undefined, entries: Dict, { words = [], looks = [], ...more }: Partial<Note> = {}): Note => {
    const own = word(page === undefined ? 'a note that was removed' : `a note on page ${page + 1}`);
    const shown = entries.AP ? [] : several(3, () => form('the look of a note', 1));
    const AP = Object.fromEntries(shown.map(({ ref }, at) => [['N', 'R', 'D'][at]!, ref]));
    const hints = entries.Subtype === 'Widget' && chance(0.3) ? [word('the hint of a field')] : [];
    const ref = context.register(context.obj({
      Type: 'Annot', Rect: [0, 0, SIDE, SIDE], Contents: PDFString.of(own), AP, ...(hints[0] && { TU: PDFString.of(hints[0]) }), ...hung(),
      // Most are for everybody to see, some are hidden, and some are only for paper.
      F: one([4, 4, 4, 2, 36]), ...entries,
    }));
    const note = { ref, page, words: [own, ...hints, ...words], looks: [...shown, ...looks], ...more };
    if (page !== undefined) pages[page]!.notes.push(note);
    return note;
  };
  const allNotes = () => pages.flatMap(({ notes }) => notes);
  several(6, () => addNote(somewhere(), { Subtype: 'Stamp' }));
  several(2, () => {
    const cover = form('what is to be in the place of something', 1);
    addNote(somewhere(), { Subtype: 'Redact', RO: cover.ref }, { looks: [cover] });
  });
  several(4, () => {
    const { name, page: leadsTo, top, goal } = one(places);
    const to = chance(0.5) ? PDFString.of(name) : goal;
    addNote(somewhere(), { Subtype: 'Link', ...(chance(0.5) ? { Dest: to } : { A: { S: 'GoTo', D: to } }) }, { leadsTo, top });
  });
  // An answer to a note, or one of a group with another comment. That may be on another page, or on none any more.
  const comments: Note[] = [];
  several(6, () => {
    const [first, answered, author] = [chance(0.3) ? one(comments) : undefined, chance(0.3) ? one([...comments, ...allNotes()]) : undefined, word('the author of a comment')];
    const to = first ?? answered;
    comments.push(addNote(chance(0.85) ? somewhere() : undefined, {
      Subtype: one(['Text', 'Stamp']), T: PDFString.of(author), ...(to && { IRT: to.ref }), ...(first && { RT: 'Group' }),
    }, { words: [author], first }));
  });
  // The window of a comment may be anywhere too, and one of the two may not know of the other.
  for (const comment of comments) {
    if (chance(0.3)) continue;
    const isKnownTo = one(['both', 'both', 'the window', 'the comment']);
    const window = addNote(one([comment.page, comment.page, somewhere(), undefined]), { Subtype: 'Popup', AP: {}, ...(isKnownTo !== 'the comment' && { Parent: comment.ref }) }, { comment, speaker: isKnownTo !== 'the comment' ? comment : undefined });
    if (isKnownTo !== 'the window') context.lookup(comment.ref, PDFDict).set(n('Popup'), window.ref);
  }

  // --------------------------------------------------------------------- form

  const fields: Field[] = [];
  /** Each of these only once in a file, but other files have them too. */
  const usual = ['Name', 'Amount', 'Town'];
  const named = (what: string, words: string[] = []): { name: string; words: string[] } => {
    if (usual.length > 0 && chance(0.3)) return { name: usual.pop()!, words };
    const name = word(what);
    return { name, words: [name, ...words] };
  };
  const above: Field | undefined = chance(0.5) ? { ref: context.nextRef(), ...named('the first half of a name') } : undefined;
  /** Some programs list only a part of what is under a field, something else, or nothing. */
  const isAboveOdd = chance(0.2);
  const newField = (what: string, words: string[] = []): Field => ({ ref: context.nextRef(), ...named(what, words), above: above && chance(0.5) ? above : undefined, list: chance(0.3) ? all : undefined });
  const entriesOf = ({ name, above, list }: Field): Dict => ({
    // Some programs also give a field the number that says how many pages a list has.
    T: PDFString.of(name), ...(above && { Parent: above.ref }), ...(list && { DR: allRef }), ...(chance(0.2) && { Count: upTo(2) }),
  });
  /** What is listed under a field. Something else is there only if that says itself where it belongs. */
  const listing = (refs: PDFRef[], isOdd: boolean): Dict => {
    const others = allNotes().flatMap(({ ref, field }) => (!field || context.lookup(ref, PDFDict).has(n('Parent')) ? ref : []));
    return isOdd ? one<Dict>([{}, { Kids: [] }, { Kids: others.length > 0 ? [one(others)] : [] }, { Kids: refs.slice(1) }]) : { Kids: refs };
  };
  /** A place says which field it belongs to. Some programs forget that, and then only the list of the field says it. */
  const placeOf = ({ ref, above }: Field, isOdd: boolean): Dict => ({ Subtype: 'Widget', ...((isOdd || (above && isAboveOdd) || chance(0.8)) && { Parent: ref }) });
  const addField = (field: Field, entries: Dict, notes: Note[], isOdd: boolean): void => {
    const hint = chance(0.4) ? word('the hint of a field') : undefined;
    if (hint) field.words.push(hint);
    context.assign(field.ref, context.obj({ ...entriesOf(field), ...(hint && { TU: PDFString.of(hint) }), ...hung(), ...entries, ...listing(notes.map(({ ref }) => ref), isOdd) }));
    fields.push(field);
  };
  /** With only one place, the two are mostly written as one. */
  const addPlaced = (field: Field, entries: Dict, more: Partial<Note> = {}): void => {
    field.ref = addNote(somewhere(), { ...entriesOf(field), Subtype: 'Widget', ...entries }, { ...more, field }).ref;
    fields.push(field);
  };
  several(4, () => {
    const value = word('what is filled in');
    const field = newField('the name of a field', [value]);
    const entries = { FT: 'Tx', V: PDFString.of(value) };
    const isOdd = chance(0.3);
    if (chance(0.4)) addPlaced(field, entries);
    else addField(field, entries, Array.from({ length: 1 + upTo(2) }, () => addNote(somewhere(), placeOf(field, isOdd), { field })), isOdd);
  });
  // Buttons of which one is chosen. Each has a name for that, and what it stands for is in the list of the group, in the same order.
  several(2, () => {
    const [field, isOdd] = [newField('the name of a group'), chance(0.3)];
    const buttons = Array.from({ length: 2 + upTo(2) }, () => ({ state: word('a button that is chosen'), stands: isOdd ? undefined : word('what a button stands for') }));
    const notes = buttons.map(({ state, stands }) => {
      const looks = [form('a button', 1), form('a button that is not chosen', 1)];
      return addNote(somewhere(), { ...placeOf(field, isOdd), AS: 'Off', AP: { N: { [state]: looks[0]!.ref, Off: looks[1]!.ref } } }, { field, words: [state, ...(stands ? [stands] : [])], looks });
    });
    const chosen = upTo(buttons.length - 1);
    field.chosen = notes[chosen];
    const Opt = buttons.flatMap(({ stands }) => (stands ? [PDFString.of(stands)] : []));
    addField(field, { FT: 'Btn', Ff: 1 << 15, V: buttons[chosen]!.state, DV: one(buttons).state, ...(!isOdd && { Opt }) }, notes, isOdd);
  });

  // ----------------------------------------------------------------- actions

  // An article goes on from page to page.
  const threads = several(2, () => {
    const [ref, beads] = [context.nextRef(), Array.from({ length: 3 }, () => context.nextRef())];
    context.assign(ref, context.obj({ F: beads[0]!, I: { Title: text('the title of an article') } }));
    beads.forEach((bead, at) => {
      const { node } = pages[somewhere()]!.page;
      context.assign(bead, context.obj({ T: ref, N: beads[(at + 1) % 3]!, V: beads[(at + 2) % 3]!, R: [0, 0, 9, 9] }));
      node.set(n('B'), context.obj([...((node.get(n('B')) as unknown as { asArray(): PDFObject[] } | undefined)?.asArray() ?? []), bead]));
    });
    return { ref, beads };
  });
  const element = context.register(context.obj({ ...(chance(0.5) && { Type: 'StructElem' }), S: 'P', ActualText: text('what is read out') }));
  const run = context.register(context.obj({ DPM: { Name: text('the name of a print run') } }));
  const action = (): Dict => one<() => Dict>([
    () => ({ S: 'ResetForm', Fields: fields.map(({ ref }) => ref) }),
    () => ({ S: 'Hide', T: allNotes().map(({ ref }) => ref) }),
    () => ({ S: 'GoTo', D: [pages[somewhere()]!.page.ref, 'Fit'], SD: [element, 'Fit'] }),
    toPlace,
    () => ({ S: 'GoToDp', Dp: run }),
    () => (threads.length > 0 ? { S: 'Thread', ...(chance(0.5) ? { D: one(threads).ref } : { B: one(one(threads).beads) }) } : {}),
    () => ({ S: 'SetOCGState', State: ['Toggle', ...layers.map(({ ref }) => ref)] }),
  ])();
  several(4, () => {
    const [address, icon] = [word('an address'), form('the icon of a button', 1)];
    addPlaced(newField('the name of a button'), {
      FT: 'Btn', Ff: 1 << 16, MK: { I: icon.ref }, A: { ...action(), Next: [action(), { S: 'URI', URI: PDFString.of(address) }] },
    }, { words: [address], looks: [icon] });
  });
  if (above) context.assign(above.ref, context.obj({ T: PDFString.of(above.name), ...listing(fields.filter((field) => field.above).map(({ ref }) => ref), isAboveOdd) }));

  // A script says the names of other fields. Where these do not come along, their names must not either.
  for (const field of fields) {
    const names = Array.from({ length: 1 + upTo(2) }, () => one(fields)).map(({ above, name }) => `"${[...(above ? [above.name] : []), name].join('.')}"`);
    const script = chance(0.7) ? `AFSimple_Calculate("SUM", new Array (${names.join(', ')}));` : `event.value = getField(${names[0]} + row).value;`;
    const JS = chance(0.5) ? PDFString.of(script.replace(/[()]/g, '\\$&')) : context.register(context.flateStream(script));
    if (chance(0.7)) context.lookup(field.ref, PDFDict).set(n('AA'), context.obj({ [one(['C', 'F', 'Fo'])]: { S: 'JavaScript', JS } }));
  }
  const CO = fields.filter(() => chance(0.5)).map(({ ref }) => ref);

  const formList = chance(0.5) ? all : listOf(0.5, 1);
  const fonts = Object.keys(formList.Font ?? {});
  // What the whole form says of its letters. It goes for the fields that say nothing of theirs, or something that is no text.
  const usualFont = fonts.length > 0 && chance(0.7) ? one(fonts) : undefined;
  for (const field of fields) {
    const own = fonts.length > 0 && chance(0.5) ? one(fonts) : undefined;
    field.font = own ?? usualFont;
    if (own) context.lookup(field.ref, PDFDict).set(n('DA'), PDFString.of(`/${own} 9 Tf 0 g`));
    else if (chance(0.3)) context.lookup(field.ref, PDFDict).set(n('DA'), one([PDFNumber.of(0), PDFString.of('')]));
  }
  catalog.set(n('AcroForm'), context.obj({
    CO, DR: formList === all ? allRef : written(formList), ...(usualFont && { DA: PDFString.of(`/${usualFont} ${5 + upTo(3)} Tf 0 g`) }),
    Fields: [...(above ? [above] : []), ...fields.filter((field) => !field.above)].map(({ ref }) => ref),
  }));
  catalog.set(n('OCProperties'), context.obj({ OCGs: layers.map(({ ref }) => ref), D: { Name: text('the name of a set of layers'), Order: layers.map(({ ref }) => ref) } }));
  catalog.set(n('Threads'), context.obj(threads.map(({ ref }) => ref)));
  catalog.set(n('Outlines'), context.obj({ First: { Title: text('a bookmark'), Dest: [pages[somewhere()]!.page.ref, 'Fit'] } }));
  catalog.set(n('StructTreeRoot'), context.obj({ Type: 'StructTreeRoot', K: [element] }));
  const attached = [word('a file that is attached'), word('the name of a file')] as const;
  catalog.set(n('Names'), context.obj({
    EmbeddedFiles: { Names: [PDFString.of('data.xml'), { Type: 'Filespec', F: PDFString.of('data.xml'), EF: { F: context.register(context.flateStream(deflateSync(attached[0]))) } },
      PDFString.of(attached[1]), { Type: 'Filespec', EF: { F: context.register(context.flateStream(deflateSync(`${attached[1]} again`))) } }] },
    Dests: { Names: places.flatMap(({ name, goal }) => [PDFString.of(name), goal]) },
  }));
  // Not one by one: pdf-lib gives the page a list of fonts on the way, and that one would count, though there is nothing in it.
  for (const { page, notes } of pages) if (notes.length > 0) put(page, { Annots: notes.map(({ ref }) => ref) });
  // Nobody says how deep the list of pages may be nested, and readers find the pages all the same.
  if (chance(0.03)) {
    const [root, line] = [catalog.Pages(), Array.from({ length: 6000 }, () => context.nextRef())];
    const listed = root.Kids();
    line.forEach((ref, at) => context.assign(ref, context.obj({ Type: 'Pages', Count: pages.length, Parent: line[at - 1] ?? catalog.get(n('Pages'))!, Kids: at === line.length - 1 ? listed : [line[at + 1]!] })));
    for (const { page } of pages) page.node.set(n('Parent'), line.at(-1)!);
    root.set(n('Kids'), context.obj([line[0]!]));
  }

  // ------------------------------------------------------------ what is right

  const hasField = (index: number) => pages[index]!.notes.some(({ field }) => field);
  /**
   * The words of the pages that are kept, and of all that these ask for. Some of the others have a new page in their place. The
   * same may be drawn inside of one thing and of another, and each of them has lists of its own. `isTogether` is for a file that
   * was made as if all of these lists were around it wherever it is drawn: it may have more in it than any reader looks for.
   * Of the tall pictures it says which rows there are to be seen, now or ever, and which of them no reader misses.
   */
  const expected = (
    kept: number[], replaced: number[], isTogether: boolean, hasForm = kept.some(hasField),
  ): { words: Set<string>; rows: Map<Tall, Set<number>>; sure: Map<Tall, Set<number>> } => {
    const words = new Set<string>();
    const [rows, sure] = [new Map<Tall, Set<number>>(), new Map<Tall, Set<number>>()];
    /** The lists of all that something is drawn in, on one page. What asks for the same and has the same list is the same to a reader. */
    let ways: { asks: Thing['asks']; list?: List; around: Set<List>; isSure: boolean }[] = [];
    const gather = ({ word, parts, asks, list, shows = [] }: Thing, lists: Iterable<List>, isSure = true): void => {
      words.add(word);
      for (const { of, from, to } of shows) for (const all of isSure ? [rows, sure] : [rows]) for (let row = from; row < to; row++) all.set(of, (all.get(of) ?? new Set()).add(row));
      for (const part of parts) gather(part, lists, isSure);
      const around = new Set(lists);
      if (list) around.delete(list);
      const known = ways.filter((one) => one.asks === asks && one.list === list);
      if (known.some((before) => (before.isSure || !isSure) && [...around].every((one) => before.around.has(one)))) return;
      if (isTogether) for (const one of known.flatMap((before) => [...before.around])) around.add(one);
      ways.push({ asks, list, around, isSure });
      for (const [kind, name] of asks) {
        const found = list?.[kind]?.[name];
        // Readers do not agree on where to look for what its own list lacks, or if it has none. So it is there for all of them.
        const others = found ? [found] : [...new Set([...around].flatMap((one) => one[kind]?.[name] ?? []))];
        for (const other of others) gather(other, list ? [list, ...around] : around, isSure && (other === found || (!list && others.length === 1)));
      }
    };
    const isThere = comesAlong(kept, replaced);
    for (const index of kept) {
      const { contents, list, notes } = pages[index]!;
      ways = [];
      for (const content of contents) gather({ ...content, list }, []);
      for (const { words: own, looks, field } of notes.filter(isThere)) {
        for (const word of own) words.add(word);
        for (let one = field; one; one = one.above) {
          for (const word of one.words) words.add(word);
          for (const font of Object.values(one.list?.Font ?? {})) gather(font, [one.list!]);
        }
        for (const look of looks) gather(look, hasForm ? [list, formList] : [list]);
      }
      // A font that is in the file is only for the fields that name it. The others come along with any field.
      const named = notes.filter(isThere).map(({ field }) => field?.font);
      if (hasForm) for (const [called, font] of Object.entries(formList.Font ?? {})) if (!font.isInside || named.includes(called)) gather(font, [formList]);
    }
    return { words, rows, sure };
  };
  const comesAlong = (kept: number[], replaced: number[]) => ({ leadsTo, comment, page }: Note): boolean =>
    (leadsTo === undefined || kept.includes(leadsTo) || replaced.includes(leadsTo)) && (!comment || comment.page === page);
  return { expected, comesAlong, pages, talls, attached };
}

/** What a person gets to know of a note through pdf.js, if it is there for them to see. */
interface Told {
  kind: string;
  says?: string;
  by?: string;
  type?: string;
  value?: unknown;
  hint?: string;
  /** Of the letters that something is filled in with. */
  size?: number;
  /** How far down the place is that it leads to. */
  top?: number;
  /** The same number for the places of one field. */
  field?: number;
}
type PdfjsNote = { id: string; subtype: string; contentsObj?: { str: string }; titleObj?: { str: string }; dest?: unknown } & {
  fieldType?: string; fieldName?: string; fieldValue?: unknown; alternativeText?: string; defaultAppearanceData?: { fontSize: number };
};
async function notesOn(bytes: Uint8Array, indexes: Iterable<number>): Promise<PdfjsNote[][]> {
  const doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const notes: PdfjsNote[][] = [];
  for (const index of indexes) notes.push(await (await doc.getPage(index + 1)).getAnnotations({ intent: 'any' }) as PdfjsNote[]);
  await doc.loadingTask.destroy();
  return notes;
}
const toldOf = ({ subtype, contentsObj, titleObj, fieldType, fieldValue, alternativeText, defaultAppearanceData, dest }: PdfjsNote, field?: number): Told => ({
  // What a field is called may get a number, if several files have one of that name.
  kind: subtype, says: contentsObj?.str, by: fieldType ? undefined : titleObj?.str, type: fieldType, value: fieldValue, hint: alternativeText, field,
  size: defaultAppearanceData?.fontSize, top: subtype === 'Link' && Array.isArray(dest) ? Math.round(dest[3] * 10) / 10 : undefined,
});
/** Numbers whatever it is asked about, each thing in the order in which it came up. */
const numbering = () => {
  const met = new Map<unknown, number>();
  return (one: unknown): number => met.set(one, met.get(one) ?? met.size).get(one)!;
};

/** The places of fields to which no list of the form leads. Whoever begins with that one does not know of them. */
function unlistedIn(doc: PDFDocument): string[] {
  const listed = new Set<PDFObject | undefined>();
  const open = [doc.catalog.lookupMaybe(n('AcroForm'), PDFDict)?.lookup(n('Fields'))];
  for (const list of open) {
    for (const field of list instanceof PDFArray ? list.asArray().map((ref) => doc.context.lookup(ref)) : []) {
      if (field instanceof PDFDict && !listed.has(field)) open.push(field.lookup(n('Kids')));
      listed.add(field);
    }
  }
  const notes = doc.getPages().flatMap(({ node }) => node.Annots()?.asArray() ?? []).map((ref) => doc.context.lookup(ref, PDFDict));
  return notes.filter((note) => note.lookup(n('Subtype')) === n('Widget') && !listed.has(note)).map(String);
}

/** The library pauses after every few objects for a page to stay alive. Here nobody waits for that. */
const AT_ONCE = { objectsPerTick: Infinity };

promise('of documents in which everything has a word of its own, joined or not, those of the kept pages come along and say the same, and no others do', {
  rounds: 40,
  // Up to three files. Each of their pages is kept, left out, left out with another one in its place, or kept twice.
  make: (next) => Array.from({ length: 1 + Math.max(0, next(4) - 1) }, () => ({ seed: next(65536), isAttached: next(2) === 1, fate: Array.from({ length: 5 }, () => next(4)) })),
  keep: async (files) => {
    const on = new Map<string, string>();
    const [needed, allowed] = [new Set<string>(), new Set<string>()];
    const need = (words: Iterable<string>) => [...words].forEach((word) => needed.add(word));
    const allow = (words: Iterable<string>) => [...words].forEach((word) => allowed.add(word));
    const before: Told[][] = [];
    const [fieldNumber, nameNumber] = [numbering(), numbering()];

    const result = await PDFDocument.create();
    const copier = new PageCopier(result);
    const [attachments, added, later]: [Parameters<typeof attach>[1], PDFPage[], PDFPage[]] = [[], [], []];
    for (const { seed, isAttached, fate } of files) {
      const made = await PDFDocument.create();
      const { expected, comesAlong, pages, talls, attached } = maze(made, seed, on);
      const bytes = await made.save({ updateFieldAppearances: false, addDefaultPage: false, ...AT_ONCE });
      const kept = fate.flatMap((one, index) => (one === 0 ? [index] : one === 3 ? [index, index] : []));
      const [out, replaced] = [1, 2].map((what) => fate.flatMap((one, index) => (one === what ? [index] : []))) as [number[], number[]];
      const chosen = [...kept, ...replaced];

      // As the tools do it.
      const doc = await load(bytes, null, { pages: pages.map(({ page: { ref } }) => ({ num: ref.objectNumber, gen: 0 })) });
      if (isAttached && chosen.length > 0) {
        attachments.push(...attachedTo(doc));
        need(attached);
        allow(attached);
      }
      const named = await leaveBehind(doc, chosen);
      const standIns = new Map(replaced.map((index) => [index, PDFPage.create(result)]));
      for (const page of standIns.values()) page.setSize(300, 400);
      added.push(...copier.copy(doc, kept, standIns));
      later.push(...standIns.values());

      const [needs, may] = [expected(kept, replaced, false), expected(kept, replaced, true)];
      need(needs.words);
      allow(may.words);
      const everywhere = [...pages.keys()];
      const [stay, leave] = [expected(chosen, everywhere, true).rows, expected(out, everywhere, false).rows];
      for (const tall of talls) {
        if (!may.rows.has(tall)) continue;
        need([...needs.sure.get(tall) ?? []].map((row) => tall.rows[row]!));
        const isNamed = named.some((index) => kept.includes(index) && expected([index], everywhere, true, true).rows.has(tall));
        // One row more on each side stays, because readers mix those at an edge with the next ones.
        const isSecret = (row: number) => leave.get(tall)?.has(row) && ![row - 1, row, row + 1].some((near) => stay.get(tall)?.has(near));
        allow(tall.rows.filter((_, row) => isNamed || !isSecret(row)));
      }

      const there = comesAlong(kept, replaced);
      const isKept = (note: Note) => note.page !== undefined && kept.includes(note.page) && there(note);
      for (const [at, told] of (await notesOn(bytes, kept)).entries()) {
        const notes = new Map(pages[kept[at]!]!.notes.filter(there).map((note) => [`${note.ref.objectNumber}R`, note]));
        before.push(told.filter(({ id }) => notes.has(id)).map((one) => {
          const note = notes.get(one.id)!;
          const { first, words: [own, author] } = note.speaker ?? note;
          return {
            ...toldOf(one, note.field && fieldNumber(note.field)), top: note.top,
            // Without the first one of its group it speaks for itself.
            ...(first && !isKept(first) && { says: own, by: author }),
            // What a button that is gone stands for is nobody's answer any more.
            ...(note.field?.chosen && !isKept(note.field.chosen) && { value: 'Off' }),
          };
        }));
      }
    }
    for (const page of [...added, ...later]) result.addPage(page);
    copier.finish();
    attach(result, attachments);
    const saved = await result.save(AT_ONCE);

    const doc = await PDFDocument.load(saved, { parseSpeed: Infinity });
    const found = new Set(textIn(doc).match(/WORD\d+D/g));
    const after = (await notesOn(saved, before.keys())).map((notes) => notes.map((one) => toldOf(one, one.fieldType ? nameNumber(one.fieldName) : undefined)));
    const changed = before.flatMap((notes, page) => {
      const now = after[page]!;
      if (now.length !== notes.length) return [`notes on page ${page + 1}: ${notes.map(({ kind }) => kind)} => ${now.map(({ kind }) => kind)}`];
      return notes.flatMap((was, at) => (Object.keys(was) as (keyof Told)[]).filter((key) => !isDeepStrictEqual(was[key], now[at]![key]))
        .map((key) => `${key} of a ${was.kind} on page ${page + 1}: ${JSON.stringify(was[key])} => ${JSON.stringify(now[at]![key])}`));
    });
    const told = (words: Iterable<string>, others: Set<string>) => [...words].filter((word) => !others.has(word)).map((word) => `${word}: ${on.get(word)}`);
    expect({ tooMany: told(found, allowed), missing: told(needed, found), changed, unlisted: unlistedIn(doc) }).toEqual({ tooMany: [], missing: [], changed: [], unlisted: [] });
  },
});
