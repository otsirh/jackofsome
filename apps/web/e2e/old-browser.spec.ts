import { ageBrowser, expect, jpeg, pdf, png, test, textFile, textOf, type Locator } from '@jackofsome/e2e';

// The PDF tools have a test of this kind each, in their own folders.
test('pictures and texts are worked on in an old browser', async ({ page, site, looks }) => {
  await ageBrowser(page);

  await site.open('/resize');
  await site.drop(jpeg('photo.jpg', 800, 600, '#c03030'));
  await page.getByRole('textbox', { name: 'Longest side up to' }).fill('400');
  await expect(page.getByRole('listitem')).toContainText('400 × 300');
  const smaller = await looks.picture(await site.download(page.getByRole('button', { name: 'Download' })));
  expect([smaller.width, smaller.height]).toEqual([400, 300]);

  await site.open('/annotate');
  await site.drop(png('shot.png', 600, 400));
  await page.getByRole('button', { name: 'Box' }).click();
  await site.drag(page.getByRole('img', { name: 'Image with annotations' }), [100, 100], [300, 200], 600);
  const marked = await looks.picture(await site.download(page.getByRole('button', { name: 'Download' })));
  expect(marked.find('#e0261b')).toBeNear({ x: 100, y: 100, width: 200, height: 100 }, 8);

  await site.open('/json');
  await site.drop(textFile('data.json', '{"id":12345678901234567890}'), page.getByRole('textbox', { name: 'JSON' }));
  await page.getByRole('button', { name: 'Formatted' }).click();
  expect(textOf(await site.download(page.getByRole('button', { name: 'Download' })))).toBe('{\n  "id": 12345678901234567890\n}');

  await site.open('/diff');
  await page.getByRole('textbox', { name: 'Old version' }).fill('Rent: 500\nPaid');
  await page.getByRole('textbox', { name: 'New version' }).fill('Rent: 550\nPaid');
  await expect(page.getByRole('status')).toHaveText('1 line changed');
});

test('what is chosen, what has the focus and what the mouse is on can be seen in an old browser', async ({ page, site }) => {
  const behind = (thing: Locator) => thing.evaluate((element) => getComputedStyle(element).backgroundColor);
  /** In light and in dark. And whoever works with the keyboard sees where they are. */
  const look = async (chosen: Locator, other: Locator, download: string) => {
    const button = page.getByRole('button', { name: download, exact: true });
    for (const scheme of ['light', 'dark'] as const) {
      await site.chooseScheme(scheme);
      await expect.poll(async () => (await behind(chosen)) !== (await behind(other)), scheme).toBe(true);
      await page.getByRole('link', { name: 'jackofsome', exact: true }).focus();
      await site.tabTo(button);
      await expect(button).toHaveCSS('outline-style', 'solid');
    }
    await site.pointAt(button, { x: 8, y: 8 });
    await site.expectAccessible();
  };
  await ageBrowser(page);

  await site.open('/json');
  await page.getByRole('textbox', { name: 'JSON' }).fill('{"first": 1, "second": 2}');
  await page.getByRole('button', { name: 'second: 2' }).click();
  const row = (name: string) => page.getByRole('button', { name }).locator('..');
  await look(row('second: 2'), row('first: 1'), 'Download');

  await site.open('/annotate');
  await site.drop(png('shot.png', 600, 400));
  const tool = (name: string) => page.getByRole('button', { name, exact: true });
  await tool('Box').click();
  await look(tool('Box'), tool('Arrow'), 'Download');

  await site.open('/pdf-pages');
  await site.drop(await pdf('contract.pdf', ['First', 'Second']));
  const sheet = (number: number) => page.getByRole('button', { name: new RegExp(`^Page ${number}\\.`) });
  await sheet(2).click();
  await look(sheet(2), sheet(1), 'Download PDF');
});

for (const tool of ['pdf-redact', 'pdf-sign']) {
  test(`all of an enlarged page can be reached in an old browser: ${tool}`, async ({ page, site }) => {
    await page.setViewportSize({ width: 390, height: 700 });
    await ageBrowser(page);
    // In Arabic the page begins on the other side.
    for (const lang of ['en', 'ar'] as const) {
      await site.open(`/${tool}`, { lang });
      await site.drop(await pdf('contract.pdf', ['Rent: 500']));
      const sheet = page.locator('.paper').first();
      const zoomIn = page.getByRole('button', { name: { en: 'Zoom in', ar: 'تكبير' }[lang], exact: true });
      for (let presses = 0; presses < 3; presses++) await zoomIn.click();
      await expect.poll(async () => (await sheet.boundingBox())!.width).toBeGreaterThan(500);
      // How far both ends of it are from those of the box that it is scrolled in, each where that one is nearest.
      const ends = await sheet.evaluate((sheet) => {
        const viewer = sheet.parentElement!;
        const end = (side: 'left' | 'right', towards: number) => {
          viewer.scrollLeft = towards;
          return Math.abs(sheet.getBoundingClientRect()[side] - viewer.getBoundingClientRect()[side]);
        };
        return { left: end('left', -9999), right: end('right', 9999) };
      });
      expect(ends, lang).toBeNear({ left: 16, right: 16 }, 1);
    }
  });
}

test('in an old browser too the lines of a comparison begin below each other', async ({ page, site }) => {
  await ageBrowser(page);
  for (const lang of ['en', 'ar'] as const) {
    await site.open('/diff', { lang });
    await page.getByRole('textbox').nth(0).fill('Rent: 500\nPaid');
    await page.getByRole('textbox').nth(1).fill('Rent: 550\nPaid');
    const cells = page.locator('td:has(> [dir])');
    await expect(cells).toContainText(['500', '550', 'Paid']);
    // From the edge of its cell to the first letter of each line.
    const starts = await cells.evaluateAll((cells) => cells.map((cell) => {
      const line = document.createRange();
      line.selectNodeContents(cell.querySelector(':scope > [dir]')!);
      return line.getBoundingClientRect().left - cell.getBoundingClientRect().left;
    }));
    expect(Math.max(...starts) - Math.min(...starts), `${lang}: ${starts}`).toBeLessThan(1);
  }
});
