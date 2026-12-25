import {
  PDFArray, PDFDict, PDFDocument, PDFName, PDFNull, PDFPage, PDFRawStream, PDFRef, PDFStream, PDFString, decodePDFRawStream,
  type PDFContext, type PDFField, type PDFObject,
} from '@cantoo/pdf-lib';
import { deflateSync } from 'node:zlib';
import { describe, expect, test } from 'vitest';
import { duplicate } from '../src/copy/duplicate.ts';
import { PageCopier } from '../src/copy/pages.ts';

// What the copying does for whole pages is tested where it is used the most: tools/pdf-pages/test/assemble.test.ts.

const n = PDFName.of;

async function make(build: (doc: PDFDocument) => void): Promise<PDFDocument> {
  const doc = await PDFDocument.create();
  build(doc);
  return PDFDocument.load(await doc.save({ updateFieldAppearances: false }));
}

/** A page with content written by hand. */
function drawn(doc: PDFDocument, content: string, resources: PDFObject = doc.context.obj({})): PDFPage {
  const added = doc.addPage([300, 400]);
  added.node.set(n('Contents'), doc.context.register(doc.context.flateStream(content)));
  added.node.set(n('Resources'), resources);
  return added;
}
const drawing = (doc: PDFDocument, content: string, extra: Parameters<PDFContext['stream']>[1] = {}) =>
  doc.context.register(doc.context.stream(content, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 100], ...extra }));
const annotate = (page: PDFPage, annotation: Parameters<PDFContext['stream']>[1]) =>
  page.node.addAnnot(page.doc.context.register(page.doc.context.obj({ Type: 'Annot', Rect: [0, 0, 9, 9], ...annotation })));

/** A new file with only these pages of the document, and everything in it, with the streams unpacked. */
async function keep(doc: PDFDocument, indexes: number[], standIn?: (result: PDFDocument) => Map<number, PDFPage>) {
  const result = await PDFDocument.create();
  const copier = new PageCopier(result);
  const standIns = standIn?.(result) ?? new Map<number, PDFPage>();
  const copies = copier.copy(doc, indexes, standIns);
  for (let index = 0; index < doc.getPageCount(); index++) {
    const page = standIns.get(index) ?? copies[indexes.indexOf(index)];
    if (page) result.addPage(page);
  }
  copier.finish();
  const saved = await PDFDocument.load(await result.save());
  const all = saved.context.enumerateIndirectObjects().map(([, object]) => {
    if (!(object instanceof PDFRawStream)) return String(object);
    return `${object.dict} ${Buffer.from(unpacked(object)).toString('latin1')}`;
  }).join('\n').toLowerCase();
  return { saved, all, unread: copier.unread.map((page) => copies.indexOf(page)) };
}
function unpacked(stream: PDFRawStream): Uint8Array {
  try {
    return decodePDFRawStream(stream).decode();
  } catch {
    return stream.contents;
  }
}
/** Whether the text is there, as plain letters or in either of the ways a PDF spells them out. */
function has(all: string, text: string): boolean {
  const codes = (digits: number) => [...text].map((char) => char.charCodeAt(0).toString(16).padStart(digits, '0')).join('');
  return [text.toLowerCase(), codes(2), codes(4)].some((form) => all.includes(form));
}

test('a button cannot bring along a field of a page that was left out', async () => {
  const source = await make((doc) => {
    const [first, second] = [doc.addPage(), doc.addPage()];
    const form = doc.getForm();
    const kept = form.createTextField('kept');
    kept.setText('KEPTVALUE');
    kept.addToPage(first);
    const secret = form.createTextField('secret');
    secret.setText('HIDDENVALUE');
    secret.addToPage(second);
    // As a button that clears or sends the fields it names. The fields are named by reference.
    annotate(first, { Subtype: 'Link', A: { S: 'ResetForm', Fields: [kept.ref, secret.ref] } });
  });
  const { saved, all } = await keep(source, [0]);
  expect(has(all, 'KEPTVALUE')).toBe(true);
  expect(has(all, 'HIDDENVALUE')).toBe(false);
  const fields = saved.getPage(0).node.Annots()!.lookup(1, PDFDict).lookup(n('A'), PDFDict).lookup(n('Fields'), PDFArray);
  expect(fields.lookup(0)).toBe(saved.getForm().getTextField('kept').acroField.dict);
  expect(fields.get(1)).toBe(PDFNull);
});

