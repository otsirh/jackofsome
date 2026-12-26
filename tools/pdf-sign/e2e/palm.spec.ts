import { expect, PALMS, pdf, readPdf, test, type Page, type Palm, type Place, type Site } from '@jackofsome/e2e';

test.skip(({ browserName }) => browserName !== 'chromium', 'Only Chromium lets a test have a pen and fingers on the screen at once');
test.use({ hasTouch: true });

const WAVE = Array.from({ length: 25 }, (_, step): Place => [40 + step * 9, 60 + Math.sin(step / 2) * 30]);

test('a pen and a mouse sign the same, whatever else lies on the screen', async ({ page, site, looks }) => {
  await site.open('/pdf-sign');
  await site.drop(await pdf('contract.pdf', ['Tenant:']));
  const pad = page.getByRole('dialog').locator('canvas');
  const sign = async (tool: 'pen' | 'mouse', palm?: Palm) => {
    await page.getByRole('button', { name: 'Signature', exact: true }).click();
    const hands = await site.hands(pad);
    await hands.write(tool, WAVE, palm?.(hands, [190, 170]));
    await expect(page.getByRole('button', { name: 'Clear' })).toBeEnabled();
    const look = await looks.screen(pad);
    await page.keyboard.press('Escape');
    return look;
  };
  const alone = await sign('pen');
  expect(alone.find('#1c3296', 60)).toBeNear({ x: 40, y: 30, width: 216, height: 60 }, 4);
  for (const [name, palm] of Object.entries(PALMS)) expect(await sign('pen', palm), `The palm ${name}`).toLookLike(alone);
  // On a laptop with such a screen.
  expect(await sign('mouse', PALMS['was there first, and stays a while']), 'A finger rests beside the mouse').toLookLike(alone);
});

test('a button in a message does what it says with the work as it is by now, also under a palm that has been there since before', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(await pdf('form.pdf', [{
    draw: (sheet, { doc, font }) => doc.getForm().createTextField('name').addToPage(sheet, { x: 100, y: 682, width: 60, height: 12, font }),
  }]));
  await page.getByRole('textbox', { name: 'name' }).fill('A name that has no room there at all, however small its letters are');
  await page.getByRole('button', { name: 'Download PDF' }).click();
  await expect(page.getByRole('button', { name: 'Download anyway' })).toBeVisible();

  const sheet = page.getByRole('region', { name: 'Page 1' });
  const hands = await site.hands(sheet, 595);
  await hands.fingers([450, 300]);
  await tap(page, site, 'Date');
  await hands.write('pen', [[150, 250]]);
  const saved = await site.download(() => tap(page, site, 'Download anyway'));
  await hands.fingers();
  expect((await readPdf(saved)).pages[0]!.items, 'the date, which was put there with the palm on the page').toHaveLength(1);
});

/** Presses a button with the pen. */
async function tap(page: Page, site: Site, name: string) {
  await (await site.hands(page.getByRole('button', { name, exact: true }))).write('pen', [[10, 10]]);
}
