import { expect, test, textFile, textOf, type Page, type Site } from '@jackofsome/e2e';

const TYPED = '{"written": "by hand"}';
const report = textFile('report.json', '{"from": "a file"}');

const input = (page: Page) => page.getByRole('textbox', { name: 'JSON' });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const bringBack = (page: Page) => button(page, 'Bring it back');
const goHome = (site: Site) => site.follow('jackofsome');
/** Time enough to see what a press has done, and to mean the next one. It passes by the clock of the page. */
const look = (page: Page) => page.clock.runFor(600);
/** The clipboard of the computer stays out of this, and so does what each browser asks before it lets a page write there. */
const letCopy = (page: Page) => page.evaluate(() => {
  navigator.clipboard.writeText = async () => {};
});
/** Whether the site wants the browser to ask before the tab is closed. */
const isAsked = (page: Page) => page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));

test('whoever comes back finds the text and the view as they were, and nothing of it is in the storage of the browser', async ({ page, site }) => {
  await site.open('/json');
  await input(page).fill(TYPED);
  await button(page, 'One line').click();
  await goHome(site);
  expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, history.state, location.href]))).not.toContain('by hand');

  await page.goBack();
  await expect(input(page)).toHaveValue(TYPED);
  await expect(button(page, 'One line')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('pre')).toHaveText('{"written":"by hand"}');

  // By way of another tool, and with a text that is no JSON for the moment.
  await input(page).fill('{"written"');
  await goHome(site);
  await site.follow('Compare texts');
  await expect(page.getByRole('textbox', { name: 'Old version' })).toHaveValue('');
  await goHome(site);
  await site.follow('Format and check JSON');
  await expect(input(page)).toHaveValue('{"written"');
  await input(page).fill(TYPED);
  await expect(button(page, 'One line')).toHaveAttribute('aria-pressed', 'true');
});

test('closing the tab asks about what was typed and is nowhere else, wherever on the site one is', async ({ page, site }) => {
  await site.open('/json');
  await letCopy(page);
  expect(await isAsked(page)).toBe(false);
  await site.drop(report, input(page));
  await expect(input(page)).toHaveValue(textOf(report));
  expect(await isAsked(page), 'after a file was opened').toBe(false);

  await input(page).press('Space');
  expect(await isAsked(page), 'after a change in the file').toBe(true);
  await input(page).press('Backspace');
  expect(await isAsked(page), 'after the change was taken back').toBe(false);

  await input(page).fill(TYPED);
  await goHome(site);
  expect(await isAsked(page), 'on the home page').toBe(true);
  await page.goBack();
  await button(page, 'Copy').click();
  await expect(button(page, 'Copy')).toHaveText('Copied');
  expect(await isAsked(page), 'after it was copied').toBe(false);
  await input(page).fill('{"written": "anew"}');
  expect(await isAsked(page), 'after a change since then').toBe(true);
  await site.download(button(page, 'Download'));
  expect(await isAsked(page), 'after it was downloaded').toBe(false);
  await input(page).fill('{"written": "once more"}');
  await expect(button(page, 'written: "once more"')).toBeVisible();
  await page.getByRole('listitem').first().getByRole('button').nth(1).click();
  await button(page, 'Copy value').click();
  await expect.poll(() => isAsked(page), 'after all of it was copied from the tree').toBe(false);
  await input(page).fill(TYPED);
  await button(page, 'Clear').click();
  expect(await isAsked(page), 'with an empty box').toBe(false);

  // What is pasted is still where it was copied. The clipboard of the computer stays out of this: the page is told of a
  // paste, and then the text is there.
  await site.paste([], { text: TYPED, target: input(page), ignored: true });
  await input(page).fill(TYPED);
  expect(await isAsked(page), 'after a paste').toBe(false);

  // Up to here it was the site that was asked. The browser asks the person only if they have done something on the page.
  await input(page).press('Space');
  const [dialog] = await Promise.all([page.waitForEvent('dialog'), page.close({ runBeforeUnload: true })]);
  expect(dialog.type()).toBe('beforeunload');
  await dialog.dismiss();
});

