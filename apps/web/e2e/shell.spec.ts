import { expect, jpeg, pdf, test, textFile, TOOLS, type TestFile } from '@jackofsome/e2e';

const photo = jpeg('photo.jpg', 40, 30);
const contract = await pdf('contract.pdf', ['Contract']);
/** Not even a text, which could be compared with another one. */
const unknown: TestFile = { name: 'mystery.xyz', bytes: Uint8Array.of(0, 1, 2) };

test('every tool has a card on the home page, which opens it', async ({ page, site }) => {
  await site.open('/');
  const cards = page.getByRole('main').getByRole('listitem').getByRole('link');
  const addresses = await cards.evaluateAll((links) => links.map((link) => link.getAttribute('href')));
  expect(addresses.toSorted()).toEqual(TOOLS.map((tool) => `/${tool}`));

  for (const address of addresses) {
    const card = page.locator(`main a[href="${address}"]`);
    const name = await card.locator('strong').innerText();
    await card.click();
    await expect(page).toHaveTitle(`${name} · jackofsome`);
    // The tool itself has come, and not only its frame.
    await expect(page.locator('.tool main')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
    await page.getByRole('link', { name: 'jackofsome' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Drop a file, get it done');
  }
});

test('the person chooses when more than one tool can open what was dropped', async ({ page, site }) => {
  await site.open('/');
  const choice = page.getByRole('alert');
  for (const [files, question, tools] of [
    [[contract], 'What should we do with contract.pdf?', ['Compress PDF', 'Organize PDF pages', 'Redact PDF', 'Fill and sign PDF']],
    [[photo], 'What should we do with photo.jpg?', ['Mark up an image', 'Resize and convert images']],
    [[photo, photo], 'What should we do with these 2 files?', ['Organize PDF pages', 'Resize and convert images']],
    [[contract, contract, contract], 'What should we do with these 3 files?', ['Compress PDF', 'Organize PDF pages']],
  ] satisfies [TestFile[], string, string[]][]) {
    await site.drop(files);
    await expect(choice).toContainText(question);
    await expect(choice.getByRole('button')).toHaveText(tools);
  }
});

test('the only tool that can open what was dropped opens at once', async ({ page, site }) => {
  for (const [files, tool] of [
    [[textFile('data.json', '{}')], 'Format and check JSON'],
    [[textFile('notes.txt', 'a')], 'Compare texts'],
    [[textFile('table.csv', 'a,b')], 'Compare texts'],
    [[contract, photo], 'Organize PDF pages'],
  ] satisfies [TestFile[], string][]) {
    await site.open('/');
    await site.drop(files);
    await expect(page, files.map(({ name }) => name).join(' and ')).toHaveTitle(`${tool} · jackofsome`);
    await expect(page.locator('.tool main')).toBeVisible();
  }
});

test('what no tool can open is turned away with a reason', async ({ page, site }) => {
  await site.open('/');
  for (const [files, reason] of [
    [[unknown], 'There is no tool for this kind of file yet.'],
    [[unknown, photo], 'No tool can open these files together. Try them one at a time.'],
    [[textFile('form.docx', 'PK')], 'A Word file cannot be opened here yet. Open it in Word, Pages or Google Docs, save it as a PDF and drop it again.'],
  ] satisfies [TestFile[], string][]) {
    await site.drop(files);
    await expect(page.getByRole('alert')).toHaveText(reason);
  }
  // It does not stay there once a file is right.
  await site.drop(photo);
  await expect(page.getByRole('alert')).toContainText('What should we do with photo.jpg?');
});

test('another language takes nothing away from the page, and is there the next time', async ({ page, site }) => {
  await site.open('/');
  await site.drop(photo);
  await site.chooseLanguage('de');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Datei ablegen, fertig');
  await expect(page.getByRole('alert')).toContainText('Was soll mit photo.jpg passieren?');

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await page.goto('/resize');
  await expect(page).toHaveTitle('Bilder verkleinern & umwandeln · jackofsome');

  await site.chooseLanguage('ar');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page).toHaveTitle('تصغير الصور وتحويلها · jackofsome');
});

for (const [browser, lang, headline] of [
  ['bg-BG', 'bg', 'Пусни файл и свърши работата'],
  // Swedish is not among the languages of the site.
  ['sv-SE', 'en', 'Drop a file, get it done'],
] as const) {
  test.describe(`a browser in ${browser}`, () => {
    test.use({ locale: browser });

    test(`opens the site in ${lang} the first time`, async ({ page }) => {
      await page.goto('/');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(headline);
      await expect(page.locator('html')).toHaveAttribute('lang', lang);
    });
  });
}

test('an address that does not exist says so, and leads to the start', async ({ page, site }) => {
  site.expectError(/^Missing file: http:.*\/no-such-tool$/);
  await site.open('/no-such-tool');
  await expect(page.getByText('There is no such page.')).toBeVisible();
  await page.getByRole('link', { name: 'Back to start' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Drop a file, get it done');
});

// Some of the older browsers have the same dark blue for links on a dark page, where nobody can read it.
test('no link is left in the colour that the browser has for links', async ({ page, site }) => {
  site.expectError(/^Missing file: http:.*\/no-such-tool$/);
  for (const [address, known] of [['/', 'Licenses'], ['/no-such-tool', 'Back to start']] as const) {
    await site.open(address);
    await expect(page.getByRole('link', { name: known })).toBeVisible();
    const left = await page.evaluate(() => {
      const plain = document.createElement('a');
      plain.href = '/';
      plain.style.color = 'revert';
      document.body.append(plain);
      const itsOwn = getComputedStyle(plain).color;
      plain.remove();
      return [...document.links].filter((link) => getComputedStyle(link).color === itsOwn).map((link) => link.textContent);
    });
    expect(left, address).toEqual([]);
  }
});

test('everyone can use it', { tag: '@accessibility' }, async ({ page, site }) => {
  await site.open('/');
  await site.expectAccessible();
  await site.drop(contract);
  await expect(page.getByRole('alert').getByRole('button')).toHaveCount(4);
  await site.expectAccessible();
  await site.drop(unknown);
  await expect(page.getByRole('alert')).toHaveText('There is no tool for this kind of file yet.');
  await site.expectAccessible();
});

test('everyone can use the page for an address that does not exist', { tag: '@accessibility' }, async ({ site }) => {
  site.expectError(/^Missing file: http:.*\/no-such-tool$/);
  await site.open('/no-such-tool');
  await site.expectAccessible();
});
