import { expect, test, type OpenOptions, type TestFile } from '@jackofsome/e2e';

/** Not even a text, which could be compared with another one. */
const UNKNOWN: TestFile = { name: 'mystery.xyz', bytes: Uint8Array.of(0, 1, 2) };
const ANSWER = 'There is no tool for this kind of file yet.';

test('a page opens in the language and the colours asked for', async ({ page, site }) => {
  for (const [options, lang, dir, background] of [
    [{}, 'en', 'ltr', 'rgb(233, 237, 240)'],
    [{ lang: 'ar', scheme: 'dark' }, 'ar', 'rtl', 'rgb(20, 24, 27)'],
    [{ lang: 'bg' }, 'bg', 'ltr', 'rgb(233, 237, 240)'],
  ] satisfies [OpenOptions, string, string, string][]) {
    await site.open('/', options);
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    await expect(page.locator('html')).toHaveAttribute('dir', dir);
    await expect(page.locator('body')).toHaveCSS('background-color', background);
  }
});

test('a page that comes in another language stops the test at once', async ({ site }) => {
  // The site does not know this one, and falls back to that of the browser.
  await expect(site.open('/', { lang: 'xx' as 'en' })).rejects.toThrow(/The language and the colours of the page/);
});

test('a page is open when the tool is there, and not while it is still loading', async ({ page, site }) => {
  await page.route('**/assets/ResizeTool-*.js', async (route) => {
    await expect(page.getByText('Loading…')).toBeVisible();
    await route.continue();
  });
  await site.open('/resize');
  // Asked once, without waiting.
  expect(await page.locator('main').isVisible()).toBe(true);
});

test('a page is open as well when there is no tool, or its code does not come', async ({ page, site }) => {
  site.expectError(/^Missing file: http:.*\/no-such-tool$/);
  await site.open('/no-such-tool');
  expect(await page.getByText('There is no such page.').isVisible()).toBe(true);

  await page.route('**/assets/ResizeTool-*.js', (route) => route.abort());
  // Every browser says it in its own way, and Chromium in two.
  site.expectError(/did not arrive|Failed to load resource|Failed to fetch|NetworkError/);
  await site.open('/resize');
  expect(await page.getByRole('alert').isVisible()).toBe(true);
});

test('what was stored before is there when the page starts, and what changes later stays', async ({ page, site }) => {
  await site.open('/', { lang: 'de', storage: { 'jackofsome:resize:form': 'kept' } });
  expect(await page.evaluate(() => localStorage.getItem('jackofsome:resize:form'))).toBe('kept');
  await site.chooseLanguage('fr');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
});

test('files get to the page each of the ways a person gives them', async ({ page, site }) => {
  const answer = page.getByRole('alert').getByText(ANSWER);
  const ways: Record<string, () => Promise<void>> = {
    'the picker behind the button': () => site.give(UNKNOWN),
    'the button itself': () => site.pick(UNKNOWN, page.getByRole('button', { name: 'Choose files' })),
    'a drag from the desktop': () => site.drop(UNKNOWN),
    'the clipboard': () => site.paste(UNKNOWN),
  };
  for (const [way, give] of Object.entries(ways)) {
    await site.open('/');
    await give();
    await expect(answer, way).toBeVisible();
  }
});

test('a person without a mouse gets to things with Tab, and then a mouse fails the test', async ({ page, site }) => {
  await site.putMouseAway();
  await site.open('/');
  const button = page.getByRole('button', { name: 'Choose files' });
  await site.tabTo(button);
  await expect(button).toBeFocused();
  await site.pick(UNKNOWN, () => page.keyboard.press('Enter'));
  await expect(page.getByRole('alert').getByText(ANSWER)).toBeVisible();
  await site.tabTo(site.languageMenu);
  await expect(site.languageMenu).toBeFocused();
  await expect(site.tabTo(page.locator('h1'))).rejects.toThrow(/Nobody gets to/);

  site.expectError(/There is no mouse here, and the page hears of a (pointer|mouse)(move|down)/);
  await page.locator('h1').click();
});

