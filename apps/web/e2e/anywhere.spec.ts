import { expect, jpeg, pdf, png, test, textFile, textOf, TOOLS, type Locator, type Page, type TestFile } from '@jackofsome/e2e';

const contract = await pdf('contract.pdf', ['Contract']);
const annex = await pdf('annex.pdf', ['Annex']);
const photo = jpeg('photo.jpg', 40, 30);
const picture = jpeg('picture.jpg', 40, 30);
const notes = textFile('notes.txt', 'Read me first');
const data = textFile('data.json', '{"a":1}');

/** The name of the site, at the top of every page: as far from the boxes as it gets. */
const beside = (page: Page) => page.getByRole('link', { name: 'jackofsome' });
const box = (page: Page) => page.locator('.dropzone, .text-pane').first();
/** There as soon as a file is open. Before that a tool is not to be left: Firefox reports a worker that it stops while it starts. */
const download = (page: Page) => page.getByRole('button', { name: /^Download/ }).first();
const LIT = /(dropzone|text-pane)-over/;

test('a file can be dropped beside the box, on the home page and in every tool', async ({ page, site }) => {
  // Nine pages, one after another. While the computer is busy with other things, that can take more than a minute in Firefox.
  test.slow();
  await site.open('/');
  await site.drop(contract, beside(page));
  await expect(page.getByRole('alert')).toContainText('What should we do with contract.pdf?');

  const files: Record<string, TestFile> = {
    annotate: photo, diff: notes, json: data, 'pdf-compress': contract, 'pdf-pages': contract, 'pdf-redact': contract, 'pdf-sign': contract, resize: photo,
  };
  expect(Object.keys(files)).toEqual(TOOLS);
  for (const [tool, file] of Object.entries(files)) {
    await site.open(`/${tool}`);
    await site.drop(file, beside(page));
    if (tool === 'diff') await expect(page.getByRole('textbox').first()).toHaveValue(textOf(file));
    else await expect(download(page), tool).toBeVisible();
  }
});

/**
 * Picks up the link at the top with the mouse. What follows are the browser's own events, in its own order, and to the page
 * they look like those of a file. A test can bring in a real one from outside only in Chromium.
 */
async function pickUp(page: Page, file: TestFile): Promise<void> {
  await page.evaluate(({ name, text }) => {
    Object.defineProperty(DataTransfer.prototype, 'types', { get: () => ['Files'] });
    Object.defineProperty(DataTransfer.prototype, 'files', { get: () => [new File([text], name)] });
  }, { name: file.name, text: textOf(file) });
  await beside(page).hover();
  await page.mouse.down();
}

/**
 * Two moves, because the first one over something new may only bring `dragenter`. A real mouse sends `dragover` all the time,
 * also when it stands still.
 */
async function carryTo(page: Page, x: number, y: number): Promise<void> {
  await page.mouse.move(x, y, { steps: 10 });
  await page.mouse.move(x + 1, y);
}

/** Keeps a list of what the box looks like from here on. */
const watch = (box: Locator) => box.evaluateHandle((element) => {
  const seen: string[] = [];
  new MutationObserver(() => seen.push(element.className)).observe(element, { attributeFilter: ['class'] });
  return seen;
});

test('the box is lit as long as a file is over the page, and does not flicker', async ({ page, site, browserName }) => {
  await site.open('/');
  const changes = await watch(box(page));
  await pickUp(page, data);
  // Over the headline, over the box with its button, and under it.
  const { x, y, width, height } = (await box(page).boundingBox())!;
  await carryTo(page, x + 20, y - 40);
  await expect(box(page)).toHaveClass(LIT);
  await carryTo(page, x + width / 2, y + height / 2);
  await carryTo(page, x + 20, y + height + 20);
  expect(await changes.jsonValue()).toEqual(['dropzone dropzone-over']);

  await page.mouse.move(x, -20, { steps: 10 });
  // In Firefox the mouse of a test does not get out of the window. There the last events are made up, as the browser would send them.
  if (browserName === 'firefox') for (const type of ['dragenter', 'dragleave']) await page.locator('html').dispatchEvent(type);
  await expect(box(page)).not.toHaveClass(LIT);

  await carryTo(page, x + 20, y - 40);
  await expect(box(page)).toHaveClass(LIT);
  await page.mouse.up();
  await expect(page).toHaveTitle('Format and check JSON · jackofsome');
});

test('of two boxes the one that would take the file is lit', async ({ page, site }) => {
  await site.open('/diff');
  const [older, newer] = [page.locator('.text-pane').first(), page.locator('.text-pane').last()];
  const changes = [await watch(older), await watch(newer)];
  await pickUp(page, notes);
  // Over the corner of the older one, that one is nearer, whether they stand side by side or one above the other.
  const { x, y } = (await older.boundingBox())!;
  await carryTo(page, x + 5, y - 5);
  await expect(older).toHaveClass(LIT);
  for (const pane of [older, newer]) {
    const { x, y, width, height } = (await pane.boundingBox())!;
    await carryTo(page, x + width / 2, y + height / 2);
    await expect(pane).toHaveClass(LIT);
  }
  expect(await changes[0]!.jsonValue()).toEqual(['text-pane text-pane-over', 'text-pane']);
  expect(await changes[1]!.jsonValue()).toEqual(['text-pane text-pane-over']);
  await page.mouse.up();
  await expect(newer.getByRole('textbox')).toHaveValue(textOf(notes));
});

