import { deflateSync } from 'node:zlib';
import { expect, rawPdf, readPdf, stream, test, type Page, type Place, type Site, type Stream, type TestFile } from '@jackofsome/e2e';

const NAME = 'Maria Petrova';

/** Small pages with white margins, all in points that come out in whole pixels on every page that has become a picture. */
const [WIDTH, HEIGHT, MARGIN] = [144, 180, 18];
const SCALE = 200 / 72;
const INNER = HEIGHT - 2 * MARGIN;

/** A picture in shades of gray. It is to be smooth: Safari does not always draw another one in the same way. */
const picture = (width: number, height: number, dot: (x: number, y: number) => number, more = ''): Stream =>
  stream(deflateSync(Uint8Array.from({ length: width * height }, (_, at) => dot(at % width, Math.floor(at / width)))),
    `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceGray /BitsPerComponent 8 /Interpolate true ${more} /Filter /FlateDecode`);

/**
 * A web page as one picture, with two dots for a point and as high as three pages without their margins. It is full of lines
 * of words. Around the end of the first page there are none, but for the one that is put `atTheEnd`.
 */
const [ACROSS, DOWN, END] = [2 * (WIDTH - 2 * MARGIN), 6 * INNER, 2 * INNER];
const website = (atTheEnd: (x: number, y: number) => number | undefined): Stream => picture(ACROSS, DOWN, (x, y) =>
  (y >= END - 18 && y < END ? atTheEnd(x, y) : undefined) ?? (Math.abs(y - END) > 20 && y % 12 > 4 && y % 12 < 10 && (x >> 2) % 3 > 0 ? 60 : 245));

/** Each page draws all of it, moved up a little more, and it is cut nowhere: the margins are painted over it. */
const part = (index: number, name = 'Site', left = MARGIN) => `q ${WIDTH - 2 * left} 0 0 ${3 * INNER} ${left} ${HEIGHT - MARGIN - (3 - index) * INNER} cm /${name} Do Q`;
const HEAD = `0 ${HEIGHT - MARGIN} ${WIDTH} ${MARGIN} re`;
const margins = `1 g 0 0 ${WIDTH} ${MARGIN} re f ${HEAD} f`;

type Sheet = [content: string, more?: string];

/** Pages with the same things at hand, from object 5 on. */
function sheets(name: string, pages: Sheet[], resources: string, objects: Record<number, string | Stream>): TestFile {
  return rawPdf(name, {
    1: '<< /Type /Catalog /Pages 2 0 R >>',
    2: `<< /Type /Pages /Kids [${pages.map((_, index) => `${50 + 2 * index} 0 R`).join(' ')}] /Count ${pages.length} /MediaBox [0 0 ${WIDTH} ${HEIGHT}] /Resources << /Font << /F1 4 0 R >> ${resources} >> >>`,
    4: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...objects,
    ...Object.fromEntries(pages.flatMap(([content, more = ''], index) => [
      [50 + 2 * index, `<< /Type /Page /Parent 2 0 R /Contents ${51 + 2 * index} 0 R ${more} >>`], [51 + 2 * index, stream(content)],
    ])),
  });
}

/** Covers these places and saves the file. */
async function redact(page: Page, site: Site, file: TestFile, ...boxes: Covered[]): Promise<TestFile> {
  await site.open('/pdf-redact');
  await site.drop(file);
  for (const [number, from, to] of boxes) await site.drag(page.getByRole('region', { name: `Page ${number}`, exact: true }), from, to, WIDTH);
  return site.download(page.getByRole('button', { name: 'Download PDF' }));
}
type Covered = [page: number, from: Place, to: Place];
/** The last line of the first page. Whoever covers it goes a little beyond its end. */
const LAST: Covered = [1, [30, HEIGHT - MARGIN - 9], [100, HEIGHT - MARGIN + 1]];

test('what is under a box at the end of a page is not left under the white margin of the next one', async ({ page, site, looks }) => {
  // As a script on a web page saves it. The name is among the dots, which are as gray as the numbers of its letters.
  const name = (x: number, y: number) => (y === END - 6 ? NAME.charCodeAt(x - 60) || undefined : undefined);
  const file = sheets('article.pdf', [0, 1].map((index): Sheet => [`${part(index)} ${margins}`]), '/XObject << /Site 5 0 R >>', { 5: website(name) });
  expect(file).toHold(NAME);
  const saved = await redact(page, site, file, LAST);

  expect(saved).not.toHold(NAME);
  await expect(page.getByRole('status')).toContainText('1 more page is now a picture');
  expect(await looks.pdf(saved, { page: 2, scale: SCALE })).toLookLike(await looks.pdf(file, { page: 2, scale: SCALE }));
});

