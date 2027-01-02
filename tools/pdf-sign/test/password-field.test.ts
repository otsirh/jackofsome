import { PDFDict, PDFDocument, PDFName, PDFRef } from '@cantoo/pdf-lib';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import '../../../packages/pdf/test/ownWorker.ts';
import { describe, expect, test, vi } from 'vitest';
import { rawPdf, stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { exportPdf } from '../src/engine/export.ts';
import { openPdf, type OpenedPdf } from '../src/engine/open.ts';
import type { FontId } from '../src/engine/scripts.ts';
import { MASK } from '../src/engine/text.ts';

vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });
const font = new Uint8Array(readFileSync(createRequire(import.meta.url).resolve('@expo-google-fonts/arimo/400Regular/Arimo_400Regular.ttf')));

const [ONLY_TO_READ, PASSWORD] = [1, 1 << 13];
const SECRET = 'hunter2';
/** A value that is drawn in letters, for all to see. */
const SHOWN = `/V (${SECRET}) /AP << /N 5 0 R >>`;

const field = (name: string, flags = 0, more = '') => `/FT /Tx /T (${name}) /Ff ${flags} ${more}`;
const place = (bottom: number, says: string) => `<< /Type /Annot /Subtype /Widget /F 4 /Rect [100 ${bottom} 300 ${bottom + 20}] ${says} >>`;

/** A form of two pages, with these objects of its fields on them. */
function form(first: Record<number, string>, second: Record<number, string> = {}, more = ''): File {
  const all = { ...first, ...second };
  const list = (objects: Record<number, string>, having: RegExp) => Object.keys(objects).filter((id) => having.test(objects[Number(id)]!)).map((id) => `${id} 0 R`).join(' ');
  const { name, bytes } = rawPdf('form.pdf', {
    1: `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [${list(all, /\/T /)}] /DA (/Helv 12 Tf 0 g) ${more} >> >>`,
    2: '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 /MediaBox [0 0 400 400] >>',
    3: `<< /Type /Page /Parent 2 0 R /Annots [${list(first, /\/Rect/)}] >>`,
    4: `<< /Type /Page /Parent 2 0 R /Annots [${list(second, /\/Rect/)}] >>`,
    5: stream(`/Tx BMC BT /Helv 12 Tf 4 6 Td (${SECRET}) Tj ET EMC`, '/Type /XObject /Subtype /Form /BBox [0 0 200 20] /Resources << /Font << /Helv 6 0 R >> >>'),
    6: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...all,
  });
  return new File([new Uint8Array(bytes)], name);
}
const DRAWN_ANEW = '/NeedAppearances true';

/** Fills in the other field, and also tells which fonts that has taken. */
async function fill(opened: OpenedPdf): Promise<{ bytes: Uint8Array; fonts: FontId[] }> {
  const fonts: FontId[] = [];
  const loadFont = async (id: FontId) => {
    fonts.push(id);
    return font;
  };
  return { bytes: await exportPdf({ ...opened, changes: { name: 'Мария' }, items: [], loadFont, lang: 'en' }), fonts };
}

/** What each field holds, and the letters that are drawn in it. */
async function fieldsIn(bytes: Uint8Array): Promise<[name: string, value: string, drawn: string | undefined][]> {
  const { doc } = await openPdf(new File([new Uint8Array(bytes)], 'filled.pdf'));
  const pages = await Promise.all([1, 2].map(async (number) => (await doc.getPage(number)).getAnnotations()));
  return pages.flat().map(({ fieldName, fieldValue, textContent }) => [fieldName, fieldValue, (textContent as string[] | undefined)?.join('')]);
}

/** What `openPdf` hands on about the form. The file itself is not in it. */
const toldOf = ({ widgets, values, redrawn }: OpenedPdf) => JSON.stringify({ widgets, values, redrawn });

describe('a field for a password', () => {
  test('is none to write in, and what is in it is not handed on', async () => {
    const opened = await openPdf(form({
      10: place(300, field('name')), 11: place(200, field('new', PASSWORD)), 12: place(100, field('old', PASSWORD, SHOWN)),
    }));
    expect(opened.widgets.map((widget) => [widget.field, widget.kind, widget.kind === 'password' && widget.isFilled])).toEqual([
      ['name', 'text', false], ['new', 'password', false], ['old', 'password', true],
    ]);
    expect(toldOf(opened)).not.toContain(SECRET);
  });

  test('keeps in the file what it has there', async () => {
    const source = form({ 10: place(300, field('name')), 11: place(200, field('new', PASSWORD)), 12: place(100, field('old', PASSWORD, SHOWN)) });
    const { bytes } = await fill(await openPdf(source));
    expect(await fieldsIn(bytes)).toEqual([['name', 'Мария', 'Мария'], ['new', '', undefined], ['old', SECRET, SECRET]]);
    const [before, after] = await Promise.all([await source.arrayBuffer(), bytes].map(async (file) => (await PDFDocument.load(file)).context));
    for (const id of [5, 11, 12]) expect(String(after!.lookup(PDFRef.of(id)))).toBe(String(before!.lookup(PDFRef.of(id))));
  });

  test('is drawn without its letters where the file asks for every field to be drawn, and no font is fetched for them', async () => {
    const opened = await openPdf(form({ 10: place(300, field('name')), 11: place(200, field('old', PASSWORD, '/V <FEFF5BC67801>')) }, {}, DRAWN_ANEW));
    const { bytes, fonts } = await fill(opened);
    expect(await fieldsIn(bytes)).toEqual([['name', 'Мария', 'Мария'], ['old', '密码', MASK]]);
    expect(fonts).toEqual(['base']);
    // Every field has its drawing now, so readers need not make any.
    expect((await PDFDocument.load(bytes)).catalog.lookup(PDFName.of('AcroForm'), PDFDict).has(PDFName.of('NeedAppearances'))).toBe(false);
  });

  const kids = { 10: `<< ${field('code', 0, `/V (${SECRET})`)} /Kids [11 0 R 12 0 R] >>`, 11: place(200, '/Parent 10 0 R /AP << /N 5 0 R >>') };
  test.each<[string, ...Record<number, string>[]]>([
    ['the other place of the same field', { ...kids, 12: place(100, `/Parent 10 0 R /Ff ${PASSWORD}`) }],
    ['a place that nobody can see', { ...kids, 12: place(100, `/Parent 10 0 R /Ff ${PASSWORD}`).replace('/F 4', '/F 2') }],
    ['another field of the same name, on the next page', { 11: place(200, field('code', 0, SHOWN)) }, { 12: place(100, field('code', PASSWORD, SHOWN)) }],
    ['the one that can be filled in', { 11: place(200, field('code', ONLY_TO_READ, SHOWN)) }, { 12: place(100, field('code', PASSWORD, SHOWN)) }],
  ])('is one in all its places if only one is marked: %s', async (_, first, second) => {
    const opened = await openPdf(form({ 9: place(300, field('name')), ...first }, second, DRAWN_ANEW));
    const [name, ...others] = opened.widgets;
    expect(name).toMatchObject({ field: 'name', kind: 'text' });
    expect(others[0]).toMatchObject({ id: '11R', kind: 'password' });
    expect(others.every(({ kind }) => kind === 'password')).toBe(true);
    expect(toldOf(opened)).not.toContain(SECRET);
    const [, ...saved] = await fieldsIn((await fill(opened)).bytes);
    expect(saved).toEqual(Array(2).fill(['code', SECRET, MASK]));
  });
});
