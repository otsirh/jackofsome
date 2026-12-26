import { expect, png, test, type Box, type Locator, type Page, type Site } from '@jackofsome/e2e';

const RED = '#e0261b';
const BLUE = '#1f62e0';
const [WIDTH, HEIGHT] = [600, 400];
/** White, with a dark pattern where a name would be. */
const isName = (x: number, y: number) => x >= 260 && x < 360 && y >= 260 && y < 280;
const shot = png('screen.png', WIDTH, HEIGHT, (x, y) => (isName(x, y) && (x + y) % 4 < 2 ? '#102030' : '#ffffff'));

const canvas = (page: Page) => page.getByRole('img', { name: 'Image with annotations' });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
/** What is drawn on the picture, by the name that a screen reader says. */
const shape = (page: Page, name: string) => page.getByRole('group', { name, exact: true });
const shapes = (page: Page) => page.getByRole('group');
const hint = (page: Page) => page.locator('main p').last();
/** What only a screen reader says. */
const said = (page: Page) => page.locator('main .said');

/** Opens a picture the way a person does who has only a keyboard. */
async function openPicture(page: Page, site: Site, picture = shot): Promise<void> {
  await page.clock.install();
  await site.putMouseAway();
  await site.open('/annotate');
  await site.tabTo(button(page, 'Choose an image'));
  await site.pick(picture, () => page.keyboard.press('Enter'));
  // The first tool has the keyboard now. Whoever has only just come to it takes more than a moment to press something.
  await expect(button(page, 'Arrow')).toBeFocused();
  await page.clock.runFor(600);
}

