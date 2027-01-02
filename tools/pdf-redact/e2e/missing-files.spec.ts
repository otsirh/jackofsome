import {
  expect, fax, jpeg2000, loseFiles, outsideFont, pdf, rawPages, rawPdf, readPdf, stream, test, type Locator, type Look, type Looks, type Page, type Site, type Stream,
} from '@jackofsome/e2e';

const WIDTH = 595;
/** A name in letters that stand for themselves, which takes no file of the site to read. */
const PLAIN = 'BT /Plain 30 Tf 60 742 Td <738B4F1F> Tj ET';
/** The same name in a font that takes one, see `outsideFont`. */
const OUTSIDE = 'BT /Outside 30 Tf 60 742 Td <738B4F1F> Tj ET';

/** A page for each of these drawings. */
const contract = (pages: string[], more: Record<number, string | Stream> = {}) =>
  rawPdf('contract.pdf', {
    ...rawPages(pages),
    ...Object.fromEntries(pages.map((drawing, index) => [5 + 2 * index, stream(drawing)])),
    3: '<< /Font << /Plain 30 0 R /Outside 32 0 R >> /XObject << /Fax 35 0 R /Jpeg2000 36 0 R >> >>',
    30: '<< /Type /Font /Subtype /Type0 /BaseFont /Any /Encoding /Identity-H /ToUnicode /Identity-H /DescendantFonts [31 0 R] >>',
    31: '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /Any /DW 1000 /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> >>',
    ...outsideFont(32),
    ...more,
  });

/** Two pictures, each of a kind that takes a decoder of its own, and under them the name. */
const PICTURES = `q 192 0 0 64 60 642 cm /Fax Do Q q 64 0 0 64 300 642 cm /Jpeg2000 Do Q ${OUTSIDE}`;
const decoded = () => ({ 35: fax(), 36: jpeg2000() });

const paper = (page: Page, number = 1) => page.getByRole('region', { name: `Page ${number}`, exact: true });
const note = (page: Page) => page.getByText('This page cannot be shown whole yet.');
const missing = (page: Page) => page.getByRole('alert').filter({ hasText: 'Part of the site did not load. Check the connection and try again.' });
const cover = (page: Page, site: Site) => site.drag(paper(page), [55, 70], [125, 110], WIDTH);
const download = (page: Page) => page.getByRole('button', { name: 'Download PDF' });

/** What is drawn of a page. On the screen the toolbar may lie over it. */
async function drawnOn(looks: Looks, paper: Locator): Promise<Look> {
  const bytes = await paper.locator('canvas').evaluate((canvas: HTMLCanvasElement) => new Promise<Uint8Array>((resolve) => {
    canvas.toBlob(async (blob) => resolve(new Uint8Array(await blob!.arrayBuffer())));
  }));
  return looks.picture({ bytes });
}

/** Both pictures are on the page, and the name. */
async function expectWhole(looks: Looks, paper: Locator): Promise<void> {
  const look = await drawnOn(looks, paper);
  const scale = look.width / WIDTH;
  expect([92, 156, 220, 332].map((x) => look.at(x * scale, 168 * scale))).toEqual(['#ffffff', '#000000', '#ffffff', '#808080']);
  const [x, y, width, height] = [60, 70, 60, 36].map((points) => Math.round(points * scale)) as [number, number, number, number];
  expect(look.part({ x, y, width, height })).not.toLookLike('#ffffff');
}

