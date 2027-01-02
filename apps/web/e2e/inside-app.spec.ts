import { beInsideAnApp, expect, pdf, png, readPdf, readZip, test, textOf, type Page } from '@jackofsome/e2e';
import { shared } from './atWork.ts';

test.skip(({ browserName }) => browserName === 'firefox', 'No app shows a page with the engine of Firefox');

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const notice = (page: Page) => page.locator('.notice').filter({ hasText: 'This page is open inside another app' });
const paper = (page: Page) => page.getByRole('region', { name: 'Page 1', exact: true });
const contract = await pdf('contract.pdf', ['Contract']);
/** So small that not everything that is said has room in the window. */
const PHONE = { width: 390, height: 660 };

/** Longer than a page takes to move by itself. */
const settle = (page: Page) => page.waitForTimeout(1000);

test('whoever has followed a link in another app is told before they begin, and can take the address along', async ({ page, site }) => {
  await beInsideAnApp(page);
  await page.addInitScript(() => {
    // Only Chromium lets a test look into the clipboard.
    navigator.clipboard.writeText = async (text) => void document.documentElement.setAttribute('data-copied', text);
  });
  const copied = (path: string) => expect(page.locator('html')).toHaveAttribute('data-copied', new URL(path, page.url()).href);
  // Apps put something of their own behind the address.
  await site.open('/?fbclid=IwAR0');
  await expect(notice(page)).toContainText(new URL(page.url()).host);
  await button(page, 'Copy address').click();
  await copied('/');
  await site.follow('Fill and sign PDF');
  await expect(notice(page)).toContainText('/pdf-sign');
  await button(page, 'Copy address').click();
  await copied('/pdf-sign');
  // Nothing is in the way of whoever goes on all the same, and once is enough.
  await expect(page.locator('.dropzone')).toBeInViewport({ ratio: 1 });
  await notice(page).getByRole('button', { name: 'Close' }).click();
  await expect(notice(page)).toBeHidden();
  await page.getByRole('link', { name: 'jackofsome' }).click();
  await expect(page.getByText('Drop files here')).toBeVisible();
  await expect(notice(page)).toBeHidden();
});

test('a signed contract goes to the share sheet under its name, and the tool stays where it is', async ({ page, site }) => {
  const sheet = await beInsideAnApp(page);
  const asked: string[] = [];
  page.on('dialog', (dialog) => {
    asked.push(dialog.message());
    return dialog.dismiss();
  });
  await site.open('/pdf-sign');
  await site.drop(contract);
  await button(page, 'Text').click();
  await site.clickAt(paper(page), [100, 200], 595);
  await page.keyboard.insertText('Maria Petrova');
  await page.keyboard.press('Escape');

  // Whoever closes the sheet has not saved anything, and hears no reproach.
  await sheet.next('closed');
  await button(page, 'Download PDF').click();
  await shared(sheet, 1);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByRole('link', { name: 'jackofsome' }).click();
  await expect.poll(() => asked).toEqual(['You have changes you have not downloaded. Discard them?']);

  await button(page, 'Download PDF').click();
  const [, saved] = await shared(sheet, 2);
  expect(saved).toMatchObject({ name: 'contract-filled.pdf', type: 'application/pdf' });
  expect((await readPdf(saved!)).pages[0]!.text).toContain('Maria Petrova');
  await expect(paper(page)).toBeVisible();
  await page.getByRole('link', { name: 'jackofsome' }).click();
  await expect(page).toHaveURL('/');
  expect(asked).toHaveLength(1);
});

test('several files go there in one archive, and one that took too long waits for a press of its own', async ({ page, site }) => {
  const sheet = await beInsideAnApp(page);
  const ready = page.getByRole('alert').filter({ hasText: 'images.zip is ready.' });
  await site.open('/resize');
  await site.drop([png('one.png', 60, 40), png('two.png', 60, 40)]);
  await expect(button(page, 'Download all')).toBeEnabled();
  await sheet.next('too late', 'closed');
  await button(page, 'Download all').click();
  await expect(ready).toBeInViewport();

  const handOver = page.locator('.notice').filter({ has: ready }).getByRole('button', { name: 'Download' });
  await handOver.click();
  // The sheet was closed, and the file is still there. Also elsewhere on the site.
  await shared(sheet, 2);
  await page.getByRole('link', { name: 'jackofsome' }).click();
  await expect(page.getByText('Drop files here')).toBeVisible();
  await handOver.click();
  await expect(ready).toBeHidden();
  const files = await shared(sheet, 3);
  expect(files.map(({ name, type }) => [name, type])).toEqual(Array(3).fill(['images.zip', 'application/zip']));
  expect(readZip(files[2]!).map(({ name }) => name)).toEqual(['one.jpg', 'two.jpg']);
  // At once, so that this press still counts.
  expect(files[2]!.pressed).toBe(true);
});

test('a file that waits is not handed over once something has changed that is not in it', async ({ page, site }) => {
  const sheet = await beInsideAnApp(page);
  const outdated = page.getByText('The file was made without your latest changes. Download it again.');
  await page.setViewportSize(PHONE);
  await site.open('/pdf-redact');
  await site.drop(contract);
  await site.drag(paper(page), [40, 700], [200, 740], 595);
  await sheet.next('too late');
  await button(page, 'Download PDF').click();
  // Nobody has it yet, so it does not say "Downloaded and checked".
  await expect(page.getByRole('heading', { name: 'Checked', exact: true })).toBeVisible();
  await settle(page);
  // The tool has something to say of the file as well, and does not take the page there.
  await expect(page.locator('.notice').filter({ hasText: 'contract-redacted.pdf is ready.' })).toBeInViewport({ ratio: 1 });

  await site.drag(paper(page), [240, 700], [400, 740], 595);
  await expect(outdated).toBeVisible();
  await expect(button(page, 'Download')).toHaveCount(0);
  await button(page, 'Undo').click();
  await expect(outdated).toBeHidden();
  await button(page, 'Download').click();
  await shared(sheet, 2);
  await expect(page.getByRole('heading', { name: 'Downloaded and checked' })).toBeVisible();
  await expect(page.getByText('contract-redacted.pdf is ready.')).toBeHidden();
});

