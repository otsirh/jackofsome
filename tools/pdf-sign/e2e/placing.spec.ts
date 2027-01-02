import { expect, pdf, png, readPdf, test, type Box, type Locator, type Looks, type Page, type Place, type Site, type TestFile } from '@jackofsome/e2e';

// What is placed on a page stays whole on it, and can be taken to another. The file ends where the page does, so
// whatever went past the edge would be missing from it, and nobody would be told.

/** How wide the two pages of the contract are as a person sees them, in points: an A4, and under it one on its side. */
const WIDTHS = { 1: 595, 2: 842 };
type PageNumber = keyof typeof WIDTHS;

/** The signature is a box full of this colour, so its edges can be found. */
const BLUE = '#1c3296';
/** From the top of a line to the foot of its letters, in points, in the size that a text starts with. */
const FOOT = 11.4;

/** A place in the window. */
type Point = { x: number; y: number };

const paper = (page: Page, number: PageNumber) => page.getByRole('region', { name: `Page ${number}`, exact: true });

/** Opens a contract of two empty pages, as a person who has signed here before, and goes to where the first one ends. */
async function openContract(page: Page, site: Site): Promise<void> {
  const src = `data:image/png;base64,${Buffer.from(png('signature.png', 100, 40, BLUE).bytes).toString('base64')}`;
  await site.open('/pdf-sign', { storage: { 'jackofsome:pdf-sign:signature': JSON.stringify({ src, width: 100, height: 40 }) } });
  await site.drop(await pdf('contract.pdf', [{}, { rotate: 90 }]));
  // A signature goes in the middle of the window. There it is still page 1.
  await paper(page, 2).evaluate((element) => {
    element.scrollIntoView();
    scrollBy(0, (-innerHeight * 2) / 3);
  });
}

async function sign(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: 'Signature', exact: true }).click();
  return page.getByRole('application', { name: 'Signature' });
}

/** Clicks on page 1, at a place in points, and types there. Until Escape, more can be typed. */
async function startText(page: Page, site: Site, place: Place, text: string): Promise<void> {
  await page.getByRole('button', { name: 'Text' }).click();
  await site.clickAt(paper(page, 1), place, WIDTHS[1]);
  await page.keyboard.type(text);
}

async function write(page: Page, site: Site, place: Place, text: string): Promise<Locator> {
  await startText(page, site, place, text);
  await page.keyboard.press('Escape');
  return page.getByRole('application', { name: text });
}

/** How large something is, and how far each of its sides is from the same side of the page. Past the edge, that is less than 0. */
const measure = (box: Box, sheet: Box, scale: number) => ({
  left: (box.x - sheet.x) / scale,
  top: (box.y - sheet.y) / scale,
  right: (sheet.x + sheet.width - box.x - box.width) / scale,
  bottom: (sheet.y + sheet.height - box.y - box.height) / scale,
  width: box.width / scale,
  height: box.height / scale,
});

/** Where something is on a page of the screen, in points. */
async function onScreen(page: Page, number: PageNumber, thing: Locator) {
  const [box, sheet] = [(await thing.boundingBox())!, (await paper(page, number).boundingBox())!];
  return measure(box, sheet, sheet.width / WIDTHS[number]);
}

/** How far something is from the nearest edge of its page, in points. */
async function toEdge(page: Page, number: PageNumber, thing: Locator): Promise<number> {
  const { left, top, right, bottom } = await onScreen(page, number, thing);
  return Math.min(left, top, right, bottom);
}

/** Where the signature is on a page of the file, in points, or null if it is not there. */
async function inFile(looks: Looks, file: TestFile, number: PageNumber) {
  const look = await looks.pdf(file, { page: number, scale: 2 });
  const box = look.find(BLUE);
  return box && measure(box, { x: 0, y: 0, width: look.width, height: look.height }, 2);
}

async function middleOf(thing: Locator): Promise<Point> {
  const { x, y, width, height } = (await thing.boundingBox())!;
  return { x: x + width / 2, y: y + height / 2 };
}

/** Takes something by its middle to a place in the window, and still holds it there. What comes back lets go of it. */
type Hold = (page: Page, thing: Locator, to: Point) => Promise<() => Promise<unknown>>;

const withMouse: Hold = async (page, thing, to) => {
  const from = await middleOf(thing);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  // As in `site.drag`: a browser drags what is selected only after such a rest.
  await page.waitForTimeout(200);
  await page.mouse.move(to.x, to.y, { steps: 8 });
  return () => page.mouse.up();
};

const withFinger: Hold = async (page, thing, to) => {
  const from = await middleOf(thing);
  const browser = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: Point[]) => browser.send('Input.dispatchTouchEvent', { type, touchPoints });
  await touch('touchStart', [from]);
  for (let step = 1; step <= 8; step++) await touch('touchMove', [{ x: from.x + ((to.x - from.x) * step) / 8, y: from.y + ((to.y - from.y) * step) / 8 }]);
  return () => touch('touchEnd', []);
};

