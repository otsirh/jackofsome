import { expect, pdf, test, textFile } from '@jackofsome/e2e';

const contract = { ...(await pdf('contract.pdf', ['Rent: 500'])), name: 'contract.docx' };
/** The start of a ZIP file with the folder in it that Word makes. */
const letter = textFile('letter.pdf', `PK\x03\x04${'\0'.repeat(22)}\x11\0\0\0word/document.xml`);

test('the tools for one PDF go by what is in a file, and not by what it is called', async ({ page, site }) => {
  site.expectError(/word/);
  for (const tool of ['pdf-compress', 'pdf-redact', 'pdf-sign']) {
    await site.open(`/${tool}`);
    await site.drop(letter);
    await expect(page.getByRole('alert'), tool).toContainText('This is a Word file.');
    await site.drop(contract);
    await expect(page.getByRole('button', { name: /^Download/ }), tool).toBeVisible();
  }
});
