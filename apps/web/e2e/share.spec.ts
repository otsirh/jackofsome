import { createHash } from 'node:crypto';
import {
  beInsideAnApp, beOnAPhone, expect, holdFiles, pdf, png, rawPages, rawPdf, readPdf, readZip, test, type Page, type Site, type TestFile,
} from '@jackofsome/e2e';
import { AT_WORK, button, FILES, isAsked, shared, storage, WITH_LESS } from './atWork.ts';

// Whoever has finished a file on a phone mostly wants to send it to somebody. So there a second button, beside the one that
// downloads, opens the share sheet. All that holds for the one holds for the other.

const WIDTH = 595;
const TYPES: Record<string, string> = { jpg: 'image/jpeg', json: 'application/json', pdf: 'application/pdf', png: 'image/png' };
const paper = (page: Page) => page.getByRole('region', { name: 'Page 1', exact: true });
/** What is said of a file that waits for a press of its own. */
const waiting = (page: Page, name: string) => page.locator('.notice').filter({ hasText: `${name} is ready.` });
const contract = await pdf('contract.pdf', ['Contract']);

/** What is in a file. A PDF is made anew every time, and says when. What counts there is what somebody sees and reads in it. */
const contentOf = async ({ name, bytes }: Pick<TestFile, 'name' | 'bytes'>) => (
  name.endsWith('.pdf') ? (await readPdf({ bytes })).pages : createHash('sha256').update(bytes).digest('hex')
);

for (const [tool, work] of Object.entries(AT_WORK)) {
  test(`what can be downloaded can be shared as well, and is the same file: ${tool}`, async ({ page, site, browserName }) => {
    const [name, file] = FILES[tool]!;
    const isArchive = file.endsWith('.zip');
    const count = isArchive ? 2 : 1;
    const sheet = await beOnAPhone(page);
    await site.open(`/${tool}`, { storage });
    await work(page, site);
    const share = button(page, 'Share');
    if (tool === 'json' && browserName !== 'webkit') {
      // Chrome on Android refuses such a file, so there is no button that only leads to a disappointment.
      await expect(button(page, name)).toBeEnabled();
      return expect(share).toHaveCount(0);
    }
    await expect(share).toHaveAttribute('title', 'Share');

    // Whoever closes the sheet has not saved anything, and hears no reproach.
    const isUnsaved = await isAsked(page);
    expect(isUnsaved).toBe(['annotate', 'json', 'pdf-redact'].includes(tool));
    await sheet.next('closed');
    await share.click();
    await shared(sheet, count);
    expect(await isAsked(page)).toBe(isUnsaved);
    await expect(page.getByRole('alert')).toHaveCount(0);

    // Many press everything twice.
    await share.dblclick();
    const files = (await shared(sheet, 2 * count)).slice(count);
    await expect.poll(() => isAsked(page)).toBe(false);

    // Out of an archive nobody gets the files on a phone, so several are shared as they are.
    const saved = await site.download(button(page, name));
    expect(saved.name).toBe(file);
    const parts = isArchive ? readZip(saved) : [saved];
    expect(files.map(({ name, type }) => [name, type])).toEqual(parts.map(({ name }) => [name, TYPES[name.split('.').at(-1)!]]));
    expect(await Promise.all(files.map(contentOf))).toEqual(await Promise.all(parts.map(contentOf)));
    // One more would have come by now.
    expect(await sheet.files()).toHaveLength(2 * count);
  });
}

test('a text that is still being typed is in what is shared, and the person goes on typing', async ({ page, site }) => {
  const sheet = await beOnAPhone(page);
  await site.open('/pdf-sign');
  await site.drop(await pdf('contract.pdf', ['']));
  await button(page, 'Text').click();
  await site.clickAt(paper(page), [100, 200], WIDTH);
  await page.keyboard.insertText('Maria');
  expect(await isAsked(page)).toBe(true);
  // As with a finger, which leaves the keyboard of the phone where it is.
  await button(page, 'Share').dispatchEvent('click');
  const [file] = await shared(sheet, 1);
  expect((await readPdf(file!)).pages[0]!.text).toBe('Maria');
  await expect.poll(() => isAsked(page)).toBe(false);
  await page.keyboard.insertText(' Petrova');
  await expect(page.getByRole('textbox', { name: 'Text' })).toHaveValue('Maria Petrova');
  expect(await isAsked(page)).toBe(true);
});

