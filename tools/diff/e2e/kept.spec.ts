import { expect, test, textFile, textOf, type Page, type Site, type TestFile } from '@jackofsome/e2e';

const first = textFile('rent v1.txt', 'Rent: 500\n');
const second = textFile('rent v2.txt', 'Rent: 550\n');
const third = textFile('rent v3.txt', 'Rent: 600\n');

const older = (page: Page) => page.getByRole('textbox', { name: 'Old version' });
const newer = (page: Page) => page.getByRole('textbox', { name: 'New version' });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const goHome = (site: Site) => site.follow('jackofsome');
/** Whether the site wants the browser to ask before the tab is closed. */
const isAsked = (page: Page) => page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));

/** Goes to the home page and drops files there. Only this tool can open them, so it comes by itself. */
async function handOver(page: Page, site: Site, files: TestFile | TestFile[]): Promise<void> {
  await goHome(site);
  await site.drop(files);
  await expect(page).toHaveURL('/diff');
}

test('whoever comes back finds both texts, and the options they have chosen', async ({ page, site }) => {
  await site.open('/diff');
  const wide = await button(page, 'Side by side').getAttribute('aria-pressed') === 'true';
  const [chosen, other] = wide ? ['One column', 'Side by side'] : ['Side by side', 'One column'];
  await older(page).fill('Rent:  500');
  await site.drop(second, newer(page));
  await expect(newer(page)).toHaveValue(textOf(second));
  await button(page, 'Swap').click();
  await page.getByLabel('Ignore spaces').check();
  await page.getByLabel('Ignore upper and lower case').check();
  await button(page, chosen!).click();

  await goHome(site);
  await page.goBack();
  await expect(older(page)).toHaveValue(textOf(second));
  await expect(newer(page)).toHaveValue('Rent:  500');
  await expect(page.getByLabel('Ignore spaces')).toBeChecked();
  await expect(page.getByLabel('Ignore upper and lower case')).toBeChecked();
  await expect(button(page, chosen!)).toHaveAttribute('aria-pressed', 'true');
  await expect(button(page, other!)).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('table')).toBeVisible();
});

test('closing the tab asks about a text that was typed on either side, until it is copied', async ({ page, site }) => {
  await site.open('/diff');
  await site.drop([first, second], older(page));
  await expect(newer(page)).toHaveValue(textOf(second));
  expect(await isAsked(page), 'with two files').toBe(false);
  for (const box of [older(page), newer(page)]) {
    await box.fill('Written by hand');
    expect(await isAsked(page), 'with a text that was typed').toBe(true);
    // The clipboard of the computer stays out of this. The page is told that what is selected is copied.
    const copy = () => box.evaluate((element) => void element.dispatchEvent(new ClipboardEvent('copy', { bubbles: true })));
    await box.evaluate((element: HTMLTextAreaElement) => element.setSelectionRange(0, 7));
    await copy();
    expect(await isAsked(page), 'after a part of it was copied').toBe(true);
    await box.evaluate((element: HTMLTextAreaElement) => element.select());
    await copy();
    expect(await isAsked(page), 'after all of it was copied').toBe(false);
  }
});

test('a file from the home page goes into the box that is empty, and else into the first', async ({ page, site }) => {
  await site.open('/diff');
  await older(page).fill('Written by hand');
  await handOver(page, site, second);
  await expect(newer(page)).toHaveValue(textOf(second));
  await expect(older(page)).toHaveValue('Written by hand');

  await handOver(page, site, third);
  await expect(older(page)).toHaveValue(textOf(third));
  await expect(newer(page)).toHaveValue(textOf(second));
  await button(page, 'Bring it back').click();
  await expect(older(page)).toHaveValue('Written by hand');

  // Two files are a comparison of their own.
  await newer(page).fill('Written on the other side');
  await handOver(page, site, [third, first]);
  await expect(older(page)).toHaveValue(textOf(first));
  await expect(newer(page)).toHaveValue(textOf(third));
  await expect(button(page, 'Bring it back')).toHaveCount(2);
  await button(page, 'Bring it back').last().click();
  await expect(newer(page)).toHaveValue('Written on the other side');
  await expect(older(page)).toHaveValue(textOf(first));
});
