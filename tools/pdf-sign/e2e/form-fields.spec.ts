import { expect, rawPdf, stream, test, type Locator } from '@jackofsome/e2e';

test('a field that is filled in keeps its frame', async ({ page, site, looks }) => {
  /** Each field brings a drawing of how it looks while it is empty. It is wide, so that its right end stays that way. */
  const field = (bottom: number, name: string, kind: string, drawing: string) =>
    `<< /Type /Annot /Subtype /Widget /F 4 /T (${name}) /Rect [50 ${bottom} 250 ${bottom + 20}] /MK << /BC [0 0 0.8] >> ${kind} /AP << /N ${drawing} >> >>`;
  const empty = (frame: string) => stream(`0 0 0.8 RG ${frame} S`, '/Type /XObject /Subtype /Form /BBox [0 0 200 20]');
  const form = rawPdf('form.pdf', {
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [4 0 R 5 0 R 6 0 R] /DA (/Helv 12 Tf 0 g) >> >>',
    2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    3: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Annots [4 0 R 5 0 R 6 0 R] >>',
    4: field(150, 'name', '/FT /Tx', '7 0 R'),
    5: field(100, 'date', '/FT /Tx /BS << /W 2 /S /U >>', '8 0 R'),
    6: field(50, 'agreed', '/FT /Btn', '<< /Off 7 0 R >>'),
    7: empty('0.5 0.5 199 19 re'),
    8: empty('2 w 0 1 m 200 1 l'),
  });
  await site.open('/pdf-sign');
  await site.drop(form);
  await page.getByRole('textbox', { name: 'name' }).fill('Мария Петрова');
  await page.getByRole('textbox', { name: 'date' }).fill('25.12.2026');
  await page.getByRole('checkbox', { name: 'agreed' }).check();
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));

  const [before, after] = [await looks.pdf(form), await looks.pdf(saved)];
  const rightEnds = { x: 165, y: 0, width: 135, height: 200 };
  expect(after.part(rightEnds)).toLookLike(before.part(rightEnds));
  // And each has something in it now.
  for (const top of [30, 80, 130]) expect(after.part({ x: 50, y: top, width: 115, height: 20 }).find('#000000', 60)).not.toBeNull();
});

test('radio buttons of the same value are on together where the form says so, and only there', async ({ page, site, looks }) => {
  const RADIO = 1 << 15;
  const IN_UNISON = 1 << 25;
  /** In both groups the last button stands for the same as the first. One that is on is red, and one that is off is blue. */
  const button = (group: number, left: number, bottom: number, value: string) =>
    `<< /Type /Annot /Subtype /Widget /F 4 /Parent ${group} 0 R /Rect [${left} ${bottom} ${left + 40} ${bottom + 40}] /AS /Off /AP << /N << /${value} 12 0 R /Off 13 0 R >> >> >>`;
  const drawing = (color: string) => stream(`${color} rg 0 0 40 40 re f`, '/Type /XObject /Subtype /Form /BBox [0 0 40 40]');
  await site.open('/pdf-sign');
  await site.drop(rawPdf('form.pdf', {
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [4 0 R 8 0 R] >> >>',
    2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    3: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Annots [5 0 R 6 0 R 7 0 R 9 0 R 10 0 R 11 0 R] >>',
    4: `<< /FT /Btn /Ff ${RADIO | IN_UNISON} /T (together) /Kids [5 0 R 6 0 R 7 0 R] >>`,
    5: button(4, 40, 120, 'home'),
    6: button(4, 130, 120, 'office'),
    7: button(4, 220, 120, 'home'),
    8: `<< /FT /Btn /Ff ${RADIO} /T (apart) /Kids [9 0 R 10 0 R 11 0 R] >>`,
    9: button(8, 40, 40, 'home'),
    10: button(8, 130, 40, 'office'),
    11: button(8, 220, 40, 'home'),
    12: drawing('1 0 0'),
    13: drawing('0 0 1'),
  }));

  /** Presses the same button in both groups. After that the screen and the file have to agree on which are on. */
  const press = async (index: number, groups: Record<string, boolean[]>) => {
    for (const name of Object.keys(groups)) await page.getByRole('radio', { name }).nth(index).click();
    for (const [name, on] of Object.entries(groups)) {
      for (const [column, checked] of on.entries()) await expect(page.getByRole('radio', { name }).nth(column)).toBeChecked({ checked });
    }
    const look = await looks.pdf(await site.download(page.getByRole('button', { name: 'Download PDF' })));
    for (const [row, on] of Object.values(groups).entries()) {
      for (const [column, checked] of on.entries()) expect(look.at(60 + 90 * column, 60 + 80 * row)).toBeColor(checked ? '#ff0000' : '#0000ff');
    }
  };
  await press(2, { together: [true, false, true], apart: [false, false, true] });
  // In the first group this one is on already, and a press on it puts both out.
  await press(0, { together: [false, false, false], apart: [true, false, false] });
});