test('what was typed comes back after "Clear", and after a file took its place', async ({ page, site }) => {
  await page.clock.install();
  await site.open('/json');
  for (const [name, takeItsPlace] of Object.entries({
    clear: () => button(page, 'Clear').click(),
    drop: () => site.drop(report, input(page)),
  })) {
    for (const goBack of [() => bringBack(page).click(), () => input(page).press('ControlOrMeta+z')]) {
      await input(page).fill(TYPED);
      await takeItsPlace();
      await expect(input(page)).toHaveValue(name === 'clear' ? '' : textOf(report));
      await expect(page.getByText('Your earlier text is not lost.')).toBeVisible();
      await goBack();
      await expect(input(page), name).toHaveValue(TYPED);
      await expect(bringBack(page)).toBeHidden();
      expect(await isAsked(page)).toBe(true);
    }
  }

  // Neither of two texts gives way for good, and a double click does what one click does.
  await site.drop(report, input(page));
  await expect(input(page)).toHaveValue(textOf(report));
  await input(page).fill('{"written": "after it"}');
  await bringBack(page).dblclick();
  await expect(input(page)).toHaveValue(TYPED);
  await look(page);
  await bringBack(page).click();
  await expect(input(page)).toHaveValue('{"written": "after it"}');

  // Whoever begins a new text in the empty box is done with the old one. And a file is still where it was.
  await button(page, 'Clear').click();
  await expect(bringBack(page)).toBeVisible();
  await site.drop(report, input(page));
  await expect(input(page)).toHaveValue(textOf(report));
  await expect(bringBack(page)).toBeHidden();
  await look(page);
  await button(page, 'Clear').click();
  await expect(input(page)).toHaveValue('');
  await expect(bringBack(page)).toBeHidden();
});

test('a file from the home page takes the place of the text, once, and what was typed comes back', async ({ page, site }) => {
  await site.open('/json');
  await input(page).fill(TYPED);
  await goHome(site);
  await site.drop(report);
  await expect(input(page)).toHaveValue(textOf(report));
  await expect(bringBack(page)).toBeVisible();

  // The file is not read again over what has been written since.
  await input(page).fill('{"written": "after it"}');
  await goHome(site);
  await page.goBack();
  await expect(input(page)).toHaveValue('{"written": "after it"}');
  await bringBack(page).click();
  await expect(input(page)).toHaveValue(TYPED);
});

test('a file that is still being read when the person leaves is there when they come back', async ({ page, site }) => {
  await site.open('/json');
  await input(page).fill(TYPED);
  const letGo = await site.holdNextFile();
  await site.drop(report, input(page));
  await goHome(site);
  await letGo();
  await page.goBack();
  await expect(input(page)).toHaveValue(textOf(report));
  await expect(bringBack(page)).toBeVisible();
});

test('Undo and Redo write nothing of the old text into the file that took its place', async ({ page, site }) => {
  await site.open('/json');
  await letCopy(page);
  await input(page).click();
  await page.keyboard.insertText('[1, 2]');
  // A text that has been copied is not offered again, so what the keys do is up to the browser.
  await button(page, 'Copy').click();
  await expect(button(page, 'Copy')).toHaveText('Copied');
  await site.drop(report, input(page));
  await expect(input(page)).toHaveValue(textOf(report));
  for (const key of ['z', 'Shift+z', 'z', 'z', 'Shift+z', 'Shift+z']) {
    await input(page).press(`ControlOrMeta+${key}`);
    expect(await input(page).inputValue(), key).toBe(textOf(report));
  }
});

test('the cursor stays in the box when another text comes into it, and so does its height', async ({ page, site }) => {
  await site.open('/json');
  await input(page).fill(TYPED);
  // As the browser does it when somebody drags the corner of the box.
  await input(page).evaluate((box) => {
    box.style.height = '333px';
  });
  await site.drop(report, input(page));
  await expect(input(page)).toHaveValue(textOf(report));
  await expect(input(page)).toBeFocused();
  expect(await input(page).evaluate((box) => box.style.height)).toBe('333px');

  // Without a mouse one goes on in the box, because the button that was pressed is gone.
  await input(page).fill(TYPED);
  await button(page, 'Clear').click();
  await site.tabTo(bringBack(page));
  // The key is held a moment too long, and must not write anything there.
  for (let times = 0; times < 5; times++) await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await expect(input(page)).toBeFocused();
  await expect(input(page)).toHaveValue(TYPED);
});

test('everyone can bring a text back', { tag: '@accessibility' }, async ({ page, site }) => {
  await site.open('/json');
  await input(page).fill(TYPED);
  await button(page, 'Clear').click();
  await expect(bringBack(page)).toBeVisible();
  await site.expectAccessible();
});
