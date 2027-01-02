// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import '../../../packages/pdf/test/ownWorker.ts';
import { expect, test, vi } from 'vitest';
import { rawPages, rawPdf, stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { listedIn } from '../../../packages/pdf/test/attached.ts';
import { exportPdf } from '../src/engine/export.ts';
import { openPdf } from '../src/engine/open.ts';
import { fontBytes } from './font-files.ts';

vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });

/** One of two buttons that stand for the same, so that only their drawings tell which one is on. */
const button = (left: number) => `<< /Type /Annot /Subtype /Widget /Parent 8 0 R /P 4 0 R /F 4 /AS /Off /AP << /N << /Yes 11 0 R /Off 11 0 R >> >> /Rect [${left} 600 ${left + 12} 612] >>`;
/** A form with a plan attached to it, and only the plan is locked. */
const form = rawPdf('form.pdf', {
  ...rawPages(['Application'], '/Annots [9 0 R 10 0 R]'),
  1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [8 0 R] >> /Names << /EmbeddedFiles << /Names [(1) << /F (plan.txt) /EF << /F 12 0 R >> >>] >> >> >>',
  8: '<< /FT /Btn /Ff 49152 /T (choice) /V /Off /Kids [9 0 R 10 0 R] >>',
  9: button(60),
  10: button(90),
  11: stream('0 0 9 9 re f', '/Type /XObject /Subtype /Form /BBox [0 0 12 12]'),
  12: stream('The plan', '/Type /EmbeddedFile'),
}, { lock: { revision: 4, user: 'secret', onlyFiles: true } });

test('a form is filled in as any other if only the files that are attached to it are locked, and they stay so', async () => {
  const open = (bytes: Uint8Array) => openPdf(new File([bytes as Uint8Array<ArrayBuffer>], form.name));
  const { close, ...opened } = await open(form.bytes);
  close();
  const [, second] = opened.widgets;
  const saved = await exportPdf({ ...opened, changes: { choice: second!.id }, items: [], loadFont: async (id) => fontBytes(id), lang: 'en' });
  const again = await open(saved);
  again.close();
  expect(again.values).toEqual({ choice: second!.id });
  expect(await listedIn(saved, 'secret')).toEqual({ 'plan.txt': 'The plan' });
});
