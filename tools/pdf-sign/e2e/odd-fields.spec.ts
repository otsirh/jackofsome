import { beInsideAnApp, expect, rawPdf, readPdf, stream, test, type TestFile } from '@jackofsome/e2e';

/** One field in one place, 200 by 20 points. */
const field = (bottom: number, kind: string, name: string, more = '') =>
  `<< /Type /Annot /Subtype /Widget /F 4 /Rect [50 ${bottom} 250 ${bottom + 20}] /FT /${kind} /T ${name} ${more} >>`;
const valuesIn = async (file: TestFile) => (await readPdf(file)).pages.flatMap(({ annotations }) => annotations.map(({ field, value }) => [field, value]));

test('odd entries in some fields do not keep a form from being saved', async ({ page, site, looks }) => {
  await site.open('/pdf-sign');
  await site.drop(rawPdf('form.pdf', {
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [4 0 R 5 0 R 6 0 R 7 0 R 8 0 R] /NeedAppearances true >> >>',
    2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    3: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Annots [4 0 R 5 0 R 6 0 R 7 0 R 8 0 R] >>',
    4: field(250, 'Tx', '(name)'),
    // In a PDF the parts of a color go up to 1, and not to 255.
    5: field(200, 'Tx', '(city)', '/DA (/Helv 12 Tf 255 0 0 rg)'),
    6: field(150, 'Tx', '(street)', '/Ff (none) /AP 5'),
    7: field(100, 'Btn', '(agreed)', '/AP 5'),
    // Nobody can see this one, or write in it. But with the flag that the form has, it is drawn anew with the others.
    8: '<< /Type /Annot /Subtype /Widget /Rect [0 0] /FT /Tx /T (hidden) /V (old) /DA (300 g) >>',
  }));
  await page.getByRole('textbox', { name: 'name' }).fill('Мария Петрова');
  await page.getByRole('textbox', { name: 'city' }).fill('Пловдив');
  await page.getByRole('textbox', { name: 'street' }).fill('Дълга 5');
  await page.getByRole('checkbox', { name: 'agreed' }).check();
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));

  expect(await valuesIn(saved)).toEqual([['name', 'Мария Петрова'], ['city', 'Пловдив'], ['street', 'Дълга 5'], ['agreed', 'Yes'], ['hidden', 'old']]);
  const look = await looks.pdf(saved);
  const inkIn = (top: number, color: string) => look.part({ x: 50, y: top, width: 200, height: 20 }).find(color, 60);
  expect(inkIn(30, '#000000')).not.toBeNull();
  expect(inkIn(80, '#ff0000')).not.toBeNull();
  expect(inkIn(130, '#000000')).not.toBeNull();
  expect(inkIn(180, '#000000')).not.toBeNull();
});

test('a form is opened although the name of a field is no text, and the new file can be read everywhere', async ({ page, site, looks }) => {
  await site.open('/pdf-sign');
  await site.drop(rawPdf('form.pdf', {
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [4 0 R 5 0 R] >> >>',
    2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    3: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Annots [4 0 R 5 0 R] /Contents 6 0 R >>',
    4: field(250, 'Tx', '(name)'),
    5: field(200, 'Tx', 'null'),
    6: stream('0 0.5 0 rg 50 50 200 100 re f'),
  }));
  await page.getByRole('textbox', { name: 'name' }).fill('Мария Петрова');
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));

  expect(await valuesIn(saved)).toContainEqual(['name', 'Мария Петрова']);
  // The reader that Firefox has, and many sites, shows nothing at all of a page with such a name.
  expect((await looks.pdf(saved)).at(150, 200)).toBeColor('#008000');
});