test('a text that is covered in one place only is not shared before the person has said so', async ({ page, site }) => {
  const sheet = await beOnAPhone(page);
  const texts = async (file: TestFile) => (await readPdf(file)).pages.map(({ text }) => text);
  await site.open('/pdf-redact');
  await site.drop(await pdf('contract.pdf', ['Maria Petrova', 'Maria Petrova']));
  await site.drag(paper(page), [50, 60], [200, 90], WIDTH);
  await button(page, 'Share').click();
  await expect(page.getByRole('alert')).toContainText('The same text is in other places too');
  expect(await sheet.files()).toEqual([]);

  // The question is about what the person has asked for last.
  await expect(button(page, 'Share as it is')).toBeVisible();
  await expect(button(page, 'Download as it is')).toHaveCount(0);
  await button(page, 'Download PDF').click();
  await expect(button(page, 'Download as it is')).toBeVisible();
  await button(page, 'Share').click();
  await button(page, 'Share as it is').click();
  const [asItIs] = await shared(sheet, 1);
  expect(await texts(asItIs!)).toEqual(['', 'Maria Petrova']);

  await button(page, 'Cover it there too').click();
  await expect(page.getByRole('alert')).toContainText('Boxes added: 1.');
  await button(page, 'Share').click();
  const [, covered] = await shared(sheet, 2);
  expect(await texts(covered!)).toEqual(['', '']);
  // Nobody has downloaded it.
  await expect(page.getByRole('heading', { name: 'Checked', exact: true })).toBeVisible();
});

