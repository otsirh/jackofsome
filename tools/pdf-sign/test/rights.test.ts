import { PDFDict, PDFName } from '@cantoo/pdf-lib';
import { load } from '@jackofsome/pdf/write';
// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import '../../../packages/pdf/test/ownWorker.ts';
import { expect, test, vi } from 'vitest';
import { rawPages, rawPdf, stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { exportPdf } from '../src/engine/export.ts';
import { openPdf } from '../src/engine/open.ts';
import type { FieldValues, Item } from '../src/engine/types.ts';
import { fontBytes } from './font-files.ts';

vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });

/** A form as many authorities hand it out: Adobe Reader is allowed to save it, and all of the form is written down a second time, as XFA. */
const form = rawPdf('form.pdf', {
  ...rawPages(['Application'], '/Annots [8 0 R]'),
  1: '<< /Type /Catalog /Pages 2 0 R /Perms << /UR3 9 0 R >> /AcroForm << /Fields [8 0 R] /DA (/Helv 0 Tf 0 g) /XFA 10 0 R >> >>',
  8: '<< /Type /Annot /Subtype /Widget /P 4 0 R /F 4 /FT /Tx /T (name) /V (Nobody) /Rect [60 600 260 620] /DA (/Helv 12 Tf 0 g) >>',
  9: '<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached /ByteRange [0 100 200 300] /Contents <00> /Reference [<< /Type /SigRef /TransformMethod /UR3 >>] >>',
  10: stream('<xdp:xdp xmlns:xdp="http://ns.adobe.com/xdp/"><name>Nobody</name></xdp:xdp>'),
});

/** What the catalog and the form in it hold after these changes. */
async function kept(changes: FieldValues, items: Item[]): Promise<string[]> {
  const { close, ...opened } = await openPdf(new File([form.bytes as Uint8Array<ArrayBuffer>], form.name));
  close();
  const { catalog } = await load(await exportPdf({ ...opened, changes, items, loadFont: async (id) => fontBytes(id), lang: 'en' }), null);
  return [catalog, catalog.lookup(PDFName.of('AcroForm'), PDFDict)].flatMap((dict) => dict.keys().map(String));
}

test('a form that was signed here has no more rights in Adobe Reader that hold only for the file as it came', async () => {
  const text: Item = { id: '1', page: 0, kind: 'text', x: 60, y: 60, size: 12, text: 'Maria' };
  expect(await kept({}, [text])).not.toContain('/Perms');
});

test('a form that was filled in does not say something else in its second version, which Adobe Reader goes by', async () => {
  // pdf-lib leaves it out by itself, and has a setting not to.
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  expect(await kept({ name: 'Maria' }, [])).not.toContain('/XFA');
});