const drag = async (...way: Parameters<Hold>) => (await withMouse(...way))();

async function takeToNextPage(page: Page, site: Site, looks: Looks, hold: Hold): Promise<void> {
  await openContract(page, site);
  const text = await write(page, site, [60, 780], 'Sofia');
  const signature = await sign(page);
  const before = await onScreen(page, 1, signature);

  const { x, y, width } = (await paper(page, 2).boundingBox())!;
  const at = (across: number, down: number): Point => ({ x: x + (across * width) / WIDTHS[2], y: y + (down * width) / WIDTHS[2] });
  // The second one is further to the right than page 1 is wide.
  const ways = [[text, at(300, 60)], [signature, at(660, 90)]] as const;
  const expectSeen = async (thing: Locator, to: Point) => {
    await expect.poll(() => middleOf(thing)).toBeNear(to, 1.5);
    // Letters and signature are both this dark. The handle that lies on the corner of a selected one is not.
    await expect.poll(async () => (await looks.screen(thing)).find('#000000', 160), 'What is seen there').not.toBeNull();
  };
  for (const [thing, to] of ways) {
    const letGo = await hold(page, thing, to);
    await expectSeen(thing, to);
    await letGo();
    await expectSeen(thing, to);
  }
  // Now with nothing selected.
  await page.keyboard.press('Escape');
  for (const [thing, to] of ways) await expectSeen(thing, to);

  const [written, signed] = [await onScreen(page, 2, text), await onScreen(page, 2, signature)];
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => onScreen(page, 1, signature)).toBeNear(before);
  await page.getByRole('button', { name: 'Redo' }).click();
  await expect.poll(() => onScreen(page, 2, signature)).toBeNear(signed);

  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  expect(await looks.pdf(saved), 'Page 1 of the file').toLookLike('#ffffff');
  expect(await inFile(looks, saved, 2)).toBeNear(signed);
  const { items } = (await readPdf(saved)).pages[1]!;
  expect(items).toEqual([expect.objectContaining({ text: 'Sofia', angle: 0 })]);
  expect(items[0]).toBeNear({ x: written.left, y: written.top + FOOT, width: written.width });
}

test('a text and a signature are taken to the next page', async ({ page, site, looks }) => {
  await takeToNextPage(page, site, looks, withMouse);
});

test.describe('with a finger', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'Only Chromium lets a test move a finger');
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('a text and a signature are taken to the next page', async ({ page, site, looks }) => {
    await takeToNextPage(page, site, looks, withFinger);
  });
});

test('the arrow keys go on with a signature that was let go on another page', async ({ page, site }) => {
  await openContract(page, site);
  const signature = await sign(page);
  const { x, y } = (await paper(page, 2).boundingBox())!;
  await drag(page, signature, { x: x + 150, y: y + 100 });
  await expect(paper(page, 2).getByRole('application', { name: 'Signature' })).toBeFocused();
  const { left, top } = await onScreen(page, 2, signature);
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(() => onScreen(page, 2, signature)).toBeNear({ left: left + 10, top }, 0.5);
});

test('a signature let go beside the pages can still be seen, and is in the file', async ({ page, site, looks }) => {
  await openContract(page, site);
  const signature = await sign(page);
  const { width, height } = page.viewportSize()!;
  const { y } = (await paper(page, 2).boundingBox())!;
  const toolbar = (await page.getByRole('toolbar').boundingBox())!;
  for (const [where, number, to] of [
    ['between the pages', 2, { x: width / 2, y: y - 5 }],
    ['over the toolbar', 1, { x: width / 2, y: toolbar.y + 5 }],
    ['out of the window', 2, { x: -200, y: height + 200 }],
  ] as const) {
    await drag(page, signature, to);
    await expect.poll(() => toEdge(page, number, signature), `Let go ${where}: points to the nearest edge of page ${number}`).toBeGreaterThan(-0.5);
    const seen = (await looks.picture({ bytes: await page.screenshot({ scale: 'css' }) })).find(BLUE);
    expect(Math.min(seen?.width ?? 0, seen?.height ?? 0), `Let go ${where}: how many pixels of it are seen`).toBeGreaterThan(8);

    const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
    expect(await inFile(looks, saved, number), `Let go ${where}: its place in the file`).toBeNear(await onScreen(page, number, signature));
    await page.getByRole('button', { name: 'Undo' }).click();
  }
});

test('a signature follows the mouse after a text was let go beside its page', async ({ page, site }) => {
  await openContract(page, site);
  const text = await write(page, site, [60, 780], 'Sofia');
  const signature = await sign(page);
  const sheet = (await paper(page, 1).boundingBox())!;
  // So high up that on a phone the buttons over it do not lie on the signature.
  await drag(page, text, { x: sheet.x + sheet.width + 30, y: (await middleOf(text)).y - 80 });
  // Safari would select what is around the page, and drag that the next time.
  expect(await site.selectedText()).toBe('');

  const { x, y } = await middleOf(signature);
  await drag(page, signature, { x: x - 50, y: y - 50 });
  await expect.poll(() => middleOf(signature)).toBeNear({ x: x - 50, y: y - 50 }, 1.5);
});

