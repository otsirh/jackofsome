import { expect, png, test, type Look, type Looks, type Page } from '@jackofsome/e2e';
import type { Lang } from '@jackofsome/kit';
import ar from '../src/locales/ar.ts';
import bg from '../src/locales/bg.ts';
import hi from '../src/locales/hi.ts';
import ja from '../src/locales/ja.ts';
import ko from '../src/locales/ko.ts';
import zh from '../src/locales/zh.ts';

const RED = '#e0261b';
/** Of the frame around what is selected. */
const FRAME = '#1f62e0';
const WIDTH = 360;
/** So small that every screen shows it whole: the canvas there then has the same pixels as the file. */
const paper = png('paper.png', WIDTH, 300, '#ffffff');

const canvas = (page: Page) => page.locator('canvas');

/** What the canvas on the screen holds, to the last pixel. */
async function onScreen(page: Page, looks: Looks): Promise<Look> {
  const bytes = await canvas(page).evaluate((canvas: HTMLCanvasElement) => new Promise<Uint8Array>((resolve) => {
    canvas.toBlob(async (blob) => resolve(new Uint8Array(await blob!.arrayBuffer())));
  }));
  return looks.picture({ bytes });
}

test('the file and the copy have the letters that are on the screen, in every language', async ({ page, site, looks }) => {
  await site.open('/annotate', { lang: 'ja' });
  await site.drop(paper);
  await page.getByRole('button', { name: ja.tools.text, exact: true }).click();
  // One in the letters of each language. From one language to another, a Mac draws the first two differently in every
  // browser, and the Arabic one in Firefox.
  const lines = ['直骨令角海', 'カタカナ「“…”」', '안녕하세요', 'नमस्ते दुनिया', 'مرحبا گچپژ', 'бгдпт №5'];
  await site.clickAt(canvas(page), [20, 25], WIDTH);
  await page.getByRole('textbox').fill(lines.join('\n'));
  await page.keyboard.press('Escape');

  const screens: Record<string, Look> = {};
  for (const [lang, t] of Object.entries({ ja, ko, zh, ar, hi, bg })) {
    await site.chooseLanguage(lang as Lang);
    const screen = (screens[lang] = await onScreen(page, looks));
    const saved = await site.download(page.getByRole('button', { name: t.download, exact: true }));
    expect(await looks.picture(saved), `The file, with the site in ${lang}`).toLookLike(screen, { within: 0 });
  }
  // A Mac has fonts for each of them. Were the letters the same all along, this would have shown nothing.
  if (process.platform === 'darwin') expect(screens.ja!).not.toLookLike(screens.zh!);

  // A browser that translates the page changes its language, too.
  await page.evaluate(() => void (document.documentElement.lang = 'ja'));
  expect(await onScreen(page, looks), 'The screen, with the page translated').toLookLike(screens.ja!, { within: 0 });
  // Only Chromium lets a test look into the clipboard, so the page keeps what was on its way there.
  await page.evaluate(() => {
    navigator.clipboard.write = async ([item]) => void Object.assign(window, { copied: await item!.getType('image/png') });
  });
  await page.getByRole('button', { name: bg.copy, exact: true }).click();
  await expect(page.getByRole('button', { name: bg.copied, exact: true })).toBeVisible();
  const copied = await page.evaluate(async () => new Uint8Array(await (window as unknown as { copied: Blob }).copied.arrayBuffer()));
  expect(await looks.picture({ bytes: copied }), 'The copy').toLookLike(screens.ja!, { within: 0 });
});

test('the box for typing and the frame are as wide as the letters', async ({ page, site, looks }) => {
  await site.open('/annotate');
  await site.drop(paper);
  await page.getByRole('button', { name: 'Text' }).click();
  // On a Mac the first is narrower in Korean than in English, in every browser. The second is wider in Arabic, in Firefox.
  for (const [lang, line] of [['ko', '直骨カタカナ'], ['ar', 'مرحبا بالعالم مرحبا']] as const) {
    await site.chooseLanguage(lang);
    await site.clickAt(canvas(page), [20, 100], WIDTH);
    await page.getByRole('textbox').fill(line);
    const typed = (await looks.screen(canvas(page))).find(RED, 60);
    await page.keyboard.press('Escape');
    const screen = await looks.screen(canvas(page));
    const letters = screen.find(RED, 60)!;
    // Nothing moves when typing ends, and nothing was cut off before.
    expect(typed, lang).toBeNear({ x: letters.x, width: letters.width }, 3);
    // The frame stands a little outside of the text.
    expect(screen.find(FRAME), lang).toBeNear({ x: letters.x - 6, width: letters.width + 12 }, 6);
    await page.keyboard.press('Delete');
  }
});

test('letters are drawn anew when their part of the font arrives', async ({ page, site, looks }) => {
  let arrive = () => {};
  const arrival = new Promise<void>((resolve) => (arrive = resolve));
  await page.route(/golos-text-cyrillic-ext/, async (route) => {
    await arrival;
    await route.continue();
  });
  await site.open('/annotate');
  await site.drop(paper);
  await page.getByRole('button', { name: 'Text' }).click();
  await site.clickAt(canvas(page), [20, 100], WIDTH);
  await page.getByRole('textbox').fill('Қазақша 5 ₴');
  await page.keyboard.press('Escape');
  const before = await onScreen(page, looks);
  arrive();
  await page.evaluate(() => document.fonts.ready.then(() => {}));
  const file = await looks.picture(await site.download(page.getByRole('button', { name: 'Download' })));
  expect(file).not.toLookLike(before);
  await expect(async () => expect(await onScreen(page, looks)).toLookLike(file, { within: 0 })).toPass({ timeout: 5000 });
});
