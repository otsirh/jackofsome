import { PDFArray, PDFDict, PDFDocument, PDFName, type PDFObject } from '@cantoo/pdf-lib';
import { expect, test } from 'vitest';
import { jpeg } from '../../../packages/e2e/src/samples/pictures.ts';
import { rawPages, rawPdf } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { assemble, type Picture } from '../src/engine/assemble.ts';
import type { Page, Turn } from '../src/engine/pages.ts';

const n = PDFName.of;
const JPEG = jpeg('photo.jpg', 20, 10).bytes;
/** What everything in the sample leads to: a place on its second page. */
const PLACE = '[6 0 R /XYZ 120 500 2]';

/** The first page has a link, a link and a button that go by a name, and a button that does something else first. A bookmark leads to the same place. */
const guide = (rotate: number) => rawPdf('guide.pdf', {
  ...rawPages(['Contents', 'Care', 'Repair'], `/CropBox [20 30 420 730] /Rotate ${rotate}`),
  1: `<< /Type /Catalog /Pages 2 0 R /Dests << /care ${PLACE} /gone [8 0 R /Fit] >> /Outlines << /First << /Title (Care) /Dest ${PLACE} >> >> >>`,
  4: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 5 0 R /Annots [20 0 R 21 0 R 22 0 R 23 0 R 24 0 R 25 0 R] >>`,
  20: `<< /Type /Annot /Subtype /Link /Rect [0 0 9 9] /Dest ${PLACE} >>`,
  21: '<< /Type /Annot /Subtype /Link /Rect [0 0 9 9] /A << /S /GoTo /D (care) >> >>',
  22: '<< /Type /Annot /Subtype /Widget /FT /Btn /Ff 65536 /T (Care) /Rect [0 0 9 9] /A 30 0 R >>',
  23: '<< /Type /Annot /Subtype /Widget /FT /Btn /Ff 65536 /T (Print) /Rect [0 0 9 9] /AA << /U << /S /Named /N /Print /Next [30 0 R] >> >> >>',
  24: '<< /Type /Annot /Subtype /Link /Rect [0 0 9 9] /Dest /gone >>',
  25: '<< /Type /Annot /Subtype /Widget /FT /Btn /Ff 65536 /T (Repair) /Rect [0 0 9 9] /A << /S /GoTo /D (gone) >> >>',
  30: '<< /S /GoTo /D (care) >>',
}).bytes;

/** The places that the bookmark, the links and the buttons of a file lead to. */
async function placesIn(bytes: Uint8Array): Promise<string[]> {
  const doc = await PDFDocument.load(bytes);
  const at = (from: PDFObject | undefined, ...way: (string | number)[]): PDFObject | undefined =>
    way.reduce<PDFObject | undefined>((object, key) => (typeof key === 'number' ? (object as PDFArray).lookup(key) : (object as PDFDict | undefined)?.lookup(n(key))), from);
  const [first, second] = doc.getPages();
  const notes = at(first!.node, 'Annots');
  return [at(doc.catalog, 'Outlines', 'First', 'Dest'), at(notes, 0, 'Dest'), at(notes, 1, 'Dest'), at(notes, 2, 'A', 'D'), at(notes, 3, 'AA', 'U', 'Next', 0, 'D')]
    .map((place) => String(place).replace(String(second!.ref), 'the page'));
}

const keep = (file: Uint8Array, turn: Turn, pictures?: Map<string, Picture>) => assemble(
  new Map([['a', { kind: 'pdf', bytes: file, password: null }]]), ([[0, 0], [1, turn]] as const).map(([index, turn]): Page => ({ id: `a${index}`, source: 'a', index, turn })), undefined, pictures,
);

const ways = [0, 90, 180, 270].flatMap((rotate) => ([0, 90, 180, 270] as Turn[]).map((turn) => [rotate, turn] as const));
test.each(ways)('on a page that was turned by %i, and is turned by %i more, links and buttons lead to where a bookmark does', async (rotate, turn) => {
  const [bookmark, ...others] = await placesIn(await keep(guide(rotate), turn));
  expect(bookmark).toMatch(/^\[ the page \/XYZ \d+ \d+ 2 \]$/);
  expect(others).toEqual(others.map(() => bookmark));
});

test.each(ways)('and so they do if the page was turned by %i, is a picture now, and is turned by %i', async (rotate, turn) => {
  const [width, height] = rotate % 180 === 0 ? [400, 700] : [700, 400];
  const [bookmark, ...others] = await placesIn(await keep(guide(rotate), turn, new Map([['a1', { bytes: JPEG, width, height }]])));
  expect(bookmark).toMatch(/^\[ the page \/XYZ \d+ \d+ 2 \]$/);
  expect(others).toEqual(others.map(() => bookmark));
});

test('a link to a deleted page goes with it, and a button to one leads nowhere', async () => {
  const doc = await PDFDocument.load(await keep(guide(0), 0));
  const notes = doc.getPage(0).node.Annots()!;
  expect(notes.size()).toBe(5);
  expect(notes.lookup(4, PDFDict).lookup(n('A'), PDFDict).lookup(n('D'), PDFArray).get(0).toString()).toBe('null');
});