test('a drawing does not carry what only other pages draw from a list they all share', async () => {
  // As when a program wraps each page of a file in a drawing and gives them all the one list of that file.
  const source = await make((doc) => {
    const shared = doc.context.register(doc.context.obj({ XObject: { Kept: drawing(doc, '% KEEPDRAWING'), Gone: drawing(doc, '% SECRETDRAWING') } }));
    const wrapped = (content: string) => doc.context.obj({ XObject: { Page: drawing(doc, content, { Resources: shared }) } });
    drawn(doc, '/Page Do', wrapped('/Kept Do'));
    drawn(doc, '/Page Do', wrapped('/Gone Do'));
  });
  const { saved, all } = await keep(source, [0]);
  expect(has(all, 'KEEPDRAWING')).toBe(true);
  expect(has(all, 'SECRETDRAWING')).toBe(false);
  const wrapper = saved.getPage(0).node.Resources()!.lookup(n('XObject'), PDFDict).lookup(n('Page'), PDFStream);
  expect(wrapper.dict.lookup(n('Resources'), PDFDict).lookup(n('XObject'), PDFDict).keys()).toEqual([n('Kept')]);
});

test('a drawing that two kept pages show keeps what it draws for both', async () => {
  const source = await make((doc) => {
    const logo = drawing(doc, '/Mark Do', { Resources: { XObject: { Mark: drawing(doc, '% LOGOMARK'), Spare: drawing(doc, '% SPAREDRAWING') } } });
    drawn(doc, '/Logo Do /Own Do', doc.context.obj({ XObject: { Logo: logo, Own: drawing(doc, '% FIRSTOWN') } }));
    drawn(doc, '/Logo Do', doc.context.obj({ XObject: { Logo: logo } }));
  });
  const { saved, all } = await keep(source, [0, 1]);
  for (const text of ['LOGOMARK', 'FIRSTOWN']) expect(has(all, text)).toBe(true);
  expect(has(all, 'SPAREDRAWING')).toBe(false);
  const logoOf = (index: number) => saved.getPage(index).node.Resources()!.lookup(n('XObject'), PDFDict).get(n('Logo'));
  expect(logoOf(0)).toBe(logoOf(1));
});

test('the structure for screen readers stays behind, also when an action points into it', async () => {
  const source = await make((doc) => {
    const [first] = [doc.addPage(), doc.addPage()];
    const element = doc.context.register(doc.context.obj({ Type: 'StructElem', S: 'P', ActualText: PDFString.of('SECRETTEXT') }));
    annotate(first!, { Subtype: 'Link', A: { S: 'URI', URI: PDFString.of('https://example.com/KEPTADDRESS'), Next: { S: 'GoTo', SD: [element, 'Fit'] } } });
  });
  const { all } = await keep(source, [0]);
  expect(has(all, 'KEPTADDRESS')).toBe(true);
  expect(has(all, 'SECRETTEXT')).toBe(false);
});

test('a link to a page that another one stands in for leads to that one', async () => {
  const source = await make((doc) => {
    const [first, second] = [drawn(doc, '% KEPTPAGE'), drawn(doc, '% REPLACEDPAGE')];
    annotate(first, { Subtype: 'Link', Dest: [second.ref, 'Fit'] });
    annotate(second, { Subtype: 'Text', Contents: PDFString.of('REPLACEDNOTE') });
  });
  const { saved, all } = await keep(source, [0], (result) => new Map([[1, PDFPage.create(result)]]));
  expect(saved.getPageCount()).toBe(2);
  expect(saved.getPage(0).node.Annots()!.lookup(0, PDFDict).lookup(n('Dest'), PDFArray).get(0)).toBe(saved.getPage(1).ref);
  expect(has(all, 'KEPTPAGE')).toBe(true);
  for (const text of ['REPLACEDPAGE', 'REPLACEDNOTE']) expect(has(all, text)).toBe(false);
});

test('pages whose content cannot be read are named', async () => {
  const source = await make((doc) => {
    drawn(doc, '0 0 9 9 re f');
    // Packed in a way that only a reader of pictures would know.
    drawn(doc, '').node.set(n('Contents'), doc.context.register(doc.context.stream('0 0 9 9 re f', { Filter: 'JPXDecode' })));
  });
  expect((await keep(source, [0, 1])).unread).toEqual([1]);
});

