// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import '../../../packages/pdf/test/ownWorker.ts';
import { changedPages } from '@jackofsome/pdf/changed';
import { expect, test, vi } from 'vitest';
import { rawPages, rawPdf, stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { grain, jpeg } from '../../../packages/e2e/src/samples/pictures.ts';
import { loadOriginal, redact } from '../src/engine/redact.ts';
import { openPdf } from '../src/open.ts';

vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });

/** The smallest valid JPEG header is enough: only its size is read here. A real picture is drawn in the browser. */
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 10, 0, 20, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0, 0xff, 0xd9]);

type Objects = ReturnType<typeof rawPages>;
/** What lies on the first page and on the second one, by the numbers of the objects, and more of what the whole file says. */
const noted = (first: number[], second: number[], more: string, objects: Objects): Objects => {
  const pages = rawPages(['First', 'Second']);
  const [one, two] = [first, second].map((notes, index) => String(pages[4 + index * 2]).replace('/Contents', `/Annots [${notes.map((note) => `${note} 0 R`).join(' ')}] /Contents`));
  return { ...pages, 1: `<< /Type /Catalog /Pages 2 0 R ${more} >>`, 4: one!, 6: two!, ...objects };
};
const form = (...fields: number[]) => `/AcroForm << /DR << /Font << /Helv 30 0 R >> >> /Fields [${fields.map((field) => `${field} 0 R`).join(' ')}] >>`;
const widget = (says: string) => `<< /Type /Annot /Subtype /Widget /F 4 ${says} >>`;
const look = (color: string) => stream(`${color} rg 0 0 100 20 re f`, '/Type /XObject /Subtype /Form /BBox [0 0 100 20]');
const HELVETICA = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
/** Two fields with a signature between them, which is this far from the left. In the new file it is a stamp. */
const signed = (left: number) => noted([], [20, 21, 22], form(20, 21, 22), {
  20: widget('/FT /Tx /T (one) /V (One) /Rect [60 500 160 520] /AP << /N 25 0 R >>'), 25: look('1 0 0'),
  21: widget(`/FT /Sig /T (signature) /V 23 0 R /Rect [${left} 510 ${left + 100} 530] /AP << /N 26 0 R >>`), 26: look('0 1 0'),
  22: widget('/FT /Tx /T (two) /V (Two) /Rect [60 400 160 420] /AP << /N 27 0 R >>'), 27: look('0 0 1'),
  23: '<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached /ByteRange [0 1 2 3] /Contents <00> >>', 30: HELVETICA,
});

/** The first page is made a picture, and the second one is taken over. Whether that is found to be another one. */
async function isChanged(objects: Objects): Promise<boolean> {
  const { bytes } = rawPdf('contract.pdf', objects);
  const opened = await openPdf(new File([new Uint8Array(bytes)], 'contract.pdf', { type: 'application/pdf' }));
  opened.close();
  const { width, height } = opened.pages[0]!;
  const original = await loadOriginal({ ...opened, pages: opened.refs });
  const made = await redact(original, new Map([[0, { width, height, parts: [{ x: 0, y: 0, width, height, bytes: JPEG }] }]]));
  const changed = await changedPages(opened, made, [1]);
  return changed.length > 0;
}

test.each<[string, Objects]>([
  ['a signature becomes a stamp, and is drawn before all the fields', signed(300)],
  // Its value is said once for all of them, and the button that it names is gone.
  ['the button that is chosen, of a group that it has a button of, was on a page that became a picture', noted([21], [22], form(20), {
    20: '<< /FT /Btn /Ff 49152 /T (group) /V /One /Kids [21 0 R 22 0 R] >>', 25: look('1 0 0'), 26: look('0 1 0'),
    21: widget('/Parent 20 0 R /AS /One /Rect [60 500 80 520] /AP << /N << /One 25 0 R /Off 26 0 R >> >>'),
    22: widget('/Parent 20 0 R /AS /Off /Rect [60 500 80 520] /AP << /N << /Two 25 0 R /Off 26 0 R >> >>'),
  })],
  ['a field on it has a value and no look', noted([20], [21], form(20, 21), {
    20: widget('/FT /Tx /T (one) /V (One) /DA (/Helv 12 Tf 0 g) /Rect [60 500 160 520]'), 21: widget('/FT /Tx /T (two) /V (Two) /DA (/Helv 12 Tf 0 g) /Rect [60 500 160 520]'), 30: HELVETICA,
  })],
  ['a link on it leads to the page that became a picture', noted([], [20], '', { 20: '<< /Type /Annot /Subtype /Link /Rect [60 500 160 520] /Dest [4 0 R /Fit] >>' })],
  ['a photo on it has the notes of the camera in it, and they are left out', {
    ...rawPages(['First', 'Second']), 3: '<< /Font << /F1 30 0 R >> /XObject << /Photo 31 0 R >> >>', 7: stream('300 0 0 200 60 400 cm /Photo Do'), 30: HELVETICA,
    31: stream(jpeg('photo.jpg', 160, 120, grain, { camera: 'Camera' }).bytes, '/Type /XObject /Subtype /Image /Width 160 /Height 120 /BitsPerComponent 8 /ColorSpace /DeviceRGB /Filter /DCTDecode'),
  }],
])('a page is not taken for another one if %s', async (_, objects) => {
  expect(await isChanged(objects)).toBe(false);
});

test('a page is taken for another one if a signature lay over a field, and now lies under it', async () => {
  expect(await isChanged(signed(100))).toBe(true);
});
