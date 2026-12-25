import { expect, grain, jpeg, png, quarters, test, type Page } from '@jackofsome/e2e';
import type { Lang } from '@jackofsome/kit';

const COLORS = quarters('#c03030', '#30a050', '#3050c0', '#e0c040');
const wide = png('wide.png', 3000, 200, COLORS);
const small = png('small.png', 300, 200, COLORS);

const form = (page: Page) => ({
  size: page.getByRole('textbox', { name: 'File up to' }),
  unit: page.getByRole('combobox', { name: 'File up to' }),
  side: page.getByRole('textbox', { name: 'Longest side up to' }),
  problem: page.getByRole('alert'),
  /** The buttons that hand something over now. For two pictures there are three: one for each, and one for both. */
  downloads: page.getByRole('button', { name: /^Download/, disabled: false }),
});

test('a limit can be typed with its unit, and the list shows which one was understood', async ({ page, site }) => {
  const { size, unit, side, downloads } = form(page);
  await site.open('/resize');
  await site.drop(jpeg('busy.jpg', 800, 600, grain, { quality: 0.95 }));
  await side.fill('400 px');
  await expect(page.getByRole('listitem')).toContainText('400 × 300');
  await side.fill('');

  await expect(unit).toHaveValue('mb');
  await size.pressSequentially('80 kB');
  await expect(unit).toHaveValue('kb');
  // The text is not touched under the fingers, and without its unit the limit is still the same.
  await expect(size).toHaveValue('80 kB');
  for (const _ of ' kB') await size.press('Backspace');
  await expect(size).toHaveValue('80');
  await expect(unit).toHaveValue('kb');

  await size.pressSequentially(' kB');
  const saved = await site.download(downloads);
  expect(saved.bytes.length).toBeLessThanOrEqual(80_000);
  expect(saved.bytes.length).toBeGreaterThan(40_000);

  // What is chosen from the list takes the place of what was typed, so the two never say different things.
  await unit.selectOption('mb');
  await expect(size).toHaveValue('80');
  await expect(unit).toHaveValue('mb');
});

test('a limit that cannot be read is said in words, and no file is handed over until it is put right', async ({ page, site }) => {
  const { size, side, problem, downloads } = form(page);
  await site.open('/resize');
  await site.drop([wide, small]);
  for (const [field, typed, said, right] of [
    [size, '2 GB', /This size cannot be read\. Type it like this: 1\.5\sMB\.$/, '2 MB'],
    [side, '1 5', /This size cannot be read\. Type it like this: 1600\spx\.$/, '1 500'],
  ] as const) {
    await expect(downloads).toHaveCount(3);
    await field.fill(typed);
    await expect(problem).toHaveText(said);
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await expect(field).toHaveAccessibleDescription(said);
    await expect(downloads).toHaveCount(0);

    await field.fill(right);
    await expect(problem).toHaveCount(0);
    await expect(field).not.toHaveAttribute('aria-invalid');
  }
  await expect(page.getByRole('listitem').first()).toContainText('1500 × 100');
  await expect(downloads).toHaveCount(3);
});

test('while a limit is being typed nothing is said about it, and no file made without it is handed over', async ({ page, site }) => {
  const { side, problem, downloads } = form(page);
  await page.clock.install();
  await site.open('/resize');
  await site.drop([wide, small]);
  await expect(downloads).toHaveCount(3);

  // From here on time passes only when the test says so.
  await page.clock.pauseAt(Date.now() + 60_000);
  await side.pressSequentially('1 5');
  await expect(downloads).toHaveCount(0);
  await page.clock.runFor(499);
  await expect(side).not.toHaveAttribute('aria-invalid');
  await expect(problem).toHaveCount(0);
  await page.clock.runFor(1);
  await expect(problem).toHaveText('This size cannot be read. Type it like this: 1600 px.');

  await side.pressSequentially('00');
  await expect(problem).toHaveCount(0);
  await expect(downloads).toHaveCount(0);
  await page.clock.runFor(500);
  await expect(page.getByRole('listitem').first()).toContainText('1500 × 100');
  await expect(downloads).toHaveCount(3);
});

test('the units can be typed the way the list calls them in every language', async ({ page, site }) => {
  await site.open('/resize');
  await site.drop(small);
  const size = page.locator('main input[type=text]').first();
  const list = page.locator('main select');
  const optionsOf = (menu: typeof list) =>
    menu.locator('option').evaluateAll((options) => options.map((option) => [option.textContent, (option as HTMLOptionElement).value] as const));
  for (const [, lang] of await optionsOf(site.languageMenu)) {
    await site.chooseLanguage(lang as Lang);
    // The names come from the browser, and every browser brings its own.
    const units = await optionsOf(list);
    expect(units.map(([, unit]) => unit)).toEqual(['kb', 'mb']);
    for (const [name, unit] of units) {
      await size.fill(`5 ${name}`);
      await expect(list, `5 ${name} in ${lang}`).toHaveValue(unit);
    }
  }
});

test('everyone can tell which limit cannot be read', { tag: '@accessibility' }, async ({ page, site }) => {
  const { size, side, problem } = form(page);
  await site.open('/resize');
  await site.drop(small);
  await size.fill('2 GB');
  await side.fill('1 5');
  await expect(problem).toHaveCount(2);
  await site.expectAccessible({ except: '[aria-pressed=true]' });
});