test('content stored as differences from a guess is not taken for commands', async () => {
  const source = await make((doc) => {
    // In rows of four, each byte is stored as its distance from the one above it. pdf-lib unpacks the distances only.
    const content = Buffer.from('/Kept Do');
    const stored = deflateSync(Uint8Array.from([2, ...content.subarray(0, 4), 2, ...content.subarray(4).map((byte, at) => byte - content[at]!)]));
    const page = drawn(doc, '', doc.context.obj({ XObject: { Kept: drawing(doc, '% KEPTDRAWING') } }));
    page.node.set(n('Contents'), doc.context.register(doc.context.stream(stored, { Filter: 'FlateDecode', DecodeParms: { Predictor: 12, Columns: 4 } })));
  });
  const { all, unread } = await keep(source, [0]);
  expect(has(all, 'KEPTDRAWING')).toBe(true);
  expect(unread).toEqual([0]);
});

describe('a page that the file lists twice comes out as two pages', () => {
  /** The first and the last of three pages are the same one. */
  const twice = async (build: (doc: PDFDocument, page: PDFPage) => void) => {
    const { saved } = await keep(await make((doc) => {
      const page = drawn(doc, '/Logo Do', doc.context.obj({ XObject: { Logo: drawing(doc, '% LOGO') } }));
      doc.addPage();
      doc.catalog.insertLeafNode(page.ref, 2);
      build(doc, page);
    }), [0, 1, 2]);
    const [first, , last] = saved.getPages() as [PDFPage, PDFPage, PDFPage];
    expect(first.ref).not.toBe(last.ref);
    return { saved, first, last };
  };
  const annotationsOf = ({ node }: PDFPage) => (node.Annots()?.asArray() ?? []).map((ref) => [ref, node.context.lookup(ref, PDFDict)] as const);

  test('which share what is heavy, and links lead to the first one', async () => {
    const { first, last } = await twice((_, page) => annotate(page, { Subtype: 'Link', Dest: [page.ref, 'Fit'] }));
    const heavy = ({ node }: PDFPage) => [...(node.Contents() as PDFArray).asArray(), node.Resources()!.lookup(n('XObject'), PDFDict).get(n('Logo'))];
    for (const part of heavy(first)) expect(part).toBeInstanceOf(PDFRef);
    expect(heavy(first)).toEqual(heavy(last));
    for (const page of [first, last]) expect(annotationsOf(page).map(([, link]) => link.lookup(n('Dest'), PDFArray).get(0))).toEqual([first.ref]);
  });

  test('with their own notes: each of them, its window and the answers to it are on one page', async () => {
    const { first, last } = await twice(({ context }, page) => {
      const [note, popup, answer] = [context.nextRef(), context.nextRef(), context.nextRef()];
      const add = (ref: PDFRef, annotation: Parameters<PDFContext['stream']>[1]) => {
        context.assign(ref, context.obj({ Type: 'Annot', Rect: [0, 0, 9, 9], P: page.ref, ...annotation }));
        page.node.addAnnot(ref);
      };
      add(note, { Subtype: 'Text', Popup: popup });
      add(popup, { Subtype: 'Popup', Parent: note });
      add(answer, { Subtype: 'Text', IRT: note });
    });
    for (const page of [first, last]) {
      const [[note, noteDict], [popup, popupDict], [, answer]] = annotationsOf(page) as [[PDFRef, PDFDict], [PDFRef, PDFDict], [PDFRef, PDFDict]];
      expect([noteDict.get(n('Popup')), popupDict.get(n('Parent')), answer.get(n('IRT'))]).toEqual([popup, note, note]);
      for (const annotation of [noteDict, popupDict, answer]) expect(annotation.get(n('P'))).toBe(page.ref);
    }
    expect(annotationsOf(first)[0]![0]).not.toBe(annotationsOf(last)[0]![0]);
  });

  /** Makes a field and its only widget one object, as most programs write them. */
  function merge({ node }: PDFPage, { acroField, ref }: PDFField): void {
    const annotations = node.Annots()!;
    annotations.set(annotations.indexOf(acroField.Kids()!.get(0))!, ref);
    for (const [key, value] of acroField.getWidgets()[0]!.dict.entries()) if (key !== n('Parent')) acroField.dict.set(key, value);
    acroField.dict.delete(n('Kids'));
  }

  test('with one form: every field has a widget on each of them', async () => {
    const { saved, first, last } = await twice((doc, page) => {
      const field = doc.getForm().createTextField('person.name');
      field.setText('Maria');
      field.addToPage(page);
      merge(page, field);
      field.acroField.dict.set(n('AA'), doc.context.obj({ K: { S: 'JavaScript', JS: PDFString.of('') } }));
    });
    const [field, ...others] = saved.getForm().getFields() as [PDFField];
    expect(others).toEqual([]);
    expect([field.getName(), saved.getForm().getTextField('person.name').getText()]).toEqual(['person.name', 'Maria']);
    expect(field.acroField.Kids()!.asArray()).toEqual([first, last].flatMap((page) => annotationsOf(page).map(([widget]) => widget)));
    for (const page of [first, last]) {
      const [[, widget]] = annotationsOf(page) as [[PDFRef, PDFDict]];
      expect([widget.get(n('Parent')), widget.get(n('P'))]).toEqual([field.ref, page.ref]);
      // What belongs to the field is said once, in the field. What happens as someone types may be said by both.
      for (const key of ['T', 'V', 'FT', 'DA']) expect(widget.has(n(key))).toBe(false);
      for (const key of ['AP', 'AA']) expect(widget.has(n(key))).toBe(true);
    }
    expect(field.acroField.dict.has(n('AA'))).toBe(true);
  });

  test('with a field that is a widget of its own as well: it becomes one above all its widgets', async () => {
    const { saved, first, last } = await twice((doc, page) => {
      const field = doc.getForm().createTextField('name');
      field.addToPage(page);
      merge(page, field);
      // pdf-lib then makes the field the first of its own kids.
      field.addToPage(doc.getPage(1));
      expect(field.acroField.Kids()!.get(0)).toBe(field.ref);
    });
    const { acroField, ref } = saved.getForm().getTextField('name');
    const widgets = [first, saved.getPage(1), last].map((page) => annotationsOf(page)[0]!);
    expect(acroField.Kids()!.asArray()).toEqual(widgets.map(([widget]) => widget));
    for (const [, widget] of widgets) expect(widget.get(n('Parent'))).toBe(ref);
  });

  test('with a list of cities that gets no longer', async () => {
    const { saved } = await twice((doc, page) => {
      const list = doc.getForm().createDropdown('city');
      list.addOptions(['Sofia']);
      list.addToPage(page);
    });
    expect(saved.getForm().getDropdown('city').getOptions()).toEqual(['Sofia']);
  });

  test('with radio buttons that are on in both places together', async () => {
    const { saved } = await twice((doc, page) => {
      const group = doc.getForm().createRadioGroup('sex');
      for (const option of ['man', 'woman']) group.addOptionToPage(option, page);
      group.select('woman');
    });
    const group = saved.getForm().getRadioGroup('sex');
    expect(group.acroField.getWidgets().map((widget) => widget.getAppearanceState()!.decodeText())).toEqual(['Off', '1', 'Off', '1']);
    // A list says what each button stands for, by its place, and readers go by it to find the ones that belong together.
    expect(group.getOptions()).toEqual(['man', 'woman', 'man', 'woman']);
    expect(group.isMutuallyExclusive()).toBe(false);
  });
});