/** Behind it, as wide as the page, there is another one of the same height. */
const back = (index: number) => part(index, 'Back', 0);
/** Cut in the middle of a pixel, and what lies on top of it ends right there. Neither of the two takes up all of that pixel. */
const cut = (what: string) => `q 0 0 ${WIDTH} ${HEIGHT - 12.06} re W n ${what} Q /Full gs 1 g 0 ${HEIGHT - MARGIN} ${WIDTH} ${MARGIN - 12.06} re f`;
/** Other ways to hide what is above the second page, and other ways to draw the picture there. */
const HIDDEN: Record<string, Sheet> = {
  'under a drawing': [`${part(1)} /Frame Do`],
  'under another picture': [`${part(1)} q ${WIDTH} 0 0 ${MARGIN} 0 ${HEIGHT - MARGIN} cm /Photo Do Q`],
  'under colours that run into one another': [`${part(1)} q ${HEAD} W n /Fade sh Q`],
  'under a pattern': [`${part(1)} /Pattern cs /Cells scn ${HEAD} f`],
  'under a note': [part(1), `/Annots [<< /Type /Annot /Subtype /Stamp /Rect [0 ${HEIGHT - MARGIN} ${WIDTH} ${HEIGHT}] /AP << /N 9 0 R >> >>]`],
  'on a page that lies on its side': [`${part(1)} ${margins}`, '/Rotate 90'],
  'in a drawing that comes onto the page as a whole': [`/Pale gs /Group Do /Full gs ${margins}`],
  'in a picture that lets something through': [`/Pale gs ${part(1)} /Full gs ${margins}`],
  'and in the picture behind it as well': [`${back(1)} ${part(1)} ${margins}`],
  'with a pale sign over all of the page': [`${part(1)} ${margins} /Pale gs .5 g 0 0 ${WIDTH} ${HEIGHT} re f`],
  'beyond the edge of the page, under something that lets it through': [`q 1 0 0 1 0 ${MARGIN} cm ${part(1)} Q /Pale gs 1 g ${HEAD} f`],
  'in a picture that is cut where that ends': [cut(part(1))],
  'in a drawing that is cut where that ends': [cut('/Pale gs /Group Do')],
  'at two places': [`${part(1)} ${margins} q .6 0 0 .6 30 0 cm ${part(1)} 1 g ${HEAD} f Q`],
};
const words = (text: string) => `BT 0 g /F1 6 Tf 50 6 Td (${text}) Tj ET`;
/** And pages that show it. */
const SHOWN: Record<string, Sheet> = {
  'at one of two places': [`${part(1)} ${margins} q .6 0 0 .6 0 0 cm ${part(1)} Q ${words('Twice')}`],
  'under words and lines': [`${part(1)} .3 w 0 163 m 144 163 l S 0 168 m 144 168 l S BT /F1 5 Tf 30 164 Td (Over it) Tj ET`],
  'on something as large as the page': [`1 g 0 0 ${WIDTH} ${HEIGHT} re f ${part(1)} ${words('Under it')}`],
  'beside something': [`${part(1)} 1 g 105 ${HEIGHT - MARGIN} 39 ${MARGIN} re f ${words('Beside it')}`],
};

test('nor under anything else, and no page without the box tells what it was', async ({ page, site, looks }) => {
  // A new file says when it was made.
  await page.clock.setFixedTime(new Date('2026-01-01T12:00:00Z'));
  /** With ink on every second dot under the box, or without. It goes to the very end of the page. */
  const file = (hasInk: boolean, pages: Sheet[]) => sheets('covered.pdf', [[`${back(0)} ${part(0)} ${margins}`], ...pages],
    '/XObject << /Site 5 0 R /Back 12 0 R /Group 6 0 R /Frame 7 0 R /Photo 8 0 R >> /Shading << /Fade 10 0 R >> /Pattern << /Cells 11 0 R >> /ExtGState << /Pale << /ca .8 >> /Full << /ca 1 >> >>', {
      5: website((x, y) => (hasInk && x > 30 && x < 158 && y > END - 15 ? ((x + y) % 2) * 245 : undefined)),
      6: stream(part(1), `/Type /XObject /Subtype /Form /BBox [0 0 ${WIDTH} ${HEIGHT}] /Group << /S /Transparency /I true >> /Resources << /XObject << /Site 5 0 R >> >>`),
      7: stream(margins, `/Type /XObject /Subtype /Form /BBox [0 0 ${WIDTH} ${HEIGHT}]`),
      8: picture(10, 10, (x, y) => 100 + 10 * x + y),
      9: stream('1 g 0 0 100 10 re f', '/Type /XObject /Subtype /Form /BBox [0 0 100 10]'),
      10: `<< /ShadingType 2 /ColorSpace /DeviceGray /Coords [0 0 ${WIDTH} 0] /Function << /FunctionType 2 /Domain [0 1] /C0 [1] /C1 [.8] /N 1 >> >>`,
      11: stream('1 g 0 0 9 9 re f .9 g 0 0 5 5 re f', '/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 9 9] /XStep 9 /YStep 9 /Resources << >>'),
      12: picture(1, 30, (_, y) => 250 - y),
    });
  const [without, withInk] = [false, true].map((hasInk) => file(hasInk, Object.values(HIDDEN))) as [TestFile, TestFile];
  const [plain, secret] = [await redact(page, site, without, LAST), await redact(page, site, withInk, LAST)];
  await expect(page.getByRole('status')).toContainText(`${Object.keys(HIDDEN).length} more pages are now pictures`);
  const isSame = Buffer.from(plain.bytes).equals(Buffer.from(secret.bytes));
  for (const [index, name] of Object.keys(HIDDEN).entries()) {
    const where = { page: index + 2, scale: SCALE };
    const look = await looks.pdf(secret, where);
    expect(look, `${name}, as before`).toLookLike(await looks.pdf(withInk, where), { within: 40, except: 0.005 });
    // Only to say which of them gives something away.
    if (!isSame) expect.soft(look, `${name}, with ink and without`).toLookLike(await looks.pdf(plain, where), { within: 0 });
  }
  expect(isSame, 'the same to the byte').toBe(true);

  // Whoever shows it can keep it.
  const shown = await redact(page, site, file(true, Object.values(SHOWN)), LAST);
  expect((await readPdf(shown)).pages.map(({ text }) => text)).toEqual(['', 'Twice', 'Over it', 'Under it', 'Beside it']);
  await expect(page.getByRole('status')).not.toContainText('more page');
});

