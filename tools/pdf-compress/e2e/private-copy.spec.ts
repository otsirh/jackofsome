import { expect, rawPages, rawPdf, readPdf, stream, test } from '@jackofsome/e2e';

/** What Illustrator hangs on a page: its whole drawing once more, packed so that it gets no smaller. */
const own = Uint8Array.from({ length: 60_000 }, (_, at) => Math.imul((at + 1) * (at + 7), 0x9e3779b1) >>> 24);
const poster = rawPdf('poster.pdf', {
  ...rawPages([''], '/PieceInfo << /Illustrator << /Private << /AIPrivateData1 6 0 R >> >> >>'),
  5: stream(`BT /F1 20 Tf 60 742 Td (Summer fair) Tj ET${' '.repeat(20_000)}`),
  6: stream(Buffer.concat([Buffer.from('%AI24_ZStandard_Data'), own])),
});

test('what a drawing program keeps for itself is left out only if the limit asks for it, and the page says so', async ({ page, site, looks }) => {
  await site.open('/pdf-compress', { storage: { 'jackofsome:pdf-compress:form': '{"bytes":"65","unit":"kb"}' } });
  await site.drop(poster);
  const said = page.getByText('The program that made this file keeps its own copy in it, for editing. The new file leaves that copy out.');
  const nothingLost = page.getByText('Nothing was lost: the file was only packed more tightly.');
  await expect(nothingLost).toBeVisible();
  await expect(said).toBeHidden();
  expect(await site.download(page.getByRole('button', { name: 'Download' }))).toHold('%AI24_ZStandard_Data');

  await page.getByRole('textbox', { name: 'File up to' }).fill('10');
  await expect(said).toBeVisible();
  await expect(nothingLost).toBeHidden();
  const saved = await site.download(page.getByRole('button', { name: 'Download' }));
  expect(saved.bytes.length).toBeLessThanOrEqual(10_000);
  expect(saved).not.toHold('%AI24_ZStandard_Data');
  expect((await readPdf(saved)).pages.map(({ text }) => text)).toEqual(['Summer fair']);
  expect(await looks.pdf(saved)).toLookLike(await looks.pdf(poster), { within: 0 });
});
