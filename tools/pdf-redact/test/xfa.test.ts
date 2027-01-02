import { PDFDocument, PDFHexString, PDFString } from '@cantoo/pdf-lib';
import { describe, expect, test } from 'vitest';
import { stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { xfaForm } from '../../../packages/e2e/src/samples/xfaForm.ts';
import { shownIn } from '../../../packages/pdf/test/shownIn.ts';
import { download } from './download.ts';

/** Every text that a file keeps, wherever it is. */
async function textsIn(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const spelled = (object: unknown) => String(object).replace(/<([\dA-F]+)>|\(([^)]*)\)/gi, (_, hex?: string, plain?: string) => (hex ? PDFHexString.of(hex) : PDFString.of(plain!)).decodeText());
  return doc.context.enumerateIndirectObjects().map(([, object]) => spelled(object)).join('\n');
}

describe('a form that an office filled in, and only as XFA', () => {
  // The name is written once more on the second page, and in a field that nobody sees.
  const form = xfaForm([['form[0].Name[0]'], ['form[0].Town[0]'], ['form[0].Index[0]', '/F 2']], '<form><Name>Maria Ivanova</Name><Town>Shumen</Town><Index>Ivanova, Maria</Index></form>', {
    objects: { 7: stream('BT /F1 20 Tf 40 760 Td (Maria Ivanova) Tj 0 -40 Td (Second page) Tj ET') },
  });

  test('keeps it on a page without a box', async () => {
    const { saved } = await download(form, [{ page: 1, x: 30, y: 105, width: 300, height: 30 }]);
    expect(await shownIn(saved.bytes)).toEqual([['Maria Ivanova', 'Maria Ivanova'], ['Shumen', 'Shumen'], ['', 'Ivanova, Maria']]);
    expect(saved).toMatchObject({ pictures: 1, alsoPictures: 0, changed: 0 });
  });

  test('is searched for what was filled in, and it is nowhere in the file under a box', async () => {
    const { saved, again } = await download(form, [{ page: 0, x: 195, y: 77, width: 240, height: 30 }]);
    expect(saved.searched).toEqual(['Maria Ivanova']);
    expect(saved.leftovers).toEqual([{ text: 'Maria Ivanova', pages: [1] }]);
    const { bytes, leftovers } = await again();
    expect(leftovers).toEqual([]);
    expect(await textsIn(bytes)).not.toContain('Ivanova');
  });
});