test('a page that files of the site are missing for says so, and is drawn whole when they are here', async ({ page, site, looks }) => {
  site.expectError(/^Missing file: .*\/tool-assets\//);
  await site.open('/pdf-redact');
  const bringBack = await loseFiles(page, /\/tool-assets\//, 'the home page');
  await site.drop(contract([PICTURES], decoded()));
  await expect(note(page)).toBeVisible();
  await expect(missing(page)).toBeVisible();

  bringBack();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(note(page)).toBeHidden();
  await expect(missing(page)).toBeHidden();
  await expectWhole(looks, paper(page));
});

test('a page that somebody leaves and comes back to while a file is missing has all of its stamp in the end', async ({ page, site, looks }) => {
  site.expectError(/^Missing file: .*\/cmaps\//);
  await site.open('/pdf-redact');
  const bringBack = await loseFiles(page, /\/cmaps\//, 'the home page');
  // Red all over, with the name on it, and not packed.
  await site.drop(contract(Array<string>(8).fill(''), {
    4: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 5 0 R /Annots [40 0 R] >>',
    40: '<< /Type /Annot /Subtype /Stamp /F 4 /Rect [60 600 360 700] /AP << /N 41 0 R >> >>',
    41: stream('1 0 0 rg 0 0 300 100 re f 0 g BT /Outside 60 Tf 10 30 Td <738B4F1F> Tj ET', '/Type /XObject /Subtype /Form /BBox [0 0 300 100] /Resources << /Font << /Outside 32 0 R >> >>'),
  }));
  const unfinished = paper(page).getByText('This page cannot be shown whole yet.');
  await expect(unfinished).toBeVisible();
  await paper(page, 8).scrollIntoViewIfNeeded();
  await expect(paper(page, 8).locator('canvas')).toBeVisible();
  // For a drawing that nobody waits for any more, pdf.js reads on a little.
  await page.waitForTimeout(500);
  await paper(page).scrollIntoViewIfNeeded();
  await expect(unfinished).toBeVisible();

  bringBack();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(unfinished).toBeHidden();
  const look = await drawnOn(looks, paper(page));
  const scale = look.width / WIDTH;
  expect(look.at(340 * scale, 160 * scale)).toBeColor('#ff0000');
  const [x, y, size] = [70, 170, 60].map((points) => Math.round(points * scale)) as [number, number, number];
  expect(look.part({ x, y, width: size, height: size })).not.toLookLike('#ff0000');
});

test('a name that cannot be read for want of a file of the site is not said to be gone', async ({ page, site }) => {
  site.expectError(/^Missing file: .*\/cmaps\//);
  await site.open('/pdf-redact');
  const bringBack = await loseFiles(page, /\/cmaps\//, 'the home page');
  await site.drop(contract([PLAIN, OUTSIDE]));
  await cover(page, site);
  await download(page).click();
  // It is not over until all of the new file has been read.
  await expect(page.getByRole('button', { name: 'Download PDF' }).filter({ hasText: 'Checking…' })).toBeDisabled();
  await expect(missing(page)).toBeVisible();

  bringBack();
  await page.getByRole('button', { name: 'Try again' }).click();
  const warning = page.getByRole('alert').filter({ hasText: 'The same text is in other places too' });
  await expect(warning.getByRole('listitem')).toHaveText(['王伟Page 2']);
});

test('what waited for a file of the site is not downloaded any more once the person has left', async ({ page, site }) => {
  site.expectError(/^Missing file: .*\/cmaps\//);
  // There are boxes that have not been saved.
  page.on('dialog', (dialog) => dialog.accept());
  await site.open('/pdf-redact');
  const bringBack = await loseFiles(page, /\/cmaps\//, 'the home page');
  // Another word on the second page, or the tool would ask before it hands over the file.
  await site.drop(contract([PLAIN, OUTSIDE.replace('738B4F1F', '4E2D6587')]));
  await cover(page, site);
  await download(page).click();
  await expect(page.getByRole('button', { name: 'Download PDF' }).filter({ hasText: 'Checking…' })).toBeDisabled();
  // The only way out of a file that phones have too.
  await page.getByRole('link', { name: 'jackofsome' }).click();
  await site.follow('Redact PDF');
  await site.drop(await pdf('second.pdf', ['Letter']));
  await expect(paper(page)).toBeVisible();
  // What the file before this one has to wait for is given up with it.
  await expect(missing(page)).toBeHidden();

  bringBack();
  await cover(page, site);
  expect((await site.download(download(page))).name).toBe('second-redacted.pdf');
});

test('what the finished file waits for is given up as well once the person has left', async ({ page, site }) => {
  site.expectError(/^Missing file: .*openjpeg/);
  page.on('dialog', (dialog) => dialog.accept());
  await site.open('/pdf-redact');
  await loseFiles(page, /openjpeg/, 'the home page');
  // There is a word on the last page that is no command, and nobody has looked at it. So every page of the new file is read
  // once more, and the one before the last has a picture that takes a decoder.
  await site.drop(contract([PLAIN, ...Array<string>(6).fill(''), 'q 64 0 0 64 300 642 cm /Jpeg2000 Do Q', 'strange'], decoded()));
  await cover(page, site);
  await download(page).click();
  await expect(missing(page)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download PDF' }).filter({ hasText: 'Checking…' })).toBeDisabled();

  await page.getByRole('link', { name: 'jackofsome' }).click();
  await site.follow('Redact PDF');
  await site.drop(await pdf('second.pdf', ['Letter']));
  await expect(paper(page)).toBeVisible();
  await expect(missing(page)).toBeHidden();
});

test('once a file is open, everything can be done without a connection', async ({ page, site, context, looks }) => {
  await site.open('/pdf-redact');
  // The last page is so far down that nothing of it has been drawn by then. The box in the form is not ticked, so no page
  // shows the tick, but the new file is searched for all that it could show.
  const field = '/Type /XObject /Subtype /Form /BBox [0 0 20 20] /Resources << /Font << /ZaDb 42 0 R >> >>';
  const original = contract([PLAIN, ...Array<string>(6).fill(''), PICTURES.replace(OUTSIDE, 'BT /Plain 30 Tf 60 742 Td <4E2D6587> Tj ET')], {
    ...decoded(),
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [40 0 R] >> >>',
    6: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 7 0 R /Annots [40 0 R] >>',
    40: '<< /Type /Annot /Subtype /Widget /FT /Btn /T (Agreed) /Rect [60 500 80 520] /P 6 0 R /AS /Off /V /Off /AP << /N << /Yes 41 0 R /Off 43 0 R >> >> >>',
    41: stream('BT /ZaDb 18 Tf 2 4 Td (4) Tj ET', field),
    42: '<< /Type /Font /Subtype /Type1 /BaseFont /ZapfDingbats >>',
    43: stream('', field),
  });
  const arrives = async (name: string) => (await page.waitForResponse((response) => response.url().endsWith(name))).finished();
  const ahead = Promise.all(['openjpeg.wasm', 'jbig2.wasm', 'FoxitDingbats.pfb'].map(arrives));
  await site.drop(original);
  await ahead;
  await cover(page, site);
  await context.setOffline(true);

  await paper(page, 8).scrollIntoViewIfNeeded();
  await expect(paper(page, 8).locator('canvas')).toBeVisible();
  await expectWhole(looks, paper(page, 8));
  const saved = await site.download(download(page));
  await expect(page.getByRole('status')).toContainText('Downloaded and checked');
  expect((await readPdf(saved)).pages).toHaveLength(8);
});

test('pictures are drawn also where no WebAssembly is let through', async ({ page, site, looks, browserName }) => {
  if (browserName === 'chromium') site.expectError(/^console\.error: Failed to load resource/);
  await page.route('**/*.wasm', (route) => route.abort());
  await site.open('/pdf-redact');
  await site.drop(contract([PICTURES], decoded()));
  await expect(paper(page).locator('canvas')).toBeVisible();
  await expectWhole(looks, paper(page));
  await expect(page.getByRole('alert')).toBeHidden();
});

test('everyone can read what is said of missing files', { tag: '@accessibility' }, async ({ page, site }) => {
  site.expectError(/^Missing file: .*\/tool-assets\//);
  await site.open('/pdf-redact');
  await loseFiles(page, /\/tool-assets\//, 'the home page');
  await site.drop(contract([PICTURES], decoded()));
  await expect(note(page)).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('button', { name: 'Reload the page' })).toBeVisible();
  // The boxes are drawn on a layer above the note, so axe cannot tell what its text stands on. The notice has the same colours.
  await site.expectAccessible({ except: '.page-note' });
});