/** What is on the second page of this form stands in the page itself. It is no object of the file, and cannot be found again to be changed. */
const withLost = (lost: string) => rawPdf('form.pdf', {
  1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [5 0 R] >> >>',
  2: '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
  3: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Annots [5 0 R] >>',
  4: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Annots [${lost}] >>`,
  5: field(250, 'Tx', '(name)'),
});

test('a field that cannot be written is named, and all else is in the file', async ({ page, site }) => {
  site.expectError(/could not be filled in/);
  await site.open('/pdf-sign');
  await site.drop(withLost(field(250, 'Tx', '(phone)', '/V (old) /TU (Your phone)')));
  await page.getByRole('textbox', { name: 'name' }).fill('Мария Петрова');
  await page.getByRole('textbox', { name: 'Your phone' }).fill('0888 123 456');
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));

  await expect(page.getByRole('alert')).toContainText('without what you entered in these fields: Your phone (Page 2).');
  expect(await valuesIn(saved)).toEqual([['name', 'Мария Петрова'], ['phone', 'old']]);
});

test('inside another app such a file may have to wait, and what is not in it is told before anybody can send it', async ({ page, site, browserName }) => {
  test.skip(browserName === 'firefox', 'No app shows a page with the engine of Firefox');
  site.expectError(/could not be filled in/);
  const sheet = await beInsideAnApp(page);
  await page.setViewportSize({ width: 390, height: 660 });
  await site.open('/pdf-sign');
  await site.drop(withLost(field(250, 'Tx', '(phone)', '/TU (Your phone)')));
  await page.getByRole('textbox', { name: 'Your phone' }).fill('0888 123 456');
  await sheet.next('too late');
  await page.getByRole('button', { name: 'Download PDF' }).click();

  await expect(page.getByRole('alert').filter({ hasText: 'form-filled.pdf is ready.' })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('alert').filter({ hasText: 'The file was made without what you entered in these fields: Your phone (Page 2).' })).toBeInViewport({ ratio: 1 });
});

test('a long name of such a field does not make the page wider than a phone', async ({ page, site }) => {
  site.expectError(/could not be filled in/);
  // Programs that make forms give names like this one, and people see them if the field has no other.
  const name = 'topmostSubform[0].Page2[0].NumberOfTheApplicantsPassport[0]';
  await site.open('/pdf-sign');
  await site.drop(withLost(field(250, 'Tx', `(${name})`)));
  await page.getByRole('textbox', { name }).fill('123456789');
  await site.download(page.getByRole('button', { name: 'Download PDF' }));

  await expect(page.getByRole('alert')).toContainText(name);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
});

test('the radio button that is on is still on when the file is opened again', async ({ page, site, looks }) => {
  /** All three exclude each other, and the first two stand for the same. One that is on is red, and one that is off is blue. */
  const button = (left: number, value: string) =>
    `<< /Type /Annot /Subtype /Widget /F 4 /Parent 5 0 R /Rect [${left} 120 ${left + 40} 160] /AS /Off /AP << /N << /${value} 9 0 R /Off 10 0 R >> >> >>`;
  const drawing = (color: string) => stream(`${color} rg 0 0 40 40 re f`, '/Type /XObject /Subtype /Form /BBox [0 0 40 40]');
  let file: TestFile = rawPdf('form.pdf', {
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [4 0 R 5 0 R] >> >>',
    2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    3: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Annots [4 0 R 6 0 R 7 0 R 8 0 R] >>',
    4: field(250, 'Tx', '(name)'),
    5: `<< /FT /Btn /Ff ${1 << 15} /T (send) /Kids [6 0 R 7 0 R 8 0 R] >>`,
    6: button(40, 'home'),
    7: button(130, 'home'),
    8: button(220, 'office'),
    9: drawing('1 0 0'),
    10: drawing('0 0 1'),
  });
  const second = page.getByRole('radio', { name: 'send' }).nth(1);
  const change = async (what: () => Promise<void>) => {
    await what();
    await expect(second).toBeChecked();
    file = await site.download(page.getByRole('button', { name: 'Download PDF' }));
    const look = await looks.pdf(file);
    for (const [x, color] of [[60, '#0000ff'], [150, '#ff0000'], [240, '#0000ff']] as const) expect(look.at(x, 160)).toBeColor(color);
    await site.open('/pdf-sign');
    await site.drop(file);
    await expect(second).toBeChecked();
  };
  await site.open('/pdf-sign');
  await site.drop(file);
  await change(() => second.click());
  await change(() => page.getByRole('textbox', { name: 'name' }).fill('Мария Петрова'));
});
