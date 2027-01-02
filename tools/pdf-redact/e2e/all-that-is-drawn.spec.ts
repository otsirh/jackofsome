import { drawnFont, expect, rawPdf, readPdf, stream, test, type Look, type Page, type Site } from '@jackofsome/e2e';

const [WIDTH, HEIGHT] = [420, 300];
const NAME = 'Maria Petrova';
/** In letters so large that a box fits over them on a phone too. They are red, and nothing else on these pages is. */
const SIZE = 28;
const nameAt = (x: number, y: number) => `1 0 0 rg BT /F1 ${SIZE} Tf ${x} ${y} Td (${NAME}) Tj ET 0 g`;
/** From the top of the page down to the line that the name stands on. */
const FOOT = 180;

type Objects = Parameters<typeof rawPdf>[1];

/** Two pages. What the first one shows is said here, and on the second one the name is ordinary text. */
const contract = (content: string, page: string, more: Objects) => rawPdf('contract.pdf', {
  1: '<< /Type /Catalog /Pages 2 0 R >>',
  2: '<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 2 >>',
  3: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${WIDTH} ${HEIGHT}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 30 0 R >> >> ${page} >>`,
  4: stream(`BT /F1 12 Tf 40 260 Td (The parties agree.) Tj ET ${content}`),
  5: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  6: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${WIDTH} ${HEIGHT}] /Contents 7 0 R /Resources << /Font << /F1 5 0 R >> >> >>`,
  7: stream(nameAt(40, HEIGHT - FOOT)),
  ...more,
});

/** Drags a box over the name on one of the pages. */
const cover = (page: Page, site: Site, number: number) =>
  site.drag(page.getByRole('region', { name: `Page ${number}`, exact: true }), [30, FOOT - 30], [260, FOOT + 12], WIDTH);

/** Downloads the file, which has the name on that other page as well, and has it covered there. */
async function finish(page: Page, site: Site, other: number) {
  const download = page.getByRole('button', { name: 'Download PDF' });
  await download.click();
  const warning = page.getByRole('alert');
  await expect(warning.getByRole('listitem')).toHaveText([`${NAME}Page ${other}`]);
  await warning.getByRole('button', { name: 'Cover it there too' }).click();
  await expect(warning).toContainText('Boxes added');
  const saved = await site.download(download);
  const done = page.getByRole('status');
  await expect(done).toContainText('It is not there');
  await expect(done.getByRole('listitem')).toHaveText([NAME]);
  return saved;
}

/** Some browsers hand back each colour a little off. */
const showsRed = (look: Look) => look.farFromGray() > 32;

test('the name in a signature that can be seen is searched for, and covered on the other page too', async ({ page, site, looks }) => {
  const file = contract('', '/Annots [21 0 R]', {
    21: `<< /Type /Annot /Subtype /Widget /FT /Sig /T (Signature1) /F 4 /Rect [30 ${HEIGHT - FOOT - 20} 290 ${HEIGHT - FOOT + 50}] /AP << /N 22 0 R >> >>`,
    22: stream(`BT /F1 10 Tf 10 55 Td (Digitally signed by) Tj ET ${nameAt(10, 20)}`, '/Type /XObject /Subtype /Form /BBox [0 0 260 70] /Resources << /Font << /F1 5 0 R >> >>'),
  });
  for (const number of [1, 2]) expect(showsRed(await looks.pdf(file, { page: number }))).toBe(true);
  await site.open('/pdf-redact');
  await site.drop(file);
  await cover(page, site, 1);
  const saved = await finish(page, site, 2);
  expect((await readPdf(saved)).pages.map(({ text }) => text)).toEqual(['', '']);
  for (const number of [1, 2]) expect(showsRed(await looks.pdf(saved, { page: number, scale: 2 }))).toBe(false);
});

test('a name in letters that are little pictures is found, and nothing of it can be seen once it is covered', async ({ page, site, looks }) => {
  const line = `1 0 0 rg BT /F2 ${SIZE / 100} Tf 1 0 0 1 40 ${HEIGHT - FOOT} Tm (Maria) Tj 1 0 0 1 ${40 + 3.3 * SIZE} ${HEIGHT - FOOT} Tm (Petrova) Tj ET`;
  const file = contract(line, '', drawnFont('MariaPetrov', 30));
  expect(showsRed(await looks.pdf(file))).toBe(true);
  await site.open('/pdf-redact');
  await site.drop(file);
  await cover(page, site, 2);
  const saved = await finish(page, site, 1);
  const paper = await looks.pdf(saved, { scale: 2 });
  expect(showsRed(paper)).toBe(false);
  // The box is as high as the letters, and leaves the line above it.
  expect(paper.part({ x: 80, y: 60, width: 200, height: 30 }).find('#ffffff', 0)).not.toBeNull();
  expect(paper.part({ x: 80, y: 60, width: 200, height: 30 }).find('#000000', 64)).not.toBeNull();
});