test('the duplicate of a page passes over what is no annotation, and a widget stays without the field that does not know it', async () => {
  const doc = await PDFDocument.create();
  const { context } = doc;
  const field = context.obj({ FT: 'Tx', T: PDFString.of('name'), Kids: [] });
  const strange = { Subtype: 'Widget', Parent: context.register(field) };
  const written = { Subtype: 'Widget', FT: 'Tx', T: PDFString.of('written out in the list') };
  const page = drawn(doc, '');
  page.node.set(n('Annots'), context.obj([null, 12, PDFRef.of(999), context.register(context.obj(strange)), written]));
  const copy = duplicate(page);
  const copies = copy.node.Annots()!.asArray().map((ref) => String(context.lookup(ref, PDFDict)));
  expect(copies).toEqual([strange, written].map((annotation) => String(context.obj({ ...annotation, P: copy.ref }))));
  expect(String(field.get(n('Kids')))).toBe('[ ]');
});

test.each<[string, (part: PDFRef, context: PDFContext) => PDFObject]>([
  ['one part', (part) => part],
  ['a list of parts', (part, context) => context.obj([part])],
  ['a list that is an object of its own', (part, context) => context.register(context.obj([part]))],
])('what is drawn on a page is not on its duplicate, and the other way round: the content is %s', async (_, contents) => {
  const doc = await PDFDocument.create();
  const page = drawn(doc, '0 0 9 9 re f', doc.context.obj({ Font: {}, ExtGState: {} }));
  page.node.set(n('Contents'), contents(page.node.get(n('Contents')) as PDFRef, doc.context));
  const copy = duplicate(page);
  const inside = ({ node }: PDFPage) => [node, node.Contents(), node.Resources()].map(String);
  for (const [one, other] of [[copy, page], [page, copy]] as const) {
    const before = inside(other);
    one.drawText('Here', { opacity: 0.5 });
    expect(inside(other)).toEqual(before);
  }
});
