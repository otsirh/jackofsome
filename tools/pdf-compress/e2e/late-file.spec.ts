import { expect, rawPages, rawPdf, readZip, stream, test, type Page } from '@jackofsome/e2e';

const LATE = 'The file has not arrived yet. It may still be on its way from the cloud or from another computer. We will go on with it as soon as it is here.';
const SMALLER = 'Nothing was lost: the file was only packed more tightly.';
/** One page with this text, and 20 kB of an older one that was left in the file. */
const loose = (name: string) => rawPdf(name, { ...rawPages(['Contract']), 6: stream('Old '.repeat(5000)) });
/** What was typed as the limit the last time, in thousands of bytes. */
const upTo = (kb: number) => ({ storage: { 'jackofsome:pdf-compress:form': JSON.stringify({ bytes: String(kb), unit: 'kb' }) } });

const row = (page: Page, name: string) => page.getByRole('listitem').filter({ hasText: name });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test('a PDF that does not arrive lets the others go first after ten seconds, and has its turn once it is here', async ({ page, site }) => {
  await page.clock.install();
  await site.open('/pdf-compress', upTo(10));
  const letCome = await site.holdFile('far.pdf');
  await site.drop([loose('far.pdf'), loose('here.pdf')]);
  await expect(row(page, 'far.pdf')).toContainText('Opening…');
  await expect(row(page, 'here.pdf')).toContainText('Waiting…');
  await page.clock.runFor(10_000);
  await expect(row(page, 'far.pdf')).toContainText(LATE);
  await expect(row(page, 'here.pdf')).toContainText(SMALLER);
  // Nobody has to wait for it to have the others.
  expect((await site.download(button(page, 'Download all'))).name).toBe('here-small.pdf');

  await letCome();
  await expect(row(page, 'far.pdf')).toContainText(SMALLER);
  await expect(page.getByText(LATE)).toHaveCount(0);
  const files = readZip(await site.download(button(page, 'Download all')));
  expect(files.map(({ name }) => name)).toEqual(['far-small.pdf', 'here-small.pdf']);
});

test('one that is open, and then does not arrive when it is to be made smaller, holds up nobody either', async ({ page, site }) => {
  await page.clock.install();
  await site.open('/pdf-compress', upTo(10));
  await site.drop([loose('far.pdf'), loose('here.pdf')]);
  await expect(page.getByText(SMALLER)).toHaveCount(2);
  // The network drive that it is on has gone silent in the meantime.
  const letCome = await site.holdFile('far.pdf');
  const limitTo = async (kb: string) => {
    await page.getByRole('textbox', { name: 'File up to' }).fill(kb);
    await page.clock.runFor(500);
  };
  await limitTo('9');
  await expect(row(page, 'here.pdf')).toContainText('Waiting…');
  await page.clock.runFor(10_000);
  await expect(row(page, 'far.pdf')).toContainText(LATE);
  await expect(row(page, 'here.pdf')).toContainText(SMALLER);
  expect((await site.download(button(page, 'Download all'))).name).toBe('here-small.pdf');

  // What was made of it for the limit before is here, and nobody has to wait for the file to have that.
  await limitTo('10');
  await expect(page.getByText(SMALLER)).toHaveCount(2);
  await expect(page.getByText(LATE)).toHaveCount(0);
  expect(readZip(await site.download(button(page, 'Download all'))).map(({ name }) => name)).toEqual(['far-small.pdf', 'here-small.pdf']);

  await limitTo('9');
  await expect(row(page, 'far.pdf')).toContainText(LATE);
  await letCome();
  await expect(row(page, 'far.pdf')).toContainText(SMALLER);
});

test('a single PDF that does not arrive says so where it is waited for', async ({ page, site }) => {
  await page.clock.install();
  await site.open('/pdf-compress', upTo(10));
  const letCome = await site.holdFile('far.pdf');
  await site.drop(loose('far.pdf'));
  await expect(page.getByText('Opening…')).toBeVisible();
  await page.clock.runFor(10_000);
  await expect(page.locator('.dropzone').getByRole('alert')).toHaveText(LATE);

  await letCome();
  await expect(page.getByText(SMALLER)).toBeVisible();
  await expect(page.getByText(LATE)).toHaveCount(0);
});