test('and a box of its own covers there as much as it does anywhere else', async ({ page, site }) => {
  await page.clock.setFixedTime(new Date('2026-01-01T12:00:00Z'));
  // A photo with few dots comes onto the page last, right below the margin, and may let something through. Of its first row a
  // little is left beside the box, where the browser mixes it with the next one.
  const photo = (hasInk: boolean) => sheets('photo.pdf', [[`${part(0)} ${margins}`], [`${part(1)} ${margins} q 56 0 0 20 40 ${HEIGHT - MARGIN - 20.15} cm /Late Do Q`]],
    '/XObject << /Site 5 0 R /Late 6 0 R >>', {
      5: website(() => undefined), 6: picture(28, 10, (_, y) => (y === 0 ? 200 : Number(!hasInk) * 255), '/SMask 7 0 R'), 7: picture(1, 1, () => 255),
    });
  const [plain, secret] = [false, true].map(photo) as [TestFile, TestFile];
  const under: Covered = [2, [30, MARGIN + 2.05], [106, MARGIN + 25]];
  const one = await redact(page, site, plain, LAST, under);
  expect(Buffer.from(one.bytes).equals(Buffer.from((await redact(page, site, secret, LAST, under)).bytes)), 'the same to the byte').toBe(true);
});

test('of pages on the same paper only those become pictures that have something on top of it there, and they look as before', async ({ page, site, looks }) => {
  const paper = `q ${WIDTH} 0 0 ${HEIGHT} 0 0 cm /Paper Do Q 0 g`;
  const clause = (index: number) => `BT /F1 5 Tf 15 100 Td (Clause ${index} of the contract) Tj ET`;
  // Cells a point apart, with lines between them, and words that begin before their cell does.
  const cells = Array.from({ length: 40 }, (_, index) => {
    const [x, y] = [15 + (index % 4) * 28, 30 + Math.floor(index / 4) * 9];
    return `.85 g ${x} ${y} 27 8 re f 0 g BT /F1 5 Tf ${x - 1.5} ${y + 2} Td (${index}.00) Tj ET`;
  });
  const lines = [...Array.from({ length: 11 }, (_, index) => `14 ${29.5 + index * 9} m 127 ${29.5 + index * 9} l`), ...Array.from({ length: 5 }, (_, index) => `${14.5 + index * 28} 29 m ${14.5 + index * 28} 120 l`)];
  const contract = sheets('contract.pdf', [
    [`${paper} ${clause(1)}`],
    [`${paper} ${clause(2)}`],
    [`${paper} ${clause(3)} 1 g 15 10 110 60 re f`],
    [`1 g 0 0 ${WIDTH} ${HEIGHT} re f ${paper} ${clause(4)}`],
    [`${paper} ${cells.join(' ')} .3 w ${lines.join(' ')} S`],
  ], '/XObject << /Paper 5 0 R >>', { 5: picture(2 * WIDTH, 2 * HEIGHT, (x, y) => ((x + y) % 60 < 20 ? 190 : 225)) });
  const saved = await redact(page, site, contract, [1, [12, 73], [95, 84]]);

  await expect(page.getByRole('status')).toContainText('1 more page is now a picture');
  expect((await readPdf(saved)).pages.map(({ text }) => text)).toEqual(['', 'Clause 2 of the contract', 'Clause 3 of the contract', 'Clause 4 of the contract', '']);
  expect(await looks.pdf(saved, { page: 5, scale: SCALE })).toLookLike(await looks.pdf(contract, { page: 5, scale: SCALE }), { within: 40, except: 0.001 });
});
