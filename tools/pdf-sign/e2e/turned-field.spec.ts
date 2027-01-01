import { expect, rawPages, rawPdf, readPdf, test, type Box, type Page, type TestFile } from '@jackofsome/e2e';
import { linesInFile, linesOnScreen, type Part, type Row } from './lines.ts';

// A form can turn its fields, and a page can be turned too. What is written in a field reads the way both together say, and that
// is how it has to be seen while somebody writes.

const SIZE = 300;
/** How long a field is the way it is read, in points. */
const LONG = 110;
/** What there can be written into, and how high it is. Each text has letters at its start, and then only a line under them. */
const KINDS = {
  line: { high: 20, says: '/FT /Tx', text: 'Ivan ____' },
  lines: { high: 34, says: `/FT /Tx /Ff ${1 << 12}`, text: 'Ivan ____\nOk' },
  cells: { high: 20, says: `/FT /Tx /Ff ${1 << 24} /MaxLen 11`, text: 'Iv____' },
  open: { high: 20, says: `/FT /Ch /Ff ${(1 << 17) | (1 << 18)} /Opt [(One) (Two)]`, text: 'Ivan ____' },
  menu: { high: 20, says: `/FT /Ch /Ff ${1 << 17} /Opt [(One) (Ivan ____)]`, text: 'Ivan ____' },
};
type Kind = keyof typeof KINDS;
const ALL = Object.keys(KINDS) as Kind[];
const TURNS = [0, 90, 180, 270];

