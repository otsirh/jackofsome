import { expect, png, test, type Page } from '@jackofsome/e2e';

const RED = '#e0261b';

const pressLeft = async (page: Page, times: number) => {
  for (let press = 0; press < times; press++) await page.keyboard.press('ArrowLeft');
};

test('arrows pressed in the language menu are for the menu, and not for what is selected', async ({ page, site, looks }) => {
  await site.open('/annotate');
  await site.drop(png('white.png', 600, 400));
  // In another language it goes by another name.
  const canvas = page.locator('canvas');
  await page.getByRole('button', { name: 'Box' }).click();
  await site.drag(canvas, [200, 150], [400, 250], 600);
  const box = async () => (await looks.screen(canvas)).find(RED);
  const drawn = (await box())!;

  // The page listens in the same place and has been there for longer, so by now it has taken what it takes.
  const taken = await page.evaluateHandle(() => {
    const taken: string[] = [];
    window.addEventListener('keydown', (event) => void (event.defaultPrevented && taken.push(event.key)));
    return taken;
  });
  await site.languageMenu.focus();
  await pressLeft(page, 5);
  expect(await taken.jsonValue(), 'The keys that the menu did not get').toEqual([]);
  expect(await box()).toBeNear(drawn);

  // Anywhere else they do move it.
  await site.languageMenu.blur();
  await pressLeft(page, 5);
  expect(await box()).toBeNear({ ...drawn, x: drawn.x - 5 });
});