/** Holds a key down until it has repeated itself this many times. */
async function holdDown(page: Page, key: string, times: number): Promise<void> {
  await Promise.all(Array.from({ length: times }, () => page.keyboard.down(key)));
  await page.keyboard.up(key);
}

test('the arrow keys take a text to the edges of its page and no further', async ({ page, site }) => {
  await openContract(page, site);
  const text = await write(page, site, [60, 780], 'Sofia, 25 December');
  await text.focus();
  // Ten points at a time.
  await page.keyboard.down('Shift');
  await holdDown(page, 'ArrowRight', 100);
  await holdDown(page, 'ArrowDown', 100);
  await page.keyboard.up('Shift');
  await expect.poll(() => onScreen(page, 1, text)).toBeNear({ right: 0, bottom: 0 }, 0.5);
  const { left, top, width } = await onScreen(page, 1, text);

  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  const [first, second] = (await readPdf(saved)).pages;
  expect(first!.items).toEqual([expect.objectContaining({ text: 'Sofia, 25 December' })]);
  expect(first!.items[0]).toBeNear({ x: left, y: top + FOOT, width });
  expect(second!.items).toEqual([]);
});

test('a signature gets neither larger than its page nor too small to be seen', async ({ page, site, looks }) => {
  await openContract(page, site);
  const signature = await sign(page);
  const { left, top } = await onScreen(page, 1, signature);
  const { width, height } = page.viewportSize()!;
  await drag(page, page.getByTitle('Resize'), { x: width - 1, y: height - 1 });
  await expect.poll(() => toEdge(page, 1, signature)).toBeCloseTo(0, 0);
  // The corner opposite to the one in the hand has stayed where it was.
  expect(await onScreen(page, 1, signature)).toBeNear({ left, top }, 0.5);

  await page.getByRole('button', { name: 'Smaller' }).focus();
  await holdDown(page, 'Enter', 60);
  await expect.poll(() => onScreen(page, 1, signature)).toBeNear({ left, top, width: 16, height: 6.4 }, 0.5);
  await page.getByRole('button', { name: 'Larger' }).focus();
  await holdDown(page, 'Enter', 130);
  await expect.poll(() => onScreen(page, 1, signature)).toBeNear({ left: 0, right: 0, bottom: 0 }, 0.5);

  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  expect(await inFile(looks, saved, 1)).toBeNear(await onScreen(page, 1, signature));
});

test('a text typed at the edge of a page stays whole on it, and where a printer still prints', async ({ page, site }) => {
  await openContract(page, site);
  // The box around the field: the field itself has a little more room, for the caret.
  const draft = page.getByRole('textbox', { name: 'Text' }).locator('..');
  await startText(page, site, [585, 700], 'Sofia, 25 December');
  await expect.poll(() => onScreen(page, 1, draft)).toBeNear({ right: 12 }, 0.5);
  await page.keyboard.press('Escape');
  await startText(page, site, [100, 838], 'One\nTwo\nThree');
  await expect.poll(() => onScreen(page, 1, draft)).toBeNear({ left: 100, bottom: 12 }, 0.5);
  await page.keyboard.press('Escape');

  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  const { items } = (await readPdf(saved)).pages[0]!;
  expect(items.map(({ text }) => text)).toEqual(['Sofia, 25 December', 'One', 'Two', 'Three']);
  expect(items[0]!.x + items[0]!.width).toBeCloseTo(583, 0);
  // The last line is 14.4 points high.
  expect(items[3]).toBeNear({ x: 100, y: 830 - 14.4 + FOOT });
});

// There a page is as wide as the window, so a button that sticks out of the page cannot be pressed.
test('the buttons over what stands at the right edge of a page are all in sight on a phone', async ({ page, site }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openContract(page, site);
  const remove = page.getByRole('button', { name: 'Delete', exact: true });
  const check = page.getByRole('application', { name: 'Check' });
  const draft = page.getByRole('textbox', { name: 'Text' });

  await page.getByRole('button', { name: 'Check' }).click();
  await site.clickAt(paper(page, 1), [580, 700], WIDTHS[1]);
  await page.getByRole('button', { name: 'Select' }).click();
  await check.click();
  expect(await toEdge(page, 1, remove)).toBeGreaterThanOrEqual(-0.5);
  await remove.click();
  await expect(check).toHaveCount(0);

  await startText(page, site, [570, 700], '7');
  expect(await toEdge(page, 1, remove)).toBeGreaterThanOrEqual(-0.5);
  await remove.click();
  await expect(draft).toHaveCount(0);
});