/** A square page that is turned clockwise, with all of these fields in each turn that a field can have. Those go against the clock. */
function form(rotate: number, kinds: Kind[]): TestFile {
  const fields = TURNS.flatMap((turn) => {
    const isOnSide = turn % 180 !== 0;
    let [x, y] = { 0: [10, 10], 90: [130, 10], 180: [10, 160], 270: [130, 160] }[turn] as [number, number];
    return kinds.map((kind) => {
      const { high, says } = KINDS[kind];
      const [width, height] = isOnSide ? [high, LONG] : [LONG, high];
      const field = `<< /Type /Annot /Subtype /Widget /F 4 /T (${kind} ${turn}) ${says} /Rect [${x} ${y} ${x + width} ${y + height}] /MK << /R ${turn} >> >>`;
      if (isOnSide) x += high + 4;
      else y += high + 4;
      return field;
    });
  });
  const ids = fields.map((_, index) => 10 + index);
  const all = ids.map((id) => `${id} 0 R`).join(' ');
  return rawPdf('form.pdf', {
    1: `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [${all}] /DA (/Helv 12 Tf 0 g) >> >>`,
    2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    3: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${SIZE} ${SIZE}] /Rotate ${rotate} /Annots [${all}] >>`,
    ...Object.fromEntries(ids.map((id, index) => [id, fields[index]!])),
  });
}

/** Where a place in a field is seen: so far along what is written there, and so far down from its top. `turn` is how it is seen, clockwise. */
function spot({ x, y, width, height }: Box, turn: number, along: number, down: number): [x: number, y: number] {
  if (turn === 0) return [x + along, y + down];
  if (turn === 90) return [x + width - down, y + along];
  if (turn === 180) return [x + width - along, y + height - down];
  return [x + down, y + height - along];
}

/** The same for all that is written from one point to another. */
function part(field: Box, turn: number, high: number, from: number, to: number): Box {
  const [[a, b], [c, d]] = [spot(field, turn, from, 0), spot(field, turn, to, high)];
  return { x: Math.min(a, c), y: Math.min(b, d), width: Math.abs(c - a), height: Math.abs(d - b) };
}

/** What all of these lines of letters take up. On its side a line is one letter below the other. */
function around(rows: Row[]): Box {
  const [left, top] = [Math.min(...rows.map(({ left }) => left)), rows[0]?.top ?? NaN];
  return { x: left, y: top, width: Math.max(...rows.map(({ right }) => right)) - left, height: (rows.at(-1)?.bottom ?? NaN) - top };
}

const field = (page: Page, name: string) => page.locator(`[title="${name}"]`).first();
/** Where the cursor is, or what is selected. */
const selection = (page: Page, name: string) => field(page, name).evaluate((box: HTMLInputElement) => [box.selectionStart, box.selectionEnd]);
const placesIn = async (file: TestFile) => new Map((await readPdf(file)).pages[0]!.annotations.map((place) => [place.field, place]));

for (const rotate of [0, 90]) {
  test(`on a page that is turned by ${rotate}, what goes into a field is seen as it will stand in the file, whichever way the field is turned`, async ({ page, site, looks }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await site.open('/pdf-sign');
    await site.drop(form(rotate, ALL));
    const names = TURNS.flatMap((turn) => ALL.map((kind) => ({ kind, turn, name: `${kind} ${turn}` })));
    for (const { kind, name } of names) {
      if (kind === 'menu') await field(page, name).selectOption(KINDS[kind].text);
      else await field(page, name).fill(KINDS[kind].text);
    }
    await page.getByRole('button', { name: 'Select', exact: true }).focus();
    await page.mouse.move(1, 1);
    const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
    const places = await placesIn(saved);

    const parts = names.flatMap(({ kind, turn, name }): Part[] => {
      // Where the letters end and the line under them begins. Lists have their arrow at the end.
      const middle = kind === 'cells' ? 20 : 27;
      const box = (from: number, to: number) => part(places.get(name)!, (rotate - turn + 360) % 360, KINDS[kind].high, from, to);
      return [{ name: `The letters in “${name}”`, box: box(0, middle) }, { name: `The line in “${name}”`, box: box(middle, 70) }];
    });
    const [onScreen, inFile] = [await linesOnScreen(page, looks, parts, SIZE), await linesInFile(looks, saved, parts)];
    for (const [index, { name }] of parts.entries()) {
      // What is chosen in a list stands where the browser puts it.
      expect.soft(around(onScreen[index]!), name).toBeNear(around(inFile[index]!), name.includes('menu') ? 4 : 1.2);
    }
  });
}

test('a field whose letters run across it is no larger than it was once something is written there', async ({ page, site, looks }) => {
  // On a page that lies on its side, with a field that does not say that it goes along.
  await site.open('/pdf-sign');
  await site.drop(rawPdf('form.pdf', {
    ...rawPages([''], '/Rotate 90 /Annots [6 0 R]'),
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [6 0 R] >> >>',
    6: '<< /Type /Annot /Subtype /Widget /FT /Tx /T (name) /Rect [100 50 120 250] /F 4 /DA (/F1 12 Tf 0 g) >>',
  }));
  const name = page.getByRole('textbox', { name: 'name' });
  const before = (await name.boundingBox())!;
  await name.fill('Iv');
  expect(await name.boundingBox()).toBeNear(before);
  const parts = [{ name: 'name', box: { x: 50, y: 100, width: 200, height: 20 } }];
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  const [[onScreen], [inFile]] = [await linesOnScreen(page, looks, parts, 842), await linesInFile(looks, saved, parts)];
  expect(around(onScreen!)).toBeNear(around(inFile!), 1.2);
});

test('the mouse and the keyboard find the letters of a turned field where they are seen', async ({ page, site }) => {
  const file = form(0, ['line', 'lines', 'cells']);
  await site.open('/pdf-sign');
  await site.drop(file);
  const places = await placesIn(file);
  for (const [kind, turn] of [['line', 90], ['line', 180], ['line', 270], ['lines', 90], ['cells', 270]] as const) {
    const name = `${kind} ${turn}`;
    await field(page, name).fill('Ivan Petrov');
    /** In the middle of the first line. */
    const at = (along: number) => spot(places.get(name)!, 360 - turn, along, kind === 'lines' ? 9 : 10);
    const sheet = page.getByRole('region', { name: 'Page 1', exact: true });
    // Before the second word.
    const second = kind === 'cells' ? 51 : 28.5;
    await site.clickAt(sheet, at(second), SIZE);
    expect.soft(await selection(page, name), `The cursor in “${name}”`).toEqual([5, 5]);
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Backspace');
    await expect.soft(field(page, name)).toHaveValue('Iva Petrov');
    await page.keyboard.type('n');
    await site.drag(sheet, at(second), at(1), SIZE);
    expect.soft(await selection(page, name), `What is selected in “${name}”`).toEqual([0, 5]);
  }
});

test('what is only pressed stays upright in a turned field', async ({ page, site }) => {
  const file = rawPdf('form.pdf', {
    ...rawPages([''], '/Rotate 90 /Annots [6 0 R 7 0 R]'),
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [6 0 R 7 0 R] >> >>',
    6: '<< /Type /Annot /Subtype /Widget /FT /Sig /T (signature) /Rect [100 50 140 250] /F 4 >>',
    7: '<< /Type /Annot /Subtype /Widget /FT /Btn /T (agreed) /Rect [200 50 240 110] /F 4 >>',
  });
  await site.open('/pdf-sign');
  await site.drop(file);
  const sheet = (await page.getByRole('region', { name: 'Page 1', exact: true }).boundingBox())!;
  const places = await placesIn(file);
  const scale = sheet.width / 842;
  for (const [name, box] of [['signature', page.getByRole('button', { name: 'Sign here: signature' })], ['agreed', page.getByRole('checkbox', { name: 'agreed' })]] as const) {
    const { x, y, width, height } = places.get(name)!;
    expect(await box.boundingBox(), name).toBeNear({ x: sheet.x + x * scale, y: sheet.y + y * scale, width: width * scale, height: height * scale });
  }
  const { width, height } = (await page.getByText('Sign here', { exact: true }).boundingBox())!;
  expect(width, 'How wide “Sign here” is, beside how high').toBeGreaterThan(2 * height);
});

/** A form on a sheet that lies on its side. Both the page and the field on it say that they are turned by -90, which is as good as 270. */
const sideways = rawPdf('form.pdf', {
  ...rawPages([''], '/Rotate -90 /Annots [6 0 R]'),
  1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [6 0 R] >> >>',
  6: '<< /Type /Annot /Subtype /Widget /FT /Tx /T (name) /Rect [100 300 130 600] /F 4 /DA (/F1 14 Tf 0 g) /MK << /R -90 >> >>',
});

test('what is typed into a field turned by less than zero reads along it', async ({ page, site, looks }) => {
  await site.open('/pdf-sign');
  await site.drop(sideways);
  await page.getByRole('textbox', { name: 'name' }).fill('Maria Petrova');
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));

  const [field] = (await readPdf(saved)).pages[0]!.annotations;
  expect(field).toMatchObject({ value: 'Maria Petrova', width: 300, height: 30 });
  // From where the field starts, on one line in the middle of it.
  expect((await looks.pdf(saved)).part(field!).find('#000000', 100)).toBeNear({ x: 2, y: 10, width: 86, height: 10 }, 3);
});
