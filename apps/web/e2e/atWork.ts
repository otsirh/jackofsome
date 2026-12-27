import { expect, grain, jpeg, pdf, png, rawPages, rawPdf, stream, type Page, type ShareSheet, type Site } from '@jackofsome/e2e';

const photo = png('photo.png', 600, 400, '#ffffff');
export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

/** The tools in which something stays at the top of the page, each with as much in it as there can be. */
export const AT_WORK: Record<string, (page: Page, site: Site) => Promise<void>> = {
  async annotate(page, site) {
    await site.drop(photo);
    await button(page, 'Box').click();
    await site.drag(page.locator('canvas'), [50, 50], [300, 200], 600);
  },
  async json(page) {
    await page.getByRole('textbox').fill('{"a name": 1}');
    await button(page, 'a name: 1').click();
  },
  async 'pdf-compress'(page, site) {
    // Each with something in it that nothing on its page needs.
    await site.drop(['contract.pdf', 'annex.pdf'].map((name) => rawPdf(name, { ...rawPages(['One']), 6: stream('Old '.repeat(5000)) })));
    await page.getByRole('textbox', { name: 'File up to' }).fill('10 kB');
    await expect(button(page, 'Download all')).toBeEnabled();
  },
  async 'pdf-pages'(page, site) {
    await site.drop(await pdf('contract.pdf', ['One', 'Two', 'Three']));
    await page.getByRole('button', { name: 'Page 2. ' }).click();
    await expect(button(page, 'Keep only selected')).toBeVisible();
  },
  async 'pdf-redact'(page, site) {
    await site.drop(await pdf('contract.pdf', ['One', 'Two']));
    await button(page, 'Box').click();
    await expect(button(page, 'Undo')).toBeEnabled();
  },
  async 'pdf-sign'(page, site) {
    await site.drop(await pdf('form.pdf', [{
      draw: (sheet, { doc }) => doc.getForm().createTextField('name').addToPage(sheet, { x: 60, y: 700, width: 200, height: 24 }),
    }]));
    await expect(button(page, 'Change signature')).toBeVisible();
  },
  async resize(page, site) {
    await site.drop([jpeg('garden.jpg', 800, 600, grain), photo]);
    await expect(button(page, 'Download all')).toBeEnabled();
  },
};
/** The same with less in it: with a single file, or with nothing selected, there are other buttons and other words on them. */
export const WITH_LESS: Record<string, (page: Page) => Promise<void>> = {
  'pdf-compress': (page) => page.getByRole('button', { name: 'Remove: ' }).last().click(),
  'pdf-pages': (page) => button(page, 'Clear selection').click(),
  resize: (page) => page.getByRole('button', { name: 'Remove: ' }).last().click(),
};
const signature = `data:image/png;base64,${Buffer.from(png('signature.png', 300, 100, '#1c3296').bytes).toString('base64')}`;
export const storage = { 'jackofsome:pdf-sign:signature': JSON.stringify({ src: signature }) };

/** The button of each tool for what `AT_WORK` has made there, and the name of that file. */
export const FILES: Record<string, [button: string, file: string]> = {
  annotate: ['Download', 'photo-marked.png'],
  json: ['Download', 'data.json'],
  'pdf-compress': ['Download all', 'documents.zip'],
  'pdf-pages': ['Download PDF', 'contract-pages.pdf'],
  'pdf-redact': ['Download PDF', 'contract-redacted.pdf'],
  'pdf-sign': ['Download PDF', 'form-filled.pdf'],
  resize: ['Download all', 'images.zip'],
};

/** Whether somebody who closes the tab now is asked first, because of work that is in no file. */
export const isAsked = (page: Page) => page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));

/** The files in the share sheet, as soon as there are so many. */
export async function shared(sheet: ShareSheet, count: number) {
  await expect.poll(async () => (await sheet.files()).length).toBe(count);
  return sheet.files();
}

/** The height of what stays at the top of the window, however far the page is scrolled. */
export const staying = (page: Page) => page.evaluate(() =>
  [...document.querySelectorAll<HTMLElement>('main *')].filter((element) => element.offsetHeight > 0 && getComputedStyle(element).position === 'sticky')
    .reduce((sum, element) => sum + element.offsetHeight, 0));
