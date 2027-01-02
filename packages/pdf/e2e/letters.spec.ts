import { ageBrowser, expect, outsideFont, rawPages, rawPdf, stream, test, type Box, type Locator, type Look, type Looks } from '@jackofsome/e2e';

// On a page as small as this the letters are large enough, and there are few pixels to compare.
test.use({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 1 });

const [WIDTH, HEIGHT] = [595, 842];
/** The word 直骨令. Each of its characters is written in one way in Japan, and in another in China. */
const WORD = '<76F49AA84EE4>';
/** Where they are on the page, from the top left corner. */
const LINES: Box[] = [60, 260, 460].map((y) => ({ x: 50, y, width: 480, height: 170 }));
/** "Maria" at the foot of the page. */
const NAME: Box = { x: 50, y: 690, width: 330, height: 90 };
/** Letters half as wide as a character, as every real font of this kind has them. Without any, pdf.js would take it for that of a typewriter. */
const widths = '/W [1 [500]]';
/**
 * The same word on every line, each time in a font that is not in the file, and a name in the font of the last line, which does
 * not say what it is for. A browser asks the system for a font by its name, and if a Mac does not have it, it may offer it for
 * download, on the screen of whoever runs this. So here is only Georgia, which every Mac has and which is without such
 * characters, and names that begin with a digit: pdf.js does not look for a font by these.
 */
const contract = rawPdf('contract.pdf', {
  ...rawPages(['']),
  3: '<< /Font << /Line0 10 0 R /Line1 20 0 R /Line2 30 0 R >> >>',
  5: stream(`${LINES.map(({ y }, line) => `BT /Line${line} 150 Tf 60 ${HEIGHT - y - 135} Td ${WORD} Tj ET`).join('\n')} q .4 0 0 .4 60 82 cm BT <004D0061007200690061> Tj ET Q`),
  ...outsideFont(10, { name: 'Georgia', ordering: 'Japan1', encoding: 'UniJIS-UCS2-H', widths }),
  ...outsideFont(20, { name: '2', ordering: 'GB1', encoding: 'UniGB-UCS2-H', widths }),
  ...outsideFont(30, { name: '3', ordering: 'Identity', encoding: 'Identity-H', widths }),
});

/** How much two pictures of the same size differ, on average. */
const apart = (one: Look, other: Look) => one.pixels.reduce((sum, value, index) => sum + Math.abs(value - other.pixels[index]!), 0) / one.pixels.length;

/** The page as this browser draws it if it is told that all of it is in Japanese, and if it is told that it is in Chinese. */
const inBoth = (looks: Looks, scale: number) => Promise.all(['ja', 'zh-CN'].map((lang) => looks.pdf(contract, { scale, lang }))) as Promise<[Look, Look]>;

const partOf = (page: Look, box: Box, scale: number) => {
  const [x, y, width, height] = [box.x, box.y, box.width, box.height].map((points) => Math.floor(points * scale)) as [number, number, number, number];
  return page.part({ x, y, width, height });
};

/** To the last digit where it can be known: small letters stand on whole pixels, and could come out one above the other. */
const scaleOf = ({ width, height }: Look) => Math.min(width / WIDTH, height / HEIGHT);

/** In which letters each line of the page is. */
async function lettersOf(page: Look, looks: Looks): Promise<string[]> {
  const scale = scaleOf(page);
  const both = await inBoth(looks, scale);
  return LINES.map((line) => {
    const [toJapanese, toChinese] = both.map((other) => apart(partOf(page, line, scale), partOf(other, line, scale))) as [number, number];
    if (toJapanese < toChinese / 2) return 'Japanese';
    return toChinese < toJapanese / 2 ? 'Chinese' : 'neither';
  });
}

test.beforeEach(async ({ looks }) => {
  test.skip(apart(...await inBoth(looks, 0.5)) < 1, 'This system has the same letters for Japanese as for Chinese');
});

const drawn = async (canvas: Locator, looks: Looks) => {
  await expect(canvas).toBeVisible();
  return looks.drawnOn(canvas);
};

test('a text whose font is not in the file has the letters of its own language, whatever the site is in', async ({ page, site, looks }) => {
  const names: Look[] = [];
  for (const [lang, ofSite] of [['ja', ['Japanese']], ['zh', ['Chinese']], ['en', []]] as const) {
    await site.open('/pdf-sign', { lang });
    await site.drop(contract);
    const shown = await drawn(page.getByRole('region').locator('canvas'), looks);
    // Without a language of its own, a text has that of the site. In English it may have either.
    expect((await lettersOf(shown, looks)).slice(0, 2 + ofSite.length), `The site in ${lang}`).toEqual(['Japanese', 'Chinese', ...ofSite]);
    names.push(partOf(shown, NAME, scaleOf(shown)));
  }
  // A Japanese font has letters for Maria too. But nothing says that she is from there, so they are the ones from the site in English.
  expect(names.map((name) => apart(name, names.at(-1)!) < 1)).toEqual([true, true, true]);
});

test('so it is in an old browser', async ({ page, site, looks }) => {
  await ageBrowser(page);
  await site.open('/pdf-sign', { lang: 'ja' });
  await site.drop(contract);
  expect(await lettersOf(await drawn(page.getByRole('region').locator('canvas'), looks), looks)).toEqual(['Japanese', 'Chinese', 'Japanese']);
});

test('so it is with the small pages of pdf-pages', async ({ page, site, looks }) => {
  await site.open('/pdf-pages', { lang: 'ja' });
  await site.drop(contract);
  expect(await lettersOf(await drawn(page.getByRole('listitem').locator('canvas'), looks), looks)).toEqual(['Japanese', 'Chinese', 'Japanese']);
});

test('so it is with a file that pdf-pages closes for others and opens again, also if the site has changed its language', async ({ page, site, looks }) => {
  const tiles = page.getByRole('listitem');
  const [first, last] = [tiles.first(), tiles.last()];
  const lettersOn = async (tile: Locator, other: Locator) => {
    await tile.scrollIntoViewIfNeeded();
    await expect(other.locator('canvas')).toHaveCount(0);
    return lettersOf(await drawn(tile.locator('canvas'), looks), looks);
  };
  await site.open('/pdf-pages', { lang: 'ja' });
  await site.drop([contract, ...Array.from({ length: 20 }, (_, index) => rawPdf(`other-${index}.pdf`, rawPages(['', ''])))]);
  await expect(tiles).toHaveCount(41);
  await site.chooseLanguage('zh');
  await site.give({ ...contract, name: 'contract-2.pdf' });
  await expect(tiles).toHaveCount(42);
  // What reads the one may have read the other before.
  for (const time of ['first', 'second']) {
    expect(await lettersOn(last, first), `The ${time} time`).toEqual(['Japanese', 'Chinese', 'Chinese']);
    expect(await lettersOn(first, last), `The ${time} time`).toEqual(['Japanese', 'Chinese', 'Japanese']);
  }
});

test('the picture that pdf-redact puts into the file has the letters that were on the screen', async ({ page, site, looks }) => {
  await site.open('/pdf-redact');
  await site.drop(contract);
  const paper = page.getByRole('region', { name: 'Page 1', exact: true });
  const onScreen = await lettersOf(await drawn(paper.locator('canvas'), looks), looks);
  expect(onScreen.slice(0, 2)).toEqual(['Japanese', 'Chinese']);
  await site.drag(paper, [NAME.x, NAME.y], [NAME.x + NAME.width, NAME.y + NAME.height], WIDTH);
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  expect(await lettersOf(await looks.pdf(saved), looks)).toEqual(onScreen);
});
