import { deflateSync } from 'node:zlib';
import { expect, rawPages, rawPdf, stream, test } from '@jackofsome/e2e';

const NAME = 'Maria Petrova';

/** Both pages have the mark of an attached spreadsheet, the kind of file that is packed by itself. The name on the second page is in it too. */
const contract = rawPdf('contract.pdf', {
  ...rawPages(['Cover', NAME], '/Annots [<< /Type /Annot /Subtype /FileAttachment /Rect [300 700 320 720] /FS << /Type /Filespec /UF (budget.xlsx) /EF << /F 8 0 R >> >> >>]'),
  8: stream(Buffer.concat([Buffer.from('PK\x03\x04'), deflateSync(`Paid to: ${NAME}`)]), '/Type /EmbeddedFile'),
});

test('nobody says that a name is not in an attached file that cannot be searched, and a box on its page leaves the file out', async ({ page, site }) => {
  await site.open('/pdf-redact');
  await site.drop(contract);
  const outcome = page.getByRole('status');
  const pageAt = (number: number) => page.getByRole('region', { name: `Page ${number}`, exact: true });
  const save = () => site.download(page.getByRole('button', { name: 'Download PDF' }));

  // The name stands on a line 100 points from the top.
  await site.drag(pageAt(2), [50, 70], [250, 115], 595);
  expect(await save()).toHold(`Paid to: ${NAME}`);
  await expect(outcome).toContainText('attached files or other data that cannot be searched');
  await expect(outcome.getByRole('listitem').filter({ hasText: 'budget.xlsx' }).getByRole('button')).toHaveText(['Page 1']);
  await expect(outcome).toContainText(/The rest of the new file was searched .* It is not there:/);

  // The way out that the panel names: a small box in an empty spot.
  await site.drag(pageAt(1), [400, 500], [430, 520], 595);
  const saved = await save();
  await expect(outcome).toContainText(/The new file was searched .* It is not there:/);
  await expect(outcome).not.toContainText('budget.xlsx');
  expect(saved).not.toHold(NAME);
  expect(saved).not.toHold('budget.xlsx');
});