test('where files are added, all of them are taken from anywhere on the page, dropped as well as pasted', async ({ page, site }) => {
  await site.open('/');
  await site.paste([photo, contract]);
  await expect(page).toHaveTitle('Organize PDF pages · jackofsome');
  await expect(page.getByRole('listitem')).toHaveCount(2);

  for (const [tool, files] of Object.entries({ 'pdf-compress': [contract, annex], 'pdf-pages': [photo, picture], resize: [photo, picture] })) {
    await site.open(`/${tool}`);
    await site.paste(files);
    await expect(page.getByRole('listitem'), tool).toHaveCount(2);
    // The same with work on the page.
    await site.paste(files);
    await expect(page.getByRole('listitem'), tool).toHaveCount(4);
    await site.drop(files, beside(page));
    await expect(page.getByRole('listitem'), tool).toHaveCount(6);
  }
});

const expectOnly = (page: Page, { name }: TestFile) =>
  expect(page.getByRole('alert')).toHaveText(`Only one file at a time can be opened here. Everything but ${name} was left out.`);

test('a tool for one file says which of several it took', async ({ page, site }) => {
  await site.open('/json');
  await site.drop([data, notes], box(page));
  await expectOnly(page, data);

  await site.open('/pdf-sign');
  await site.drop([annex, contract]);
  await expectOnly(page, annex);

  await site.open('/annotate');
  await site.drop([photo, picture]);
  await expectOnly(page, photo);
  // The same with one open.
  await expect(download(page)).toBeVisible();
  await site.paste([picture, photo]);
  await expectOnly(page, picture);
  // It is said until a file comes alone, by whatever way.
  await page.getByRole('button', { name: 'Another image' }).click();
  await site.pick(photo, page.getByRole('button', { name: 'Choose an image' }));
  await expect(download(page)).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('a file that comes while the tool is still on its way is for the tool as well', async ({ page, site }) => {
  /** Drops a photo on the home page and chooses a tool, whose code takes until `letThrough`. */
  const choose = async (name: string, code: string) => {
    let letThrough = () => {};
    const gate = new Promise<void>((resolve) => (letThrough = resolve));
    await page.route(`**/assets/${code}-*.js`, async (route) => {
      await gate;
      await route.continue();
    });
    await site.open('/');
    await site.drop(photo);
    await page.getByRole('button', { name }).click();
    await expect(page.getByText('Loading…')).toBeVisible();
    return letThrough;
  };
  const openImage = await choose('Mark up an image', 'AnnotateTool');
  await site.drop([picture, photo], beside(page));
  await expectOnly(page, picture);
  openImage();
  expect((await site.download(download(page))).name).toBe('picture-marked.jpg');

  // Where files are added, it does not take the place of the one before it.
  const openImages = await choose('Resize and convert images', 'ResizeTool');
  await site.paste(picture);
  openImages();
  await expect(page.getByRole('listitem')).toContainText(['photo.jpg', 'picture.jpg']);
});

test('a file dropped far down the page brings the answer into view', async ({ page, site }) => {
  await page.setViewportSize({ width: 900, height: 500 });
  await site.open('/');
  const last = page.getByRole('main').getByRole('listitem').last();
  await last.scrollIntoViewIfNeeded();
  await expect(box(page)).not.toBeInViewport();
  await site.drop(contract, last);
  await expect(page.getByRole('alert').getByRole('button').last()).toBeInViewport({ ratio: 1 });
});

test('what nothing on the page takes does not take the place of the page', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(contract);
  await expect(download(page)).toBeVisible();
  // A browser opens whatever is dropped, unless the page takes both of these events away from it.
  const taken = await page.evaluateHandle(() => {
    const taken: string[] = [];
    for (const type of ['dragover', 'drop']) window.addEventListener(type, (event) => event.defaultPrevented && taken.push(type));
    return taken;
  });
  const file = { files: { name: annex.name, mimeType: 'application/pdf', buffer: Buffer.from(annex.bytes) } };
  const link = { data: { 'text/uri-list': 'https://jackofsome.example/' } };
  for (const dropped of [file, link]) {
    for (const place of [beside(page), page.getByRole('region', { name: 'Page 1', exact: true })]) await place.drop(dropped);
  }
  expect(await taken.jsonValue()).toEqual(Array.from({ length: 4 }, () => ['dragover', 'drop']).flat());
  await expect(download(page)).toBeVisible();

  // A text field takes a link by itself.
  await site.open('/json');
  await expect(page.getByRole('textbox').drop(link)).rejects.toThrow('did not accept');
});

test('a file that was copied together with its name is meant, and not the name', async ({ page, site }) => {
  await site.open('/pdf-compress');
  await site.drop(contract);
  const limit = page.getByRole('textbox', { name: 'File up to' });
  await expect(limit).toBeFocused();
  // On a Mac the й in the name of a file is often written as two characters.
  const name = 'Районен съд.pdf';
  await site.paste({ ...annex, name: name.normalize('NFD') }, { text: name });
  await expect(page.getByText(name.normalize('NFD'), { exact: true })).toBeVisible();
  // Text copied from Word comes with a picture of itself.
  await site.paste(picture, { text: '2 MB', target: limit, ignored: true });
});

test('a picture that was copied in two formats is one picture', async ({ page, site }) => {
  await site.open('/resize');
  await site.paste([{ ...photo, name: 'image.jpeg' }, png('image.png', 40, 30)]);
  await expect(page.getByRole('listitem')).toHaveCount(1);
});

test('two pictures that were copied from a folder are two, whatever they are called', async ({ page, site }) => {
  await site.open('/resize');
  await site.paste([{ ...photo, name: 'image.jpeg' }, png('image.png', 40, 30)], { savedAt: Date.parse('2026-11-05') });
  await expect(page.getByRole('listitem')).toHaveCount(2);
});