test('whoever goes on working while the file is made is not disturbed when it has to wait', async ({ page, site }) => {
  const sheet = await beInsideAnApp(page);
  const message = page.getByRole('alert').filter({ hasText: 'The file was made without your latest changes.' });
  await site.open('/pdf-redact');
  await site.drop(contract);
  await site.drag(paper(page), [40, 700], [200, 740], 595);
  const letGo = await site.holdNextFile();
  await sheet.next('too late');
  await button(page, 'Download PDF').click();
  let before = await paper(page).boundingBox();
  await site.drag(paper(page), [240, 700], [400, 740], 595, async () => {
    before = await paper(page).boundingBox();
    await letGo();
    await shared(sheet, 1);
    await settle(page);
    // The button of the mouse is still down.
    await expect(message).toHaveCount(0);
  });
  await expect(message).toHaveCount(1);
  await settle(page);
  expect(await paper(page).boundingBox()).toBeNear(before!);
  await expect(page.locator('.notice-unseen')).toContainText('The file was made without your latest changes.');
});

test('a text that is still being typed when the file is asked for is in it, and what is typed after that is not', async ({ page, site }) => {
  const sheet = await beInsideAnApp(page);
  const ready = page.getByText('contract-filled.pdf is ready.');
  await site.open('/pdf-sign');
  await site.drop(contract);
  await button(page, 'Text').click();
  await site.clickAt(paper(page), [100, 200], 595);
  await page.keyboard.insertText('Maria');
  await sheet.next('too late');
  // As with a finger, which leaves the keyboard of the phone where it is.
  await button(page, 'Download PDF').dispatchEvent('click');
  await expect(ready).toBeVisible();
  await page.keyboard.insertText(' Petrova');
  await expect(page.getByText('The file was made without your latest changes.')).toBeVisible();
  for (let letters = ' Petrova'.length; letters > 0; letters--) await page.keyboard.press('Backspace');
  await expect(ready).toBeVisible();
  // Finished, it is still the same text.
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-draft]')).toHaveCount(0);
  await expect(ready).toBeVisible();
  await button(page, 'Download').click();
  const files = await shared(sheet, 2);
  expect((await readPdf(files[1]!)).pages[0]!.text).toContain('Maria');
});

test('JSON that waits is the text in the box, written as it is shown', async ({ page, site }) => {
  const sheet = await beInsideAnApp(page);
  const ready = page.locator('.notice').filter({ hasText: 'data.json is ready.' });
  const outdated = page.getByText('The file was made without your latest changes.');
  const box = page.getByRole('textbox', { name: 'JSON' });
  await site.open('/json');
  await box.fill('{"a":1}');
  await sheet.next('too late');
  await button(page, 'Download').click();
  await expect(ready).toBeVisible();
  for (const [other, back] of [['{"a":2}', '{"a":1}'], ['{"a":', '{"a":1}']] as const) {
    await box.fill(other);
    await expect(outdated).toBeVisible();
    await box.fill(back);
    await expect(ready).toBeVisible();
  }
  await button(page, 'One line').click();
  await expect(outdated).toBeVisible();
  await button(page, 'Formatted').click();
  await ready.getByRole('button', { name: 'Download' }).click();
  await expect(ready).toBeHidden();
  const files = await shared(sheet, 2);
  expect(textOf(files[1]!)).toBe('{\n  "a": 1\n}');
});

for (const isLate of [false, true]) {
  test(`where a page cannot share, the notice comes back when a file is asked for${isLate ? ', also if the tool answers a moment later' : ''}, and the work counts as not saved`, async ({ page, site }) => {
    await beInsideAnApp(page, 'Android');
    await page.setViewportSize(PHONE);
    await site.open('/pdf-redact');
    await notice(page).getByRole('button', { name: 'Close' }).click();
    await site.drop(contract);
    await site.drag(paper(page), [40, 700], [200, 740], 595);
    await expect(notice(page)).toBeHidden();
    // By then the page is on its way to the notice. What a tool says is drawn when a message arrives that React sends itself.
    if (isLate) await page.evaluate(() => {
      const { postMessage } = MessagePort.prototype;
      MessagePort.prototype.postMessage = function (...given: [unknown]) {
        setTimeout(() => postMessage.apply(this, given), 120);
      };
    });
    await button(page, 'Download PDF').click();
    await expect(page.getByRole('heading', { name: 'Checked', exact: true })).toBeVisible();
    await settle(page);
    await expect(notice(page)).toBeInViewport({ ratio: 1 });
    const question = page.waitForEvent('dialog');
    await page.getByRole('link', { name: 'jackofsome' }).click({ noWaitAfter: true });
    await (await question).dismiss();
  });
}

test('what is said inside another app can be read and reached by everybody', { tag: '@accessibility' }, async ({ page, site }) => {
  const sheet = await beInsideAnApp(page);
  await site.open('/annotate');
  await site.drop(png('shot.png', 300, 200, '#ffffff'));
  await sheet.next('too late');
  await button(page, 'Download').click();
  await expect(page.getByText('shot-marked.png is ready.')).toBeVisible();
  await expect(notice(page)).toBeVisible();
  await site.expectAccessible();
});
