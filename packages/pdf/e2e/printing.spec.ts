import { expect, pdf, readPdf, test } from '@jackofsome/e2e';

const INSTEAD = 'To print, download the PDF and print that file.';
const contract = await pdf('contract.pdf', ['Rent: 500', 'Deposit: 500', 'Signatures']);

/** What is on the screen of these tools is not the document: it is as fine as the screen, and pages far away are not drawn. */
test('who prints a tool that changes a PDF is told to print the PDF instead', async ({ page, site, browserName }) => {
  for (const tool of ['pdf-sign', 'pdf-redact', 'pdf-pages']) {
    await site.open(`/${tool}`);
    await site.drop(contract);
    await expect(page.getByRole('button', { name: /^Download/ }), tool).toBeVisible();
    await expect(page.getByText(INSTEAD), tool).toBeHidden();
    if (browserName === 'chromium') {
      const { pages } = await readPdf(await site.print());
      expect(pages.map(({ text }) => text.replaceAll(/\s+/g, ' ').trim()), tool).toEqual([INSTEAD]);
    }
    await site.onPaper('A4', async () => {
      await expect(page.locator('body'), tool).toHaveText(INSTEAD, { useInnerText: true });
      await expect(page.locator('canvas, img, svg').filter({ visible: true }), tool).toHaveCount(0);
    });
  }
});
