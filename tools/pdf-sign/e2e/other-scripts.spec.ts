import { rgb } from '@cantoo/pdf-lib';
import { expect, pdf, readPdf, test, type Locator, type Looks, type Page, type Site, type TestFile } from '@jackofsome/e2e';
import type { Lang } from '@jackofsome/kit';

// That each letter has the shape and the place that browsers give it is in `test/reading.test.ts`, for all the scripts.

const [WIDTH, HEIGHT] = [595, 250];
/** With two signs above one letter. */
const THAI = 'น้ำผึ้ง ที่นี่';
/** With a vowel sign that has another form at the start of a word than within it, and an "r" that goes over the letter after it. */
const BENGALI = 'আগে কিজিলর্ডা';
/** With a sign above a sign, and one far below another. */
const KHMER = 'ប្រ៊ីស្តុន';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const field = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true });
/** What the page is called depends on the language. */
const layerOf = (page: Page) => page.getByRole('region').first().locator('[data-tool]');

/** A page that is low enough to be seen whole, with fields that start this far from its top. Their frame cannot be seen. */
const form = (fields: Record<string, { y: number; height: number }>) => pdf('form.pdf', [{
  size: [WIDTH, HEIGHT],
  draw: (sheet, { doc, font }) => {
    for (const [name, { y, height }] of Object.entries(fields)) {
      doc.getForm().createTextField(name).addToPage(sheet, { x: 60, y: HEIGHT - y - height, width: 300, height, font, borderWidth: 1, borderColor: rgb(1, 1, 1) });
    }
  },
}]);

/** Between these two heights of the page, the letters begin and end in the file where they do on the screen, give or take a point and a half. */
async function expectSamePlace(looks: Looks, layer: Locator, saved: TestFile, rows: Record<string, [from: number, to: number]>) {
  // A phone shows a point of the page in less than a pixel of the layout, and in about two of its own.
  const screen = await looks.picture({ bytes: await layer.screenshot({ scale: 'device' }) });
  const scale = screen.width / WIDTH;
  const file = await looks.pdf(saved, { scale });
  for (const [name, [from, to]] of Object.entries(rows)) {
    const [written, seen] = [file, screen].map((view) => view.part({ x: 0, y: Math.round(from * scale), width: view.width, height: Math.floor((to - from) * scale) }).find('#000000', 110));
    expect.soft(written, name).toBeNear(seen!, 1.5 * scale);
  }
}

test('names in Thai and in Bengali, and a sign, are in the file as on the screen, and only their fonts are fetched', async ({ page, site, looks }) => {
  const fonts: string[] = [];
  page.on('request', (request) => fonts.push(...(/\/(\w+)_400Regular-[^/]+\.ttf$/.exec(request.url())?.slice(1) ?? [])));
  await site.open('/pdf-sign');
  await site.drop(await form({ name: { y: 30, height: 40 } }));
  await field(page, 'name').fill(THAI);
  await button(page, 'Text').click();
  await site.clickAt(layerOf(page), [60, 150], WIDTH);
  await page.keyboard.insertText(`① ${BENGALI}`);
  await page.keyboard.press('Escape');

  // First the file: it waits for its fonts, and from then on the screen has them too.
  const saved = await site.download(button(page, 'Download PDF'));
  expect(fonts.sort()).toEqual(['Arimo', 'NotoSansBengali', 'NotoSansSymbols', 'NotoSansThai']);
  const { pages: [first] } = await readPdf(saved);
  expect(first!.annotations[0]).toMatchObject({ field: 'name', value: THAI });
  expect(first!.text.replaceAll(/ +/g, ' ')).toBe(`① ${BENGALI}`);
  await expectSamePlace(looks, layerOf(page), saved, { name: [20, 90], text: [110, 240] });
});

/** Fills these texts into fields, one below the other, and compares what is seen on a page in these languages with what is in the file. */
async function expectSameInFields({ page, site, looks }: { page: Page; site: Site; looks: Looks }, texts: Record<string, string>, langs: Lang[] = ['en']) {
  const places = Object.fromEntries(Object.keys(texts).map((name, index) => [name, { y: 20 + index * 75, height: 40 }]));
  await site.open('/pdf-sign');
  await site.drop(await form(places));
  for (const [name, text] of Object.entries(texts)) await field(page, name).fill(text);
  const saved = await site.download(button(page, 'Download PDF'));
  for (const lang of langs) {
    await site.chooseLanguage(lang);
    await expectSamePlace(looks, layerOf(page), saved, Object.fromEntries(Object.entries(places).map(([name, { y, height }]) => [`${name}, ${lang}`, [y - 15, y + height + 15]])));
  }
}

test('what hangs far below a letter is not cut off in a low field, and stands where it does in the file', async ({ page, site, looks }) => {
  await expectSameInFields({ page, site, looks }, { Khmer: KHMER, Kannada: 'ಸಂಸ್ಕೃತ', Hindi: 'हिन्दी' });
});

test('letters that a sign between them joins, or gives another form, are seen like that', async ({ page, site, looks }) => {
  // The rules of the fonts name this sign, which nobody sees. Chrome shows a font only what is in its `unicode-range`.
  await expectSameInFields({ page, site, looks }, { Sinhala: 'ශ්\u200dරී ලංකා', Marathi: 'दर्\u200dया' });
});

test('letters stand as close together as in the file, whatever language the page has', async ({ page, site, looks }) => {
  // Safari goes by the letters of that language. English has others than Amharic, and Arabic has others than both.
  await expectSameInFields({ page, site, looks }, { Amharic: 'ተከራዩ በየወሩ የመጀመሪያ', English: 'AVATAR To Yvonne' }, ['en', 'ar']);
});