test('a question that comes before the file is asked before it is shared, too', async ({ page, site }) => {
  const sheet = await beOnAPhone(page);
  await site.open('/pdf-sign');
  await site.drop(await pdf('form.pdf', [{
    draw: (sheet, { doc }) => doc.getForm().createTextField('name').addToPage(sheet, { x: 60, y: 700, width: 60, height: 12 }),
  }]));
  await page.getByRole('textbox', { name: 'name' }).fill('Maria Petrova '.repeat(20));
  await button(page, 'Share').click();
  await expect(button(page, 'Share anyway')).toBeVisible();
  expect(await sheet.files()).toEqual([]);
  await button(page, 'Share anyway').click();
  expect((await shared(sheet, 1))[0]!.name).toBe('form-filled.pdf');

  // A double page that was cut in two. Each half carries all of it.
  const half = (left: number) => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1190 842] /CropBox [${left} 0 ${left + 595} 842] /Resources 3 0 R /Contents 5 0 R >>`;
  await site.open('/pdf-pages');
  await site.drop(rawPdf('spread.pdf', { ...rawPages(['Left', 'Right']), 4: half(0), 6: half(595) }));
  await button(page, 'Delete: Page 2').click();
  expect(await isAsked(page)).toBe(true);
  await button(page, 'Share').click();
  await expect(page.getByRole('alert')).toContainText('still holds a part of a deleted page');
  expect(await sheet.files()).toEqual([]);
  await button(page, 'Share as it is').click();
  expect((await shared(sheet, 1))[0]!.name).toBe('spread-pages.pdf');
  await expect.poll(() => isAsked(page)).toBe(false);
  await button(page, 'Save as a picture').click();
  await shared(sheet, 2);
});

test('one of several files is shared from its row, and if the system refuses them all, they can still be downloaded', async ({ page, site }) => {
  const sheet = await beOnAPhone(page);
  await site.open('/resize');
  await site.drop([png('one.png', 60, 40), png('two.png', 60, 40), png('two.png', 40, 60)]);
  await expect(button(page, 'Download all')).toBeEnabled();
  await button(page, 'Share: one.png').click();
  expect(await shared(sheet, 1)).toMatchObject([{ name: 'one.jpg', type: 'image/jpeg', pressed: true }]);

  // It does so with very many of them, or with very large ones.
  site.expectError(/NotAllowedError/);
  await sheet.next('too late');
  await button(page, 'Share').click();
  await expect(page.getByRole('alert')).toHaveText('The files could not be put together. Download them one by one.');
  const saved = await site.download(button(page, 'Download all'));
  const names = ['one.jpg', 'two.jpg', 'two (2).jpg'];
  expect(readZip(saved).map(({ name }) => name)).toEqual(names);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await button(page, 'Share').click();
  const files = (await shared(sheet, 7)).slice(4);
  expect(files).toMatchObject(names.map((name) => ({ name, type: 'image/jpeg', pressed: true })));
});

test('a file that was ready too late for the sheet waits with a button of its own, as long as nothing has changed', async ({ page, site }) => {
  const sheet = await beOnAPhone(page);
  const ready = waiting(page, 'contract-redacted.pdf');
  await site.open('/pdf-redact');
  await site.drop(contract);
  await site.drag(paper(page), [40, 700], [200, 740], WIDTH);
  await sheet.next('too late');
  await button(page, 'Share').click();
  await expect(ready).toBeInViewport();
  expect(await isAsked(page)).toBe(true);
  await ready.getByRole('button', { name: 'Share' }).click();
  const [, file] = await shared(sheet, 2);
  // At once, so that this press still counts.
  expect(file).toMatchObject({ name: 'contract-redacted.pdf', type: 'application/pdf', pressed: true });
  await expect(ready).toBeHidden();
  await expect.poll(() => isAsked(page)).toBe(false);

  await site.drag(paper(page), [240, 700], [400, 740], WIDTH);
  await sheet.next('too late');
  await button(page, 'Share').click();
  await expect(ready).toBeVisible();
  await button(page, 'Undo').click();
  await expect(page.getByText('The file was made without your latest changes. Download it again.')).toBeVisible();
  await expect(ready).toBeHidden();
  await button(page, 'Redo').click();
  await expect(ready).toBeVisible();
});

test('what the sheet does not take even right after a press is downloaded, so that nobody is left with nothing', async ({ page, site }) => {
  const sheet = await beOnAPhone(page);
  await site.open('/resize');
  await site.drop([png('one.png', 60, 40), png('two.png', 60, 40)]);
  await expect(button(page, 'Download all')).toBeEnabled();
  await sheet.next('too late');
  expect((await site.download(button(page, 'Share: two.png'))).name).toBe('two.jpg');

  await site.open('/pdf-redact');
  await site.drop(contract);
  await site.drag(paper(page), [40, 700], [200, 740], WIDTH);
  await sheet.next('too late', 'too late');
  await button(page, 'Share').click();
  const ready = waiting(page, 'contract-redacted.pdf');
  expect((await site.download(ready.getByRole('button', { name: 'Share' }))).name).toBe('contract-redacted.pdf');
  await expect(ready).toBeHidden();
  await expect.poll(() => isAsked(page)).toBe(false);
});

test('on a computer there is no button for it, although some browsers can share there', async ({ page, site, isMobile }) => {
  test.skip(isMobile, 'It is a phone');
  await page.addInitScript(() => void Object.defineProperty(Navigator.prototype, 'canShare', { value: () => true }));
  await site.open('/resize');
  await AT_WORK.resize!(page, site);
  await expect(page.getByRole('button', { name: 'Download: ' })).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Share' })).toHaveCount(0);
});

test('inside another app the button that downloads opens the sheet, and there is no second one for it', async ({ page, site, browserName }) => {
  test.skip(browserName === 'firefox', 'No app shows a page with the engine of Firefox');
  await beOnAPhone(page);
  const sheet = await beInsideAnApp(page);
  await site.open('/resize');
  await AT_WORK.resize!(page, site);
  await expect(page.getByRole('button', { name: 'Share' })).toHaveCount(0);
  await button(page, 'Download all').click();
  expect((await shared(sheet, 1))[0]!.name).toBe('images.zip');
});

test('whoever presses it with a key stays on it while the file is made', async ({ page, site }) => {
  const sheet = await beOnAPhone(page);
  await site.open('/pdf-redact');
  await site.drop(contract);
  await site.drag(paper(page), [40, 700], [200, 740], WIDTH);
  const letGo = await site.holdNextFile();
  await site.tabTo(button(page, 'Share'));
  await page.keyboard.press('Enter');
  await expect(button(page, 'Share')).toBeDisabled();
  await expect(button(page, 'Share')).toBeFocused();
  await letGo();
  await shared(sheet, 1);
  await expect(button(page, 'Share')).toBeEnabled();
  await expect(button(page, 'Share')).toBeFocused();
});

/** Phones upright and on their side, and tablets. In one language or another each of them has just enough room for a row of buttons. */
const WINDOWS = [
  [320, 568], [360, 640], [390, 844], [428, 926], [456, 973], [480, 900], [551, 1000], [635, 1000], [667, 375], [695, 1000], [716, 1000], [768, 1024],
  [1001, 800], [1024, 768], [1280, 800],
] as const;
/** What `look` finds in the page in windows of these sizes, in every language. */
async function everywhere<T>(page: Page, site: Site, look: () => T): Promise<Record<string, T>> {
  const found: Record<string, T> = {};
  for (const lang of await site.languages()) {
    await site.chooseLanguage(lang);
    for (const [width, height] of WINDOWS) {
      await page.setViewportSize({ width, height });
      found[`${lang} at ${width} by ${height}`] = await page.evaluate(look);
    }
  }
  await site.chooseLanguage('en');
  return found;
}

/** Runs in the page. Names the bars and the rows that are higher with the buttons that share than they are without. */
function higher(): string[] {
  const rows = [...document.querySelectorAll<HTMLElement>('main .toolbar, main [class*="_bar_"], .file-row')];
  const heights = () => rows.map((row) => row.offsetHeight);
  const buttons = [...document.querySelectorAll<HTMLElement>('.btn-share')];
  if (!buttons.some((button) => button.offsetWidth > 0)) return ['There is no button that shares'];
  const withThem = heights();
  // All that the styles do for them goes by this class.
  for (const button of buttons) {
    button.classList.remove('btn-share');
    button.style.display = 'none';
  }
  const without = heights();
  for (const button of buttons) {
    button.classList.add('btn-share');
    button.style.display = '';
  }
  return withThem.flatMap((height, index) => (height > without[index]! ? [`${rows[index]!.className}: ${height} instead of ${without[index]}`] : []));
}

for (const [tool, work] of Object.entries(AT_WORK)) {
  test(`no row of buttons is higher with the one that shares: ${tool}`, async ({ page, site }) => {
    test.slow();
    await beOnAPhone(page, { isIphone: true });
    await site.open(`/${tool}`, { storage });
    await work(page, site);
    const expectAsLow = async (what: string) =>
      expect.soft(Object.entries(await everywhere(page, site, higher)).filter(([, rows]) => rows.length > 0), what).toEqual([]);
    await expectAsLow('With as much in it as there can be');
    if (!WITH_LESS[tool]) return;
    await WITH_LESS[tool](page);
    await expectAsLow('With less');
  });
}

for (const [tool, work] of Object.entries(AT_WORK)) {
  test(`there is room for the button that shares on the smallest phones: ${tool}`, async ({ page, site, browserName, isMobile }) => {
    test.skip(!isMobile && browserName !== 'chromium', 'Only phones have it, and they have the engine of Safari or of Chrome');
    test.slow();
    await beOnAPhone(page, { isIphone: true });
    await site.open(`/${tool}`, { storage });
    await work(page, site);
    for (const [width, height] of [[320, 568], [568, 320]] as const) {
      await page.setViewportSize({ width, height });
      await expect(page.getByRole('button', { name: 'Share' }).first()).toBeVisible();
      await site.expectToFit(`${tool} at ${width} by ${height}`);
    }
  });
}

/** Runs in the page. How high the bar is, and the words of a busy button that are broken where nothing says that they may be. */
function barWhileBusy(): { height: number; broken: string[] } {
  const bar = document.querySelector<HTMLElement>('.toolbar')!;
  const broken: string[] = [];
  for (const { firstChild } of bar.querySelectorAll('.btn-busy')) {
    const lineOf = (index: number) => {
      const letter = document.createRange();
      letter.setStart(firstChild!, index);
      letter.setEnd(firstChild!, index + 1);
      return letter.getBoundingClientRect().bottom;
    };
    // A line of Japanese may end anywhere.
    for (const { 0: word, index } of (firstChild as Text).data.matchAll(/[^\s\u00ad\p{scx=Hira}\p{scx=Kana}]+/gu)) {
      if (lineOf(index + word.length - 1) > lineOf(index) + 4) broken.push(word);
    }
  }
  return { height: bar.offsetHeight, broken };
}

test('beside it there is room for what the button that downloads says while a file is made', async ({ page, site }) => {
  test.slow();
  await beOnAPhone(page);
  // What makes the file.
  await holdFiles(page, /\/assets\/export-/);
  await site.open('/pdf-sign', { storage });
  await AT_WORK['pdf-sign']!(page, site);
  const before = await everywhere(page, site, barWhileBusy);
  await button(page, 'Share').click();
  await expect(page.getByText('Preparing…', { exact: true })).toBeVisible();
  expect(await everywhere(page, site, barWhileBusy)).toEqual(before);
});

for (const [tool, work] of Object.entries(AT_WORK)) {
  test(`the button that shares can be read and reached by everybody: ${tool}`, { tag: '@accessibility' }, async ({ page, site }) => {
    await beOnAPhone(page, { isIphone: true });
    await site.open(`/${tool}`, { storage });
    await work(page, site);
    await expect(page.getByRole('button', { name: 'Share' }).first()).toBeVisible();
    await site.expectAccessible();
  });
}

test('what is said of a file that waits for the sheet can be read and reached by everybody', { tag: '@accessibility' }, async ({ page, site }) => {
  const sheet = await beOnAPhone(page);
  await site.open('/annotate');
  await site.drop(png('shot.png', 300, 200, '#ffffff'));
  await sheet.next('too late');
  await button(page, 'Share').click();
  await expect(waiting(page, 'shot-marked.png')).toBeVisible();
  await site.expectAccessible();
});
