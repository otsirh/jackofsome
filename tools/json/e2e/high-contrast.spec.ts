import { expect, test, type Locator } from '@jackofsome/e2e';

test.skip(({ browserName }) => browserName === 'webkit', 'Safari has no such mode. The WebKit of Playwright says that it does, and leaves every color as it is');
test.use({ contextOptions: { forcedColors: 'active' } });

test('the chosen row and the place of a mistake can be seen in high contrast', async ({ page, site, looks }) => {
  await site.open('/json');
  const input = page.getByRole('textbox', { name: 'JSON' });
  /** Where a row begins, and nothing is written yet. */
  const start = async (row: Locator) => {
    const look = await looks.screen(row);
    return look.part({ x: 0, y: 0, width: 4, height: look.height });
  };

  await input.fill('{"a":1,"b":2}');
  const [chosen, other] = ['a: 1', 'b: 2'].map((name) => page.getByRole('button', { name }).locator('..'));
  await chosen!.getByRole('button').click();
  await page.mouse.move(0, 0);
  for (const scheme of ['light', 'dark'] as const) {
    await site.chooseScheme(scheme);
    expect(await start(chosen!)).not.toLookLike(await start(other!), { within: 60 });
  }

  await input.fill('{"a":tru}');
  for (const scheme of ['light', 'dark'] as const) {
    await site.chooseScheme(scheme);
    const [mark, around] = [await looks.screen(page.locator('mark')), await looks.screen(page.locator('mark').locator('..'))];
    expect(mark.at(1, 3)).not.toBeColor(around.at(1, around.height / 2), 60);
  }
});