test('a full field of cells shows every character while the cursor is still in it', async ({ page, site, looks }) => {
  const COMB = 1 << 24;
  await site.open('/pdf-sign');
  await site.drop(rawPdf('form.pdf', {
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [4 0 R 5 0 R] /DA (/Helv 12 Tf 0 g) >> >>',
    2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    3: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 200] /Annots [4 0 R 5 0 R] >>',
    4: `<< /Type /Annot /Subtype /Widget /F 4 /FT /Tx /Ff ${COMB} /MaxLen 10 /T (number) /Rect [50 100 250 120] >>`,
    5: `<< /Type /Annot /Subtype /Widget /F 4 /FT /Tx /Ff ${COMB} /MaxLen 10 /T (longer) /V (80010145098001) /Rect [50 60 250 80] >>`,
  }));
  const field = page.getByRole('textbox', { name: 'number' });
  await field.click();
  await page.keyboard.type('8001014509');
  // The browser would only have moved it when it draws the next frame.
  await page.waitForTimeout(200);
  /** Without its frame, which says that the field is in use. */
  const inside = async () => {
    const look = await looks.screen(field);
    return look.part({ x: 2, y: 2, width: look.width - 4, height: look.height - 4 });
  };
  const inUse = await inside();
  await field.blur();
  // On many screens letters have coloured edges, and Chromium leaves those out for what lies over the cursor. A letter that is gone
  // or stands somewhere else makes more of a difference.
  expect(inUse).toLookLike(await inside(), { within: 120 });
  expect(inUse.part({ x: 0, y: 0, width: Math.floor(inUse.width / 10), height: inUse.height }).find('#000000', 90)).not.toBeNull();

  // This one came with more letters than it has cells. There the place where the person writes has to be seen, as in any other field.
  const longer = page.getByRole('textbox', { name: 'longer' });
  await longer.evaluate((input: HTMLInputElement) => {
    input.focus();
    input.setSelectionRange(14, 14);
  });
  // Safari does not go to a cursor that a test has put there, but it follows the keys.
  for (const key of ['ArrowLeft', 'ArrowRight']) await page.keyboard.press(key);
  await expect.poll(() => longer.evaluate((input) => input.scrollLeft)).toBeGreaterThan(10);
});

test('a list is as large as its field, and shows what is chosen however small that is', async ({ page, site, looks }) => {
  const [READ_ONLY, COMBO] = [1, 1 << 17];
  const field = (bottom: number, width: number, name: string, kind: string) =>
    `<< /Type /Annot /Subtype /Widget /F 4 /T (${name}) /Rect [50 ${bottom} ${50 + width} ${bottom + 10}] ${kind} >>`;
  const list = (flags: number) => `/FT /Ch /Ff ${flags} /Opt [(11) (12)] /V (12)`;
  await site.open('/pdf-sign');
  await site.drop(rawPdf('form.pdf', {
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [4 0 R 5 0 R 6 0 R 7 0 R] /DA (/Helv 7 Tf 0 g) >> >>',
    2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    3: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Annots [4 0 R 5 0 R 6 0 R 7 0 R] >>',
    4: field(150, 100, 'month', list(COMBO)),
    5: field(136, 100, 'street', '/FT /Tx'),
    6: field(100, 30, 'narrow', list(COMBO)),
    7: field(60, 100, 'given', list(COMBO | READ_ONLY)),
  }));
  const { height } = (await page.getByRole('textbox', { name: 'street' }).boundingBox())!;
  /** Whether something dark is in the left and in the right half of a list. */
  const halves = async (name: string) => {
    const box = page.getByRole('combobox', { name });
    expect(await box.boundingBox()).toBeNear({ height }, 0.5);
    const look = await looks.screen(box);
    const half = Math.floor(look.width / 2);
    return [0, look.width - half].map((x) => look.part({ x, y: 0, width: half, height: look.height }).find('#000000', 170) !== null);
  };
  // On the right is the arrow, which says that something else can be chosen.
  expect(await halves('month')).toEqual([true, true]);
  expect(await halves('narrow')).toEqual([true, true]);
  expect(await halves('given')).toEqual([true, false]);
  await page.getByRole('combobox', { name: 'narrow' }).selectOption('11');
  await expect(page.getByRole('combobox', { name: 'narrow' })).toHaveValue('11');
});

// On a phone the page is as wide as the window. What sticks out of it could not be read, and the pages would slide from side to side.
test('what stands on a field for a signature ends where the page does, in every language', async ({ page, site }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await site.open('/pdf-sign');
  await site.drop(rawPdf('contract.pdf', {
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [4 0 R 5 0 R] >> >>',
    2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    3: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Annots [4 0 R 5 0 R] >>',
    4: '<< /Type /Annot /Subtype /Widget /F 4 /FT /Sig /T (seller) /Rect [50 700 100 740] >>',
    5: '<< /Type /Annot /Subtype /Widget /F 4 /FT /Sig /T (buyer) /Rect [540 700 590 740] >>',
  }));
  const [seller, buyer] = [page.getByTitle('seller'), page.getByTitle('buyer')];
  const box = async (thing: Locator) => (await thing.boundingBox())!;
  const sheet = await box(page.getByRole('region'));
  for (const lang of await site.languages()) {
    await site.chooseLanguage(lang);
    const said = await box(buyer.locator('span'));
    expect(said.x + said.width, `${lang}: where it ends`).toBeLessThanOrEqual(sheet.x + sheet.width + 0.5);
    // Where there is room, it stands in the corner of its field.
    expect((await box(seller.locator('span'))).x, `${lang}: where the other one begins`).toBeCloseTo((await box(seller)).x, 0);
    expect(await page.getByRole('region').evaluate(({ parentElement: pages }) => pages!.scrollWidth - pages!.clientWidth), `${lang}: how far the pages slide`).toBe(0);
  }
});
