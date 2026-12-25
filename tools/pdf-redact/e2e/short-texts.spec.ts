import { expect, rawPdf, readPdf, stream, test, type Locator, type Page, type Site } from '@jackofsome/e2e';

const WIDTH = 595;
/**
 * Every letter is a square of this size, on lines that start here and are this far apart. On a phone the corners of a box
 * reach out for the finger, and a box that is begun too close to the last one would move that instead.
 */
const [SIZE, LEFT, TOP, LINE] = [30, 60, 100, 100];

/** Two pages with these lines. The codes of the font are the letters themselves, in any writing, and it has no name for "\0". */
function contract(first: string[], second: string[]) {
  const lines = (texts: string[]) => texts.map((text, line) =>
    `BT /F1 ${SIZE} Tf ${LEFT} ${842 - TOP - line * LINE} Td <${Buffer.from(text, 'utf16le').swap16().toString('hex')}> Tj ET`);
  return rawPdf('contract.pdf', {
    1: '<< /Type /Catalog /Pages 2 0 R >>',
    2: `<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 /MediaBox [0 0 ${WIDTH} 842] /Resources << /Font << /F1 7 0 R >> >> >>`,
    3: '<< /Type /Page /Parent 2 0 R /Contents 5 0 R >>',
    4: '<< /Type /Page /Parent 2 0 R /Contents 6 0 R >>',
    5: stream(lines(first).join('\n')),
    6: stream(lines(second).join('\n')),
    7: '<< /Type /Font /Subtype /Type0 /BaseFont /Any /Encoding /Identity-H /ToUnicode /Identity-H /DescendantFonts [8 0 R] >>',
    8: '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /Any /DW 1000 /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> >>',
  });
}

/** Drags a box over the first letters of every line of the first page. */
async function cover(page: Page, site: Site, letters: number[]) {
  const paper = page.getByRole('region', { name: 'Page 1', exact: true });
  for (const [line, count] of letters.entries()) {
    const foot = TOP + line * LINE;
    await site.drag(paper, [LEFT - 5, foot - SIZE], [LEFT + count * SIZE + 5, foot + 10], WIDTH);
  }
}

/** What stands in the list under a sentence. */
const listed = (panel: Locator, sentence: string) => panel.locator(`p:has-text("${sentence}") + ul > li`);

test('a name of two or three letters and a short number are looked for like any other text', async ({ page, site, looks }) => {
  const names = ['Иво', '482', '王伟'];
  // In the last line there are only other words, with the same letters in them.
  const elsewhere = ['при Иво', 'код 482', '联系王伟先生', 'живота 14825 王小伟'];
  await site.open('/pdf-redact');
  await site.drop(contract([...names, '5'], elsewhere));
  await cover(page, site, [3, 3, 2, 1]);
  await page.getByRole('button', { name: 'Download PDF' }).click();

  const warning = page.getByRole('alert');
  await expect(listed(warning, 'there it can still be read')).toHaveText(['ИвоPage 2', '482Page 2', '王伟Page 2']);
  // Nobody would know otherwise that it may be there too.
  await expect(listed(warning, 'A single letter or digit')).toHaveText(['5']);

  await warning.getByRole('button', { name: 'Cover it there too' }).click();
  await expect(warning).toContainText('Boxes added: 3.');
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  const done = page.getByRole('status');
  await expect(listed(done, 'It is not there')).toHaveText(names);
  await expect(listed(done, 'A single letter or digit')).toHaveText(['5']);

  expect((await readPdf(saved)).pages.map(({ text }) => text)).toEqual(['', '']);
  const second = await looks.pdf(saved, { page: 2 });
  for (const [line, name] of names.entries()) {
    const place = { x: LEFT + elsewhere[line]!.indexOf(name) * SIZE, y: TOP + line * LINE - 20, width: name.length * SIZE, height: 20 };
    expect(second.part(place), name).toLookLike('#000000', { within: 0 });
  }
});

test('what could not be searched for is named, and not said to be gone', async ({ page, site }) => {
  await site.open('/pdf-redact');
  await site.drop(contract(['Иво', '5', '\0во'], ['при Ив\0 на 5 май']));
  await cover(page, site, [3, 1, 3]);
  await site.download(page.getByRole('button', { name: 'Download PDF' }));

  const done = page.getByRole('status');
  await expect(listed(done, 'It is not there')).toHaveText(['Иво']);
  await expect(done).toContainText('On page 2 the file does not say what every letter is');
  await expect(listed(done, 'A single letter or digit')).toHaveText(['5']);
  await expect(listed(done, 'does not say which letter')).toHaveText(['\ufffdво']);
});