/** Chooses a tool, and presses its button once more. The one for arrows is chosen from the start. */
async function put(page: Page, site: Site, tool: string, key: 'Enter' | 'Space' = 'Enter'): Promise<void> {
  await site.tabTo(button(page, tool));
  if (tool !== 'Arrow') await page.keyboard.press(key);
  await expect(button(page, tool)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press(key);
}

/** Moves what has the focus by so many pixels of the screen, in large steps and then in small ones. */
async function move(page: Page, right: number, down: number): Promise<void> {
  for (const [way, key] of [[right, right < 0 ? 'ArrowLeft' : 'ArrowRight'], [down, down < 0 ? 'ArrowUp' : 'ArrowDown']] as const) {
    const pixels = Math.round(Math.abs(way));
    for (let at = 0; at < Math.floor(pixels / 10); at++) await page.keyboard.press(`Shift+${key}`);
    for (let at = 0; at < pixels % 10; at++) await page.keyboard.press(key);
  }
}

/** Pixels of the screen for one of the picture. */
const scaleOf = async (page: Page, width = WIDTH) => (await canvas(page).boundingBox())!.width / width;

/** Where something is on the picture, in pixels of the picture. */
async function placeOf(thing: Locator, width = WIDTH): Promise<Box> {
  const scale = await scaleOf(thing.page(), width);
  const [box, paper] = [(await thing.boundingBox())!, (await canvas(thing.page()).boundingBox())!];
  return { x: (box.x - paper.x) / scale, y: (box.y - paper.y) / scale, width: box.width / scale, height: box.height / scale };
}
const middleOf = ({ x, y, width, height }: Box) => ({ x: x + width / 2, y: y + height / 2 });
const MIDDLE = { x: WIDTH / 2, y: HEIGHT / 2 };

test('a picture is marked up from opening it to saving it', async ({ page, site, looks }) => {
  await openPicture(page, site);
  const scale = await scaleOf(page);

  // An arrow above the middle, and longer than it was.
  await put(page, site, 'Arrow');
  await expect(shape(page, 'Arrow')).toBeFocused();
  await move(page, 0, -90 * scale);
  await site.tabTo(button(page, 'Tip'));
  await move(page, 80 * scale, 20 * scale);
  const arrow = await placeOf(shape(page, 'Arrow'));
  await page.keyboard.press('Escape');
  await expect(button(page, 'Arrow')).toBeFocused();

  // The name goes away.
  await put(page, site, 'Hide');
  await expect(shape(page, 'Hidden part')).toBeFocused();
  await move(page, 0, 70 * scale);
  await page.keyboard.press('Escape');

  // And there is a word about it, larger and in another colour. Esc leads to the toolbar, and it is still the one selected.
  await put(page, site, 'Text');
  await expect(page.getByRole('textbox', { name: 'Text' })).toBeFocused();
  await page.keyboard.type('Тук');
  await page.keyboard.press('Escape');
  await expect(shape(page, 'Тук')).toBeFocused();
  const small = await placeOf(shape(page, 'Тук'));
  await page.keyboard.press('Escape');
  await expect(button(page, 'Text')).toBeFocused();
  for (const name of ['Blue', 'Thick']) {
    await site.tabTo(button(page, name));
    await page.keyboard.press('Enter');
  }
  const text = await placeOf(shape(page, 'Тук'));
  expect(text.height).toBeGreaterThan(small.height * 1.5);

  await site.tabTo(button(page, 'Download'));
  const saved = await site.download(() => page.keyboard.press('Enter'));
  const look = await looks.picture(saved);
  expect([look.width, look.height]).toEqual([WIDTH, HEIGHT]);
  // The line has a thickness, and the head is wider than the line.
  expect(look.find(RED)).toBeNear(arrow, 16);
  expect(arrow.x + arrow.width).toBeGreaterThan(MIDDLE.x + 130);
  expect(look.part({ x: 260, y: 260, width: 100, height: 20 })).toLookLike('#ffffff', { within: 0 });
  expect(middleOf(look.find(BLUE, 60)!)).toBeNear(middleOf(text), 12);
});

test('each tool puts its shape in the middle, as one step to undo', async ({ page, site }) => {
  await openPicture(page, site);
  const names = { Arrow: 'Arrow', Box: 'Box', Circle: 'Circle', Highlight: 'Highlight', Number: 'Number 1', Hide: 'Hidden part' };
  for (const [tool, name] of Object.entries(names)) {
    await put(page, site, tool, tool === 'Box' ? 'Space' : 'Enter');
    await expect(shape(page, name)).toBeFocused();
    expect(middleOf(await placeOf(shape(page, name)))).toBeNear(MIDDLE, 2);
    await page.keyboard.press('Control+z');
    await expect(shapes(page)).toHaveCount(0);
    await expect(button(page, 'Undo')).toBeDisabled();
    // The shape is gone, and the keyboard is where it came from.
    await expect(button(page, tool)).toBeFocused();
  }
});

test('of a long picture, the middle is that of the part on the screen, and what moves on stays in sight', async ({ page, site }) => {
  await page.setViewportSize({ ...page.viewportSize()!, height: 450 });
  await openPicture(page, site, png('long.png', WIDTH, 5000, '#ffffff'));
  await site.tabTo(button(page, 'Box'));
  await page.keyboard.press('Enter');
  await page.evaluate(() => window.scrollTo(0, 1500));
  await page.keyboard.press('Enter');
  const box = shape(page, 'Box');
  await expect(box).toBeFocused();
  const top = async () => (await page.getByRole('toolbar').boundingBox())!;
  const bar = await top();
  const middle = (bar.y + bar.height + page.viewportSize()!.height) / 2;
  expect(middleOf((await box.boundingBox())!).y).toBeCloseTo(middle, -1);

  for (const [key, times] of [['Shift+ArrowUp', 15], ['Shift+ArrowDown', 30]] as const) {
    for (let press = 0; press < times; press++) await page.keyboard.press(key);
    const [at, toolbar] = [(await box.boundingBox())!, await top()];
    expect(at.y).toBeGreaterThan(toolbar.y + toolbar.height);
    expect(at.y + at.height).toBeLessThan(page.viewportSize()!.height);
  }
});

test('the ends of an arrow and the corners of a box move by themselves, and not past one another', async ({ page, site }) => {
  await openPicture(page, site);
  const scale = await scaleOf(page);
  await put(page, site, 'Arrow');
  const arrow = await placeOf(shape(page, 'Arrow'));
  await site.tabTo(button(page, 'Start'));
  await move(page, -50, 30);
  // The start is the lower left end, and the tip has stayed.
  expect(await placeOf(shape(page, 'Arrow'))).toBeNear({ x: arrow.x - 50 / scale, y: arrow.y, width: arrow.width + 50 / scale, height: arrow.height + 30 / scale }, 2);
  await site.tabTo(button(page, 'Tip'));
  await page.keyboard.press('Escape');

  await put(page, site, 'Box');
  const box = await placeOf(shape(page, 'Box'));
  await site.tabTo(button(page, 'Bottom right corner'));
  await move(page, 20, 30);
  expect(await placeOf(shape(page, 'Box'))).toBeNear({ ...box, width: box.width + 20 / scale, height: box.height + 30 / scale }, 2);
  await move(page, -220, 0);
  const narrow = await placeOf(shape(page, 'Box'));
  expect(narrow.x).toBeCloseTo(box.x, 0);
  expect(narrow.width).toBeGreaterThan(5);
  expect(narrow.width).toBeLessThan(box.width / 3);
  // It is still the same corner in the hand.
  await expect(button(page, 'Bottom right corner')).toBeFocused();
});

test('nothing leaves the picture, and a press at the edge is no step to undo', async ({ page, site }) => {
  await openPicture(page, site);
  await put(page, site, 'Number');
  const number = shape(page, 'Number 1');
  await move(page, -20, 0);
  const before = await placeOf(number);
  for (let press = 0; press < 24; press++) await page.keyboard.press('Shift+ArrowUp');
  expect((await placeOf(number)).y).toBeCloseTo(0, 0);
  // The last ones did nothing. If they counted, one step back would change nothing.
  await page.keyboard.press('Control+z');
  expect((await placeOf(number)).y).toBeGreaterThan(1);
  await expect(number).toBeFocused();
  expect((await placeOf(number)).x).toBeCloseTo(before.x, 0);

  // A long line of text starts in the middle, and does not fit to the right of it.
  await page.keyboard.press('Escape');
  await put(page, site, 'Text');
  await page.keyboard.type('A long line of text');
  await page.keyboard.press('Escape');
  const text = await placeOf(shape(page, 'A long line of text'));
  expect(text.x + text.width).toBeLessThan(WIDTH + 1);
});

test('a text is changed, and goes away with Delete or without a letter', async ({ page, site }) => {
  await openPicture(page, site);
  await put(page, site, 'Text');
  await page.keyboard.type('Here');
  await page.keyboard.press('Escape');
  await expect(shape(page, 'Here')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Text' })).toBeFocused();
  await page.keyboard.type(' too');
  await page.keyboard.press('Escape');
  await expect(shape(page, 'Here too')).toBeFocused();

  await page.keyboard.press('Delete');
  await expect(shapes(page)).toHaveCount(0);
  await expect(button(page, 'Text')).toBeFocused();
  await expect(said(page)).toHaveText('Deleted.');
  await page.keyboard.press('Control+z');
  await expect(shape(page, 'Here too')).toBeVisible();

  // A text box that stays empty leaves nothing behind.
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Text' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(button(page, 'Text')).toBeFocused();
  await expect(shapes(page)).toHaveCount(1);

  // From the bar as well. The button has nothing left to delete then, and still has the focus.
  await site.tabTo(shape(page, 'Here too'));
  await site.tabTo(button(page, 'Delete'));
  await page.keyboard.press('Enter');
  await expect(shapes(page)).toHaveCount(0);
  await expect(button(page, 'Delete')).toBeDisabled();
  await expect(button(page, 'Delete')).toBeFocused();
});

test('the picture is cropped', async ({ page, site, looks }) => {
  await openPicture(page, site);
  await put(page, site, 'Crop');
  const frame = shape(page, 'Part to keep');
  await expect(frame).toBeFocused();
  expect(middleOf(await placeOf(frame))).toBeNear(MIDDLE, 2);
  const whole = (await canvas(page).boundingBox())!;
  // Nothing is cropped yet, and Esc leaves it at that.
  await expect(button(page, 'Undo')).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(frame).toHaveCount(0);
  await expect(button(page, 'Crop')).toBeFocused();

  await page.keyboard.press('Enter');
  await move(page, 10, 0);
  await site.tabTo(button(page, 'Top left corner'));
  await move(page, 30, 20);
  // Past the edge there is nothing to keep.
  await site.tabTo(button(page, 'Bottom right corner'));
  for (let press = 0; press < 7; press++) await page.keyboard.press('Shift+ArrowRight');
  const kept = await placeOf(frame);
  expect(kept.x + kept.width).toBeCloseTo(WIDTH, 0);
  await page.keyboard.press('Enter');
  await expect(frame).toHaveCount(0);
  await expect(button(page, 'Select')).toBeFocused();
  await expect(said(page)).toHaveText('The image is cropped.');

  await site.tabTo(button(page, 'Download'));
  const look = await looks.picture(await site.download(() => page.keyboard.press('Enter')));
  expect(look).toBeNear({ width: kept.width, height: kept.height }, 2);
  // It is the part around the name that is left, and not another one of that size.
  expect(look.find('#102030')).toBeNear({ x: 260 - kept.x, y: 260 - kept.y }, 4);

  await page.keyboard.press('Control+z');
  await expect(button(page, 'Bring back the whole image')).toHaveCount(0);
  const { width, height } = (await canvas(page).boundingBox())!;
  expect({ width, height }).toBeNear({ width: whole.width, height: whole.height }, 1);
});

test('a key that is held down does its work once', async ({ page, site }) => {
  await openPicture(page, site);
  const hold = async (key: string) => {
    for (let time = 0; time < 5; time++) await page.keyboard.down(key);
    await page.keyboard.up(key);
  };
  // Chooses the tool, and does not go on to put a box there.
  await site.tabTo(button(page, 'Box'));
  await hold('Enter');
  await expect(button(page, 'Box')).toHaveAttribute('aria-pressed', 'true');
  await expect(shapes(page)).toHaveCount(0);
  await hold('Enter');
  await expect(shapes(page)).toHaveCount(1);

  // Opens the text box, and does not go on to fill it with empty lines.
  await site.tabTo(button(page, 'Text'));
  await page.keyboard.press('Enter');
  await hold('Enter');
  await expect(page.getByRole('textbox', { name: 'Text' })).toHaveValue('');
  await page.keyboard.type('Here');
  // Closes it, and does not go on to leave the text as well.
  await hold('Escape');
  await expect(shape(page, 'Here')).toBeFocused();
  await hold('Enter');
  await expect(page.getByRole('textbox', { name: 'Text' })).toHaveValue('Here');
});

test('the hint tells about the keyboard while it is in use, and only then', async ({ page, site }) => {
  await site.open('/annotate');
  await site.drop(shot);
  const about = 'Drag around a part of the image.';
  await button(page, 'Box').click();
  await expect(hint(page)).toHaveText(about);
  await site.drag(canvas(page), [100, 100], [200, 200], WIDTH);
  await expect(hint(page)).toHaveText(about);

  await site.tabTo(button(page, 'Circle'));
  await expect(hint(page)).toHaveText(about);
  await site.tabTo(button(page, 'Box'));
  await expect(hint(page)).toHaveText(`${about} Without a mouse, press Enter and it appears in the middle.`);
  await page.keyboard.press('Enter');
  await expect(hint(page)).toHaveText('The arrow keys move it, with Shift in larger steps. Tab takes you to its corners. Delete removes it, and Esc leads back to the tools.');

  // A click anywhere, and it is about the mouse again.
  await site.clickAt(canvas(page), [500, 50], WIDTH);
  await expect(hint(page)).toHaveText(about);
});

test('whoever uses a mouse gets nothing that was not drawn', async ({ page, site }) => {
  await site.open('/annotate');
  await site.drop(shot);
  await button(page, 'Box').click();
  // The button still has the focus. The space bar is for scrolling, and one Enter is not meant for it either.
  for (const key of ['Space', 'Space', 'Space', 'Enter']) await page.keyboard.press(key);
  await expect(button(page, 'Undo')).toBeDisabled();

  await site.drag(canvas(page), [100, 100], [200, 200], WIDTH);
  await expect(shapes(page)).toHaveCount(1);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Delete');
  await expect(shapes(page)).toHaveCount(0);
  // The focus has not gone anywhere for it.
  expect(await page.evaluate(() => document.activeElement?.closest('main') === null || document.activeElement?.textContent === 'Box')).toBe(true);
});

test('the picture stays where it is when a mouse takes over from the keyboard', async ({ page, site }) => {
  // So narrow that what is said to the keyboard takes more lines than what is said to the mouse.
  await page.setViewportSize({ width: 390, height: 700 });
  await site.open('/annotate');
  await site.drop(shot);
  await put(page, site, 'Box');
  await expect(shape(page, 'Box')).toBeFocused();
  // If the picture moved at the press, the box would not be where the mouse has drawn it.
  await site.drag(canvas(page), [20, 20], [120, 100], WIDTH);
  expect(await placeOf(shapes(page).last())).toBeNear({ x: 20, y: 20, width: 100, height: 80 }, 8);

  // The same from the button of a tool.
  await button(page, 'Box').click();
  await site.tabTo(button(page, 'Circle'));
  await page.keyboard.press('Enter');
  await expect(hint(page)).toContainText('Without a mouse');
  await site.drag(canvas(page), [460, 20], [560, 100], WIDTH);
  expect(await placeOf(shape(page, 'Circle'))).toBeNear({ x: 460, y: 20, width: 100, height: 80 }, 8);
});

test('the mouse takes another shape than the one the keyboard is on', async ({ page, site }) => {
  await site.open('/annotate');
  await site.drop(shot);
  await site.drag(canvas(page), [50, 50], [150, 150], WIDTH);
  await button(page, 'Box').click();
  await site.drag(canvas(page), [350, 50], [450, 150], WIDTH);
  await button(page, 'Select').click();
  await site.tabTo(shape(page, 'Arrow'));
  await site.clickAt(canvas(page), [350, 100], WIDTH);
  await page.keyboard.press('Delete');
  await expect(shape(page, 'Box')).toHaveCount(0);
  await expect(shape(page, 'Arrow')).toHaveCount(1);
});

test('a shape that hangs over the edge or was cropped away is not in the way', async ({ page, site }) => {
  await site.open('/annotate');
  await site.drop(shot);
  await button(page, 'Box').click();
  await site.drag(canvas(page), [20, 20], [420, 120], WIDTH);
  // By its left side, almost out of the picture on the right, and out of the hand.
  await button(page, 'Select').click();
  await site.drag(canvas(page), [20, 70], [590, 70], WIDTH);
  await site.clickAt(canvas(page), [300, 300], WIDTH);
  await expect(shapes(page)).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);

  await button(page, 'Crop').click();
  await site.drag(canvas(page), [10, 150], [500, 390], WIDTH);
  await expect(shapes(page)).toHaveCount(0);
  await button(page, 'Bring back the whole image').click();
  await expect(shapes(page)).toHaveCount(1);
});

test('a screen reader says what each shape is and what can be done with it', async ({ page, site }) => {
  await openPicture(page, site);
  const move = 'The arrow keys move it, with Shift in larger steps.';
  const leave = 'Delete removes it, and Esc leads back to the tools.';
  await put(page, site, 'Arrow');
  await expect(shape(page, 'Arrow')).toHaveAccessibleDescription(`${move} Tab takes you to its two ends. ${leave}`);
  await expect(button(page, 'Tip')).toHaveAccessibleDescription(move);
  await page.keyboard.press('Escape');
  await put(page, site, 'Number');
  await expect(shape(page, 'Number 1')).toHaveAccessibleDescription(`${move} ${leave}`);
  await page.keyboard.press('Escape');
  await put(page, site, 'Text');
  await expect(page.getByRole('textbox', { name: 'Text' })).toHaveAccessibleDescription('Press Esc when you are done.');
  await expect(hint(page)).toHaveText('Press Esc when you are done.');
  await page.keyboard.type('Here');
  await page.keyboard.press('Escape');
  await expect(shape(page, 'Here')).toHaveAccessibleDescription(`Enter opens the text. ${move} ${leave}`);
  await page.keyboard.press('Escape');
  await put(page, site, 'Crop');
  await expect(shape(page, 'Part to keep')).toHaveAccessibleDescription(`${move} Tab takes you to its corners. Enter crops the image, and Esc leaves it as it is.`);
});

test('everyone can use it, without a mouse as well', { tag: '@accessibility' }, async ({ page, site }) => {
  await openPicture(page, site);
  await put(page, site, 'Box');
  await expect(shape(page, 'Box')).toBeFocused();
  await site.expectAccessible();
  await page.keyboard.press('Escape');
  await put(page, site, 'Crop');
  await expect(shape(page, 'Part to keep')).toBeFocused();
  await site.expectAccessible();
});
