import { expect, jpeg, pdf, test, textFile, type Page, type Site, type TestFile } from '@jackofsome/e2e';

const contract = await pdf('contract.pdf', ['Contract']);
const photo = jpeg('photo.jpg', 40, 30);

const answer = (page: Page) => page.getByRole('main').getByRole('alert');

/**
 * Does as the system when somebody has installed the site and chooses it under "Open with" for these files. The browsers of
 * the tests install nothing, so this stands in for one that does: it keeps the files until the page asks for them, and gives
 * them once. Of a file that is only a name here nothing else is left: it was moved away in the meantime.
 */
function launchWith(page: Page, ...files: (TestFile | string)[]) {
  return page.addInitScript((given) => {
    const files = given.map(({ name, bytes }) => ({
      name,
      getFile: async () => {
        if (!bytes) throw new DOMException('', 'NotFoundError');
        return new File([Uint8Array.from(bytes)], name);
      },
    }));
    const launches = [{ files }];
    const setConsumer = (take: (launch: { files: object[] }) => void) => launches.splice(0).forEach(take);
    Object.defineProperty(window, 'launchQueue', { value: { setConsumer }, configurable: true });
  }, files.map((file) => (typeof file === 'string' ? { name: file } : { name: file.name, bytes: [...file.bytes] })));
}

async function openWith(page: Page, site: Site, ...files: (TestFile | string)[]): Promise<void> {
  const launch = await launchWith(page, ...files);
  await site.open('/');
  await launch.dispose();
}

test('files that are opened with the installed site go the way of dropped ones, and only once', async ({ page, site }) => {
  await openWith(page, site, textFile('data.json', '{"a":1}'));
  await expect(page).toHaveTitle('Format and check JSON · jackofsome');
  await expect(page.getByRole('textbox', { name: 'JSON' })).toHaveValue('{"a":1}');
  // Whoever goes back to the home page comes to the home page.
  await page.getByRole('link', { name: 'jackofsome' }).click();
  await expect(page.getByText('Drop files here')).toBeVisible();
  await expect(answer(page)).toHaveCount(0);

  await openWith(page, site, contract, photo);
  await expect(page).toHaveTitle('Organize PDF pages · jackofsome');
  await expect(page.getByRole('listitem').getByRole('button', { name: /^Page \d+\. / })).toHaveCount(2);

  await openWith(page, site, photo);
  await expect(answer(page)).toContainText('What should we do with photo.jpg?');
});

test('what is wrong with a file that is opened with the installed site is said as of a dropped one', async ({ page, site }) => {
  site.expectError(/Error: invalid/);
  await openWith(page, site, textFile('contract.pdf', '%PDF-1.7 and nothing else'));
  await answer(page).getByRole('button', { name: 'Fill and sign PDF' }).click();
  await expect(answer(page)).toContainText('This file cannot be opened as a PDF. It may be damaged');

  await openWith(page, site, textFile('scan.pdf', 'II*\0'));
  await expect(answer(page)).toContainText('There is no tool for this kind of image yet.');

  const gone = 'The file could not be read. It may have been moved, deleted or changed since it was chosen.';
  await openWith(page, site, 'contract.pdf');
  await expect(answer(page)).toHaveText(new RegExp(`^${gone}`));
  await openWith(page, site, photo, 'contract.pdf');
  await expect(answer(page)).toHaveText(new RegExp(`^contract.pdf: ${gone}`));
});

test('a file that the site is opened with, and that does not arrive, says so as a dropped one does', async ({ page, site }) => {
  await page.clock.install();
  await launchWith(page, photo);
  // Only the home page asks for it, and before that it has to be out of reach.
  await site.open('/json');
  const letCome = await site.holdFile('photo.jpg');
  await page.getByRole('link', { name: 'jackofsome' }).click();
  await expect(page.getByRole('main')).toContainText('Loading…');
  await page.clock.runFor(10_000);
  await expect(answer(page)).toHaveText(
    'The file has not arrived yet. It may still be on its way from the cloud or from another computer. We will go on with it as soon as it is here.',
  );

  await letCome();
  await expect(answer(page)).toContainText('What should we do with photo.jpg?');
});

test('the installed site is opened without files as before', async ({ page, site }) => {
  await openWith(page, site);
  await expect(page.getByText('Drop files here')).toBeVisible();
  await expect(answer(page)).toHaveCount(0);
});