test('text on its own is not taken for a file', async ({ page, site }) => {
  await site.open('/');
  await site.paste([], { text: 'only words', ignored: true });
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('what is selected is dragged by the browser itself, as by a hand that rests before it moves', async ({ page, site }) => {
  await page.setContent('<p>Some words</p>');
  const drags = await page.evaluateHandle(() => {
    const seen: string[] = [];
    for (const name of ['dragstart', 'dragend']) document.addEventListener(name, () => seen.push(name));
    return seen;
  });
  await site.drag(page.locator('p'), [10, 10], [60, 12]);
  expect(await drags.jsonValue()).toEqual([]);
  await site.selectAll(page.locator('p'));
  await site.drag(page.locator('p'), [10, 10], [60, 12]);
  expect(await drags.jsonValue()).toEqual(['dragstart', 'dragend']);
});

test('an input method writes in a text box, and the page hears of its keys as from a real one', async ({ page, site, browserName }) => {
  await page.setContent('<textarea></textarea>');
  const box = page.locator('textarea');
  await box.focus();
  const events = await page.evaluateHandle(() => {
    const seen: string[] = [];
    document.addEventListener('keydown', ({ key, keyCode, isComposing }) => seen.push(`${key} ${keyCode}${isComposing ? ' composing' : ''}`));
    document.addEventListener('compositionstart', () => seen.push('start'));
    document.addEventListener('compositionend', ({ data }) => seen.push(`end "${data}"`));
    return seen;
  });
  const shown: string[] = [];
  for (const [key, letters] of [['n', 'に'], ['z', '二'], ['Escape', 'に'], ['z', '二'], ['Enter', '二'], ['g', 'ご'], ['Escape', '']] as const) {
    await site.compose(key, letters);
    shown.push(await box.inputValue());
  }
  expect(shown).toEqual(['に', '二', 'に', '二', '二', '二ご', '二']);
  expect(await events.jsonValue()).toEqual({
    chromium: [
      'n 229', 'start', 'z 229 composing', 'Escape 229 composing', 'z 229 composing', 'Enter 229 composing', 'end "二"',
      'g 229', 'start', 'Escape 229 composing', 'end ""',
    ],
    firefox: [
      'Process 229', 'start', 'Process 229 composing', 'Process 229 composing', 'Process 229 composing', 'Process 229 composing', 'end "二"',
      'Process 229', 'start', 'Process 229 composing', 'end ""',
    ],
    webkit: [
      'start', 'n 229 composing', 'z 229 composing', 'Escape 229 composing', 'z 229 composing', 'end "二"', 'Enter 229',
      'start', 'g 229 composing', 'end ""', 'Escape 229',
    ],
  }[browserName]);
  // The next key is a plain one again.
  await page.keyboard.press('Enter');
  await expect(box).toHaveValue('二\n');
});

test('text that is hard to read is found in both languages and both schemes', { tag: '@accessibility' }, async ({ page, site }) => {
  await site.open('/', { lang: 'bg' });
  await page.evaluate(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync('h1 { color: #c8c8c8 !important } @media (prefers-color-scheme: dark) { h1 { color: #404040 !important } }');
    document.adoptedStyleSheets.push(sheet);
  });
  const barriers = await site.expectAccessible().then(() => 'nothing', String);
  for (const where of ['en, light', 'en, dark', 'ar, light', 'ar, dark']) expect(barriers).toContain(`${where}: color-contrast at h1.`);
  // A picture behind the text: whether it can be read is for a person to say.
  expect(barriers).not.toContain('could not be decided');
  await page.locator('h1').evaluate((heading) => (heading.style.background = 'linear-gradient(red, blue)'));
  expect(await site.expectAccessible().then(() => 'nothing', String)).toContain('ar, dark: color-contrast, which could not be decided, at h1.');
  // It leaves the page as it was.
  await expect(page.locator('html')).toHaveAttribute('lang', 'bg');
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(233, 237, 240)');
});

test('what fades in is looked at once it is there, and what never stops is not waited for', { tag: '@accessibility' }, async ({ page, site }) => {
  await site.open('/');
  await page.locator('main').evaluate((main) => main.insertAdjacentHTML('beforeend', `
    <style>@keyframes come { from { opacity: 0 } }</style>
    <p style="animation: come 3s">The file is saved</p>
    <hr style="animation: come 1s infinite">
  `));
  await site.expectAccessible();
});

test('a toolbar without a name, a message that is not read out, a choice that looks like the rest, and what high contrast takes away are found', { tag: '@accessibility' }, async ({ page, site, browserName }) => {
  await site.open('/');
  await page.locator('main').evaluate((main) => main.insertAdjacentHTML('beforeend', `
    <div role="toolbar"><button aria-pressed="true">Red</button><button aria-pressed="false">Blue</button></div>
    <p class="notice">The file is saved</p>
    <p class="notice" role="status" aria-live="off">Nobody has said this</p>
    <p style="display: flex; gap: 8px"><span>9 kB</span><span>JPG</span></p>
    <p style="background: #000"><b style="color: #fff; forced-color-adjust: none">Gone</b></p>
    <p style="position: fixed; bottom: 0">Over it</p>
  `));
  const barriers = await site.expectAccessible().then(() => 'nothing', String);
  const expectFound = (barrier: string) => expect(barriers).toContain(JSON.stringify(barrier));
  for (const where of ['en, light', 'en, dark', 'ar, light', 'ar, dark']) {
    expectFound(`${where}: the toolbar "RedBlue" has no name`);
    expectFound(`${where}: the message "The file is saved" is not read out`);
    expectFound(`${where}: the message "Nobody has said this" is not read out`);
    expectFound(`${where}: "9 kB" and "JPG" are read out as one word`);
    expectFound(`${where}: "Red" is chosen, and looks like what is not`);
  }
  if (browserName === 'webkit') return;
  expectFound('high contrast, dark: "Red" is chosen, and looks like what is not');
  expectFound('high contrast, dark: "Over it" floats over the page, and nothing shows where it ends');
  // White on black, until the black goes.
  expect(barriers.match(/high contrast, .*: color-contrast.* at \w+/g)).toEqual(['high contrast, light: color-contrast, which could not be decided, at b']);
});

test('what no screen reader says is a problem on every page, and so is a title that is read out besides the name', async ({ page, site }) => {
  await site.open('/');
  const add = (html: string) => page.locator('main').evaluate((main, more) => main.insertAdjacentHTML('beforeend', more), html);
  await add('<p id="place" role="status"></p><p role="alert">Lost</p><p role="status" aria-live="off">Said elsewhere</p><button title="Turn" aria-label="Turn"></button>');
  await page.locator('#place').evaluate((place) => (place.textContent = 'Saved'));
  expect(await site.heard()).toEqual(['Lost', 'Saved']);

  site.expectError(/No screen reader says "Done"/);
  await add('<p aria-live="polite">Done</p>');
  site.expectError(/A screen reader says "Turn: Page 1", and its title "Turn" as well/);
  await add('<button title="Turn" aria-label="Turn: Page 1"></button>');
  expect(await site.heard()).toEqual(['Lost', 'Saved']);
});

test('what is chosen may have the colors that a person has for it, and Firefox bears that two ask for the name of something', { tag: '@accessibility' }, async ({ page, site }) => {
  await site.open('/');
  await page.locator('main').evaluate((main) => main.insertAdjacentHTML('beforeend', `
    <p id="size">Size</p><select aria-labelledby="size"><option>MB</option></select>
    <style>@media (forced-colors: active) { .chosen { forced-color-adjust: none; background: Highlight; color: HighlightText } }</style>
    <p class="chosen">Chosen</p>
  `));
  await expect(page.getByRole('combobox', { name: 'Size' })).toBeVisible();
  await site.expectAccessible();
});

test.describe('a finger', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'Only Chromium lets a test move a finger');
  test.use({ hasTouch: true });

  test('draws where the page keeps it for itself, and scrolls elsewhere', async ({ page, site }, { project }) => {
    test.skip(project.name === 'chrome109', 'It does not tell a page that it has come to rest');
    await page.setContent('<div style="height: 300px; touch-action: none"></div><p style="height: 3000px">Text</p>');
    const events = await page.evaluateHandle(() => {
      const seen: string[] = [];
      for (const name of ['pointerdown', 'pointerup', 'pointercancel'] as const) document.addEventListener(name, (event) => seen.push(`${event.pointerType} ${name}`));
      document.addEventListener('scrollend', () => seen.push('scrollend'));
      return seen;
    });
    await site.dragFinger(page.locator('div'), [100, 200], [100, 50], { rested: () => expect.poll(() => events.jsonValue()).toEqual(['touch pointerdown']) });
    expect(await events.jsonValue()).toEqual(['touch pointerdown', 'touch pointerup']);
    expect(await page.evaluate(() => scrollY)).toBe(0);
    await site.dragFinger(page.locator('p'), [100, 200], [100, 50]);
    expect(await page.evaluate(() => scrollY)).toBeGreaterThan(50);
    // The page is at rest again by now, and does not glide on as after a flick.
    expect((await events.jsonValue()).slice(-3)).toEqual(['touch pointerdown', 'touch pointercancel', 'scrollend']);
  });
});
