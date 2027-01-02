import { expect, pdf, png, rawPages, rawPdf, readPdf, stream, test, type Page, type Site } from '@jackofsome/e2e';

// Readers draw the fields of a form and the notes over the page, and so over all that is added to it as well. On the screen it
// is the other way round, so what is put on a field has to be seen in the file, too.

const WIDTH = 595;
const INK = '#1c3296';
/** In points, from the top left corner of the page. */
const FIELD = { x: 60, y: 300, width: 300, height: 60 };

const sheet = (page: Page) => page.getByRole('region', { name: 'Page 1', exact: true });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

/** Where something is on the page of the screen, in points. */
async function placeOf(page: Page, name: string) {
  const [box, paper] = [(await page.getByRole('application', { name, exact: true }).boundingBox())!, (await sheet(page).boundingBox())!];
  const scale = paper.width / WIDTH;
  return { x: (box.x - paper.x) / scale, y: (box.y - paper.y) / scale, width: box.width / scale, height: box.height / scale };
}

/** Takes something by its middle and puts its middle there. */
async function take(page: Page, site: Site, name: string, [x, y]: [x: number, y: number]): Promise<void> {
  const from = await placeOf(page, name);
  await site.drag(sheet(page), [from.x + from.width / 2, from.y + from.height / 2], [x, y], WIDTH);
}

test('a signature on a field is seen in the file as on the screen, and so is what was typed there', async ({ page, site, looks }) => {
  // pdf-lib makes every field white, and says so nowhere. The forms of many sites are made with it.
  const form = await pdf('contract.pdf', [{
    text: [{ text: 'Buyer', x: FIELD.x, y: FIELD.y - 10 }],
    draw: (paper, { doc, font }) =>
      doc.getForm().createTextField('buyer').addToPage(paper, { ...FIELD, y: 842 - FIELD.y - FIELD.height, font }),
  }]);
  const picture = Buffer.from(png('signature.png', 300, 100, INK).bytes).toString('base64');
  const kept = JSON.stringify({ src: `data:image/png;base64,${picture}`, width: 300, height: 100 });
  await site.open('/pdf-sign', { storage: { 'jackofsome:pdf-sign:signature': kept } });
  await site.drop(form);
  await sheet(page).getByRole('textbox').fill('Maria');
  await button(page, 'Signature').click();
  // Over the right edge of the field, so that some of it is on the page beside.
  await take(page, site, 'Signature', [FIELD.x + FIELD.width - 20, FIELD.y + FIELD.height / 2]);
  await page.keyboard.press('Escape');

  const { x, y, width, height } = await placeOf(page, 'Signature');
  const onScreen = await looks.screen(sheet(page));
  const scale = onScreen.width / WIDTH;
  expect(onScreen.find(INK)).toBeNear({ x: x * scale, y: y * scale, width: width * scale, height: height * scale }, 3);

  const saved = await site.download(button(page, 'Download PDF'));
  const inFile = await looks.pdf(saved);
  expect(inFile.find(INK)).toBeNear({ x, y, width, height }, 2);
  // The letters are at the left end of the field, and everything else of it is as it was.
  const letters = { x: FIELD.x + 3, y: FIELD.y + 3, width: 60, height: FIELD.height - 6 };
  expect(inFile.part(letters)).not.toLookLike('#ffffff');
  const top = { x: 0, y: 0, width: WIDTH, height: FIELD.y };
  expect(inFile.part(top)).toLookLike((await looks.pdf(form)).part(top));

  // Whoever gets the file can still fill it in, and the signature stays.
  await site.open('/pdf-sign');
  await site.drop(saved);
  await expect(sheet(page).getByRole('textbox')).toHaveValue('Maria');
  await sheet(page).getByRole('textbox').fill('Ana');
  const again = await site.download(button(page, 'Download PDF'));
  expect((await readPdf(again)).pages[0]!.annotations).toEqual([expect.objectContaining({ field: 'buyer', value: 'Ana' })]);
  expect((await looks.pdf(again)).find(INK)).toBeNear({ x, y, width, height }, 2);
});

test('whoever writes on a stamp that is not always there is asked first, and can put it elsewhere', async ({ page, site, looks }) => {
  site.expectError(/may not be seen on page 1/);
  await site.open('/pdf-sign');
  await site.drop(rawPdf('contract.pdf', {
    ...rawPages(['Contract'], '/Annots [8 0 R]'),
    8: '<< /Type /Annot /Subtype /Stamp /F 4 /OC 10 0 R /Rect [60 482 360 542] /AP << /N 9 0 R >> >>',
    9: stream('1 1 .6 rg 0 0 300 60 re f', '/BBox [0 0 300 60]'),
    10: '<< /Type /OCG /Name (Draft) >>',
  }));
  await button(page, 'Text').click();
  await site.clickAt(sheet(page), [100, 330], WIDTH);
  await page.keyboard.type('Signed');
  await page.keyboard.press('Escape');
  await button(page, 'Download PDF').click();
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('Some programs may not show what you added on page 1.');
  const anyway = await site.download(alert.getByRole('button', { name: 'Download anyway' }));
  expect((await readPdf(anyway)).pages[0]!.text).toContain('Signed');

  await take(page, site, 'Signed', [150, 500]);
  const { x, y, width, height } = await placeOf(page, 'Signed');
  const saved = await site.download(button(page, 'Download PDF'));
  await expect(alert).toBeHidden();
  expect((await looks.pdf(saved)).part({ x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) })).not.toLookLike('#ffffff');
});
