import { ageBrowser, expect, grain, jpeg, pdf, readPdf, test } from '@jackofsome/e2e';

const scan = () => pdf('scan.pdf', [{
  text: 'Certificate',
  draw: async (page, { doc }) => page.drawImage(await doc.embedJpg(jpeg('scan.jpg', 800, 600, grain, { quality: 0.95 }).bytes), { x: 50, y: 100, width: 480, height: 360 }),
}]);

test('a heavy PDF gets under the limit in an old browser', async ({ page, site }) => {
  await ageBrowser(page);
  await site.open('/pdf-compress', { storage: { 'jackofsome:pdf-compress:form': '{"bytes":"200","unit":"kb"}' } });
  const original = await scan();
  expect(original.bytes.length).toBeGreaterThan(1_000_000);
  await site.drop(original);

  const saved = await site.download(page.getByRole('button', { name: 'Download' }));
  expect(saved.bytes.length).toBeLessThanOrEqual(200_000);
  expect((await readPdf(saved)).pages.map(({ text }) => text)).toEqual(['Certificate']);
});
