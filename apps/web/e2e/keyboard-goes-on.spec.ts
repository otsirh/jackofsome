import { expect, jpeg, loseFiles, pdf, test, type Page } from '@jackofsome/e2e';

// What the keyboard is on goes away: a tool comes in place of the home page, and a file in place of the button that asked for
// it. A browser leaves the keyboard on nothing then. The tests in focus.spec.ts are about buttons in a tool.

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
/** What has the focus in the tool, as long as the browser also shows that it does. */
const focused = (page: Page) => page.locator('main :focus-visible');

const contract = await pdf('contract.pdf', ['Contract', 'Terms']);
const photo = jpeg('photo.jpg', 60, 40);

test('from the home page the keyboard goes on in every tool, and back', async ({ page, site }) => {
  await site.putMouseAway();
  await site.open('/');
  const tools = page.getByRole('main').getByRole('listitem').getByRole('link');
  for (const tool of await tools.all()) {
    await site.tabTo(tool);
    const address = await tool.getAttribute('href');
    await page.keyboard.press('Enter');
    await expect(page.locator('.tool main')).toBeVisible();
    await expect(focused(page), `in ${address}`).toBeInViewport();
    await page.goBack();
    await expect(tool, `back from ${address}`).toBeFocused();
    await expect(tool).toBeInViewport();
  }
});

for (const [tool, ask, file, first, close] of [
  ['pdf-sign', 'Choose a PDF', contract, 'Select', 'Another file'],
  ['pdf-redact', 'Choose a PDF', contract, 'Box', 'Another file'],
  ['annotate', 'Choose an image', photo, 'Arrow', 'Another image'],
  ['resize', 'Choose images', photo, 'JPG', 'Remove: photo.jpg'],
] as const) {
  test(`with a file the keyboard is on the first button of the tool, and without it on the one that asks for a file: ${tool}`, async ({ page, site, isMobile }) => {
    await site.putMouseAway();
    await site.open(`/${tool}`);
    await site.tabTo(button(page, ask));
    await site.pick(file, () => page.keyboard.press('Enter'));
    await expect(button(page, first)).toBeFocused();
    await expect(focused(page)).toHaveCount(1);
    // There is no room for this one on a narrow page.
    if (isMobile && close === 'Another file') return;
    await site.tabTo(button(page, close));
    await page.keyboard.press('Enter');
    await expect(button(page, ask)).toBeFocused();
  });
}

test('"Clear" goes away with the text, and the keyboard is in the box', async ({ page, site }) => {
  await site.putMouseAway();
  await site.open('/json');
  const box = page.getByRole('textbox', { name: 'JSON' });
  await box.fill('{"a":1}');
  await site.tabTo(button(page, 'Clear'));
  // The key is still down when the box has the focus, and is not for the text.
  for (let time = 0; time < 3; time++) await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await expect(box).toBeFocused();
  await expect(box).toHaveValue('');
});

test('a message goes away with its button, and the keyboard goes on in the tool that has come', async ({ page, site }) => {
  site.expectError(/Error: failed, because of|Failed to load|\/assets\//);
  await site.putMouseAway();
  const letThrough = await loseFiles(page, /\/assets\/JsonTool-.*\.js$/, 'no answer');
  await site.open('/json');
  await site.tabTo(button(page, 'Try again'));
  letThrough();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: 'JSON' })).toBeVisible();
  await expect(focused(page)).toHaveCount(1);
});

test('with a mouse the focus is left alone, and the space bar goes on scrolling', async ({ page, site }) => {
  await site.open('/');
  await page.getByRole('link', { name: /^Fill and sign PDF/ }).click();
  await site.pick(contract, button(page, 'Choose a PDF'));
  await expect(button(page, 'Download PDF')).toBeVisible();
  await page.keyboard.press('Space');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await expect(page.locator('body')).toBeFocused();

  // On a phone a text box with the focus calls up the keys, over half of the page.
  await site.open('/json');
  const box = page.getByRole('textbox', { name: 'JSON' });
  await box.fill('{"a":1}');
  await button(page, 'Clear').click();
  await expect(box).toHaveValue('');
  await expect(box).not.toBeFocused();
});
