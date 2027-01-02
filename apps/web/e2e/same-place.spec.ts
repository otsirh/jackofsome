import { expect, pdf, png, test, type Locator, type Page, type Site } from '@jackofsome/e2e';

// After "+", and when a phone is turned, all pages of a document have another size. Whoever has got to page 12 stays there.

const contract = await pdf('contract.pdf', Array.from({ length: 24 }, (_, index) => `Clause ${index + 1}`));
const PAGES = ['pdf-redact', 'pdf-sign'];
/** A phone, and the same one on its side. */
const [UPRIGHT, TURNED] = [{ width: 390, height: 844 }, { width: 844, height: 390 }];

const twelfth = (page: Page) => page.getByRole('region', { name: 'Page 12', exact: true });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function open(page: Page, site: Site, tool: string): Promise<Locator> {
  await site.open(`/${tool}`);
  if (tool === 'annotate') {
    // A picture of a whole conversation, as phones make them.
    await site.drop(png('chat.png', 1170, 9000, '#ffffff'));
    return page.locator('canvas');
  }
  await site.drop(contract);
  await page.getByRole('region', { name: 'Page 24', exact: true }).waitFor();
  return twelfth(page);
}

/** The point of a sheet that is in the middle between the toolbar and the lower end of the window, as shares of its width and height. */
const middleOf = (sheet: Locator) => sheet.evaluate((element) => {
  const { left, top, width, height } = element.getBoundingClientRect();
  const { clientWidth, clientHeight } = document.documentElement;
  const start = Math.max(0, document.querySelector('[role=toolbar]')!.getBoundingClientRect().bottom);
  return { across: (clientWidth / 2 - left) / width, down: ((start + clientHeight) / 2 - top) / height };
});

/** Scrolls so that the middle of the window is so far down on a sheet. */
async function goTo(sheet: Locator, share: number): Promise<void> {
  await expect.poll(async () => {
    await sheet.evaluate((element, share) => {
      const { top, height } = element.getBoundingClientRect();
      const start = Math.max(0, document.querySelector('[role=toolbar]')!.getBoundingClientRect().bottom);
      window.scrollBy({ top: top + height * share - (start + document.documentElement.clientHeight) / 2, behavior: 'instant' });
    }, share);
    return middleOf(sheet);
  }).toBeNear({ down: share }, 0.01);
  // A page hears of a scroll in the next frame. Nobody turns a phone before that.
  await sheet.page().waitForTimeout(200);
}

test.describe('in a large window', () => {
  // The button for the usual size is only where there is room for it. Where a page comes to stand has nothing to do with how sharp it
  // is. The screen of an iPhone has nine times as many dots, and a Mac without a graphics card draws those for longer than a press waits.
  test.use({ viewport: { width: 1100, height: 800 }, deviceScaleFactor: 1 });

  for (const tool of PAGES) {
    test(`whoever makes the pages larger or smaller stays at the same place of the document: ${tool}`, async ({ page, site }) => {
      const sheet = await open(page, site, tool);
      await goTo(sheet, 0.3);
      const start = await middleOf(sheet);
      const presses = ['Zoom in', 'Zoom in', 'Zoom in', 'Zoom out', 'Zoom out', 'Zoom out', 'Zoom out', 'Zoom out', 'Zoom in', 'Zoom in'];
      // All of them twice: Safari scrolls by whole pixels only, and what is cut off adds up.
      for (const name of [...presses, ...presses]) {
        await button(page, name).click();
        await expect.poll(() => middleOf(sheet), name).toBeNear({ across: 0.5, down: 0.3 }, 0.01);
      }
      expect(await middleOf(sheet), 'after all of them').toBeNear(start, 0.004);
      await button(page, 'Zoom in').click();
      await page.getByTitle('Fit width').click();
      await expect.poll(() => middleOf(sheet), 'Fit width').toBeNear({ across: 0.5, down: 0.3 }, 0.01);
    });

    test(`whoever has scrolled only a little stays there as well: ${tool}`, async ({ page, site }) => {
      // The toolbar has not reached the top of the window yet, so what is seen of the pages grows with every pixel.
      await open(page, site, tool);
      const first = page.getByRole('region', { name: 'Page 1', exact: true });
      await page.evaluate(() => window.scrollTo({ top: 10, behavior: 'instant' }));
      await page.waitForTimeout(200);
      const start = await middleOf(first);
      for (const name of ['Zoom in', 'Zoom in', 'Zoom out', 'Zoom out']) {
        await button(page, name).click();
        await expect.poll(() => middleOf(first), name).toBeNear(start, 0.004);
      }
    });
  }
});

for (const tool of PAGES) {
  test(`at the beginning of a document its beginning stays in sight: ${tool}`, async ({ page, site }) => {
    await open(page, site, tool);
    const first = page.getByRole('region', { name: 'Page 1', exact: true });
    const { y } = (await first.boundingBox())!;
    await button(page, 'Zoom in').click();
    await button(page, 'Zoom in').click();
    await expect.poll(async () => (await first.boundingBox())!.y).toBeCloseTo(y, 0);
    await page.setViewportSize(TURNED);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => scrollY)).toBe(0);
  });
}

/** When an iPhone has finished turning, it goes once more to where it would have the page, and works that out with the sizes from before. */
const jumpAfterTurns = (page: Page) => page.evaluate(() => addEventListener('resize', () => {
  const here = window.scrollY;
  const page = document.documentElement;
  page.toggleAttribute('data-turning', true);
  setTimeout(() => {
    window.scrollTo({ top: here, behavior: 'instant' });
    page.toggleAttribute('data-turning', false);
  }, 300);
}));
/** Waits until the browser has had its way, and the page has answered. */
async function untilTurned(site: Site, sheet: Locator): Promise<void> {
  await expect(sheet.page().locator('html[data-turning]')).toHaveCount(0);
  await site.comeToRest();
}
/** Gives the window another size, and waits until the sheets have followed. */
async function resize(sheet: Locator, size: { width: number; height: number }): Promise<void> {
  const { width } = (await sheet.boundingBox())!;
  await sheet.page().setViewportSize(size);
  await expect.poll(async () => (await sheet.boundingBox())!.width).not.toBe(width);
}
/** Turns the phone, and waits until all that is over. */
async function turn(site: Site, sheet: Locator, size: { width: number; height: number }): Promise<void> {
  await resize(sheet, size);
  await untilTurned(site, sheet);
}

for (const tool of [...PAGES, 'annotate']) {
  test(`whoever turns the phone stays at the same place: ${tool}`, async ({ page, site }) => {
    await page.setViewportSize(UPRIGHT);
    const sheet = await open(page, site, tool);
    await jumpAfterTurns(page);
    await goTo(sheet, 0.3);
    for (const [where, size] of [['on its side', TURNED], ['upright again', UPRIGHT]] as const) {
      await turn(site, sheet, size);
      expect(await middleOf(sheet), where).toBeNear({ down: 0.3 }, 0.01);
    }
  });
}

test('also on a slow phone, which hears of all that only when it should be long over', async ({ page, site }) => {
  await page.setViewportSize(UPRIGHT);
  const sheet = await open(page, site, 'annotate');
  await jumpAfterTurns(page);
  await goTo(sheet, 0.3);
  await page.evaluate(() => addEventListener('resize', () => setTimeout(() => {
    const end = performance.now() + 1500;
    while (performance.now() < end);
  }, 100)));
  for (const [where, size] of [['on its side', TURNED], ['upright again', UPRIGHT]] as const) {
    await turn(site, sheet, size);
    expect(await middleOf(sheet), where).toBeNear({ down: 0.3 }, 0.01);
  }
});

test('whoever has made the window as low as the buttons is still at the same page when it is larger again', async ({ page, site }) => {
  await page.setViewportSize({ width: 700, height: 800 });
  const sheet = await open(page, site, 'pdf-redact');
  await goTo(sheet, 0.5);
  await page.setViewportSize({ width: 700, height: 40 });
  await page.waitForTimeout(200);
  await turn(site, sheet, { width: 900, height: 800 });
  const { down } = await middleOf(sheet);
  expect(down).toBeGreaterThan(0);
  expect(down).toBeLessThan(1);
});

test('whoever scrolls right after the phone was turned is not taken back', async ({ page, site }) => {
  await page.setViewportSize(UPRIGHT);
  const sheet = await open(page, site, 'pdf-sign');
  await goTo(sheet, 0.3);
  await page.setViewportSize(TURNED);
  await expect.poll(async () => (await sheet.boundingBox())!.width).toBeGreaterThan(UPRIGHT.width);
  const top = () => page.evaluate(() => scrollY);
  const before = await top();
  await page.keyboard.press('PageDown');
  await expect.poll(top).toBeGreaterThan(before + 200);
});

async function drag(page: Page, from: [x: number, y: number], to: [x: number, y: number]): Promise<void> {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 4 });
  await page.mouse.up();
}
/** Puts something on a sheet, so far down in the window, and leaves it selected. */
const PUT: Record<string, (page: Page, y: number) => Promise<Locator>> = {
  async 'pdf-redact'(page, y) {
    await drag(page, [80, y - 20], [240, y + 20]);
    return page.locator('[data-box]');
  },
  async 'pdf-sign'(page, y) {
    await button(page, 'Check').click();
    await page.mouse.click(160, y);
    return page.getByRole('application', { name: 'Check' });
  },
  async annotate(page, y) {
    await button(page, 'Box').click();
    await drag(page, [80, y - 20], [240, y + 20]);
    return page.locator('[data-shape]');
  },
};

/** Safari has a strip of its own over the lower end of what is seen. */
const STRIP = 15;

/** Where something stands in the window, with its buttons, and whether all of that is in the part that the toolbar leaves free. */
const placeOf = (thing: Locator) => thing.evaluate((element) => {
  const parts = [element, ...element.querySelectorAll('button')].map((part) => part.getBoundingClientRect());
  const [top, bottom] = [Math.min(...parts.map(({ top }) => top)), Math.max(...parts.map(({ bottom }) => bottom))];
  const { left, width, top: start, height } = element.getBoundingClientRect();
  const toolbar = document.querySelector('[role=toolbar]')!.getBoundingClientRect();
  // The page is scrolled by whole pixels only.
  return { x: left + width / 2, y: start + height / 2, isSeen: top > toolbar.bottom - 1 && bottom < visualViewport!.height + 1 };
});

for (const tool of PAGES) {
  test(`what is selected stays where it is when the pages become larger or smaller: ${tool}`, async ({ page, site }) => {
    await page.setViewportSize(UPRIGHT);
    const sheet = await open(page, site, tool);
    await goTo(sheet, 0.5);
    const thing = await PUT[tool]!(page, 700);
    const { x, y } = await placeOf(thing);
    await button(page, 'Zoom in').click();
    await expect.poll(async () => (await sheet.boundingBox())!.width).toBeGreaterThan(UPRIGHT.width);
    expect(await placeOf(thing)).toBeNear({ x, y }, 1.5);
    await button(page, 'Zoom out').click();
    await expect.poll(async () => (await sheet.boundingBox())!.width).toBeLessThan(UPRIGHT.width);
    expect(await placeOf(thing)).toBeNear({ x, y }, 1.5);
  });
}

for (const [tool, put] of Object.entries(PUT)) {
  for (const edge of ['upper', 'lower']) {
    test(`all of what is selected is in sight when the phone has been turned, also if it was at the ${edge} edge: ${tool}`, async ({ page, site }) => {
      await page.setViewportSize(UPRIGHT);
      const sheet = await open(page, site, tool);
      await jumpAfterTurns(page);
      await goTo(sheet, 0.5);
      const toolbar = await page.getByRole('toolbar').evaluate((element) => element.getBoundingClientRect().bottom);
      const thing = await put(page, edge === 'upper' ? toolbar + 22 : UPRIGHT.height - 22);
      await turn(site, sheet, TURNED);
      expect(await placeOf(thing)).toMatchObject({ isSeen: true });
    });
  }
}

test('what is selected and higher than the window stays where it is when the phone is turned', async ({ page, site }) => {
  await page.setViewportSize(UPRIGHT);
  const sheet = await open(page, site, 'pdf-redact');
  await goTo(sheet, 0.5);
  await drag(page, [60, 260], [330, 780]);
  /** The middle of the box, as a share of the way from the toolbar to the lower end of the window. */
  const share = () => page.locator('[data-box]').evaluate((box) => {
    const { top, height } = box.getBoundingClientRect();
    const start = document.querySelector('[role=toolbar]')!.getBoundingClientRect().bottom;
    return { height, down: (top + height / 2 - start) / (innerHeight - start) };
  });
  const { down } = await share();
  await turn(site, sheet, TURNED);
  const after = await share();
  expect(after.height).toBeGreaterThan(TURNED.height * 2);
  expect(after).toBeNear({ down }, 0.02);
});

test('of a text that has no room together with its buttons all is in sight but those when the phone has been turned', async ({ page, site }) => {
  await page.setViewportSize(UPRIGHT);
  const sheet = await open(page, site, 'pdf-sign');
  await goTo(sheet, 0.5);
  await page.mouse.click(160, 640);
  await page.keyboard.insertText(Array.from({ length: 15 }, (_, line) => `Item ${line + 1}`).join('\n'));
  await page.keyboard.press('Escape');
  // A press would open it to be written in.
  await page.locator('[data-item]').focus();
  await turn(site, sheet, TURNED);
  const { top, bottom } = await page.locator('[data-item][data-selected]').evaluate((element) => {
    const { top, bottom } = element.getBoundingClientRect();
    return { top: top - document.querySelector('[role=toolbar]')!.getBoundingClientRect().bottom, bottom };
  });
  expect(top).toBeGreaterThan(-1);
  expect(top, 'the buttons over it have no room').toBeLessThan(48);
  expect(bottom).toBeLessThan(TURNED.height - STRIP);
});

/** From where to where something reaches that a person types in, and how high a line of it is. */
const typedIn = (page: Page) => page.evaluate(() => {
  const field = document.activeElement as HTMLTextAreaElement;
  const { top, bottom, height } = (field.closest('[data-draft]') ?? field).getBoundingClientRect();
  return { top, bottom, line: height / field.value.split('\n').length };
});
type Typed = Awaited<ReturnType<typeof typedIn>>;
/** What of the window the keyboard leaves free. */
type Seen = [from: number, to: number];

/**
 * Turns a phone with its keyboard up as an iPhone does it (seen in iOS 27.3). First `visualViewport` tells of a keyboard as
 * high as the one to come. Then the window gets its new size, and `visualViewport` hears of that only 0.4 seconds later.
 * After that `seen` is what is left of the window. All the while the toolbar is said to be where it would be if it had
 * scrolled along with the page. When that is over, no event tells of it.
 *
 * All this goes by the clock of the page. On a slow computer the test would be too late with it.
 *
 * Also in between some of the text is seen.
 */
async function turnWithKeyboard(site: Site, sheet: Locator, size: { width: number; height: number }, seen: Seen, where: string): Promise<void> {
  const page = sheet.page();
  const turned = await page.evaluateHandle(([from, to]) => {
    const view = visualViewport!;
    const toolbar = document.querySelector('[role=toolbar]')!;
    const say = (what: Record<string, () => number>) => {
      for (const [name, get] of Object.entries(what)) Object.defineProperty(view, name, { configurable: true, get });
      view.dispatchEvent(new Event('resize'));
    };
    const { width, pageLeft, pageTop } = view;
    say({ width: () => width, pageLeft: () => pageLeft, pageTop: () => pageTop, offsetTop: () => 0, height: () => 212 });
    const inBetween = new Promise<DOMRect>((done) => addEventListener('resize', () => {
      const { x, y, width, height } = toolbar.getBoundingClientRect();
      const before = scrollY;
      toolbar.getBoundingClientRect = () => new DOMRect(x, y + before - scrollY, width, height);
      // By the next frame the page has answered whatever the browser did until then.
      setTimeout(() => requestAnimationFrame(() => {
        const field = document.activeElement!;
        const typed = (field.closest('[data-draft]') ?? field).getBoundingClientRect();
        for (const name of ['width', 'pageLeft']) Reflect.deleteProperty(view, name);
        say({ pageTop: () => scrollY + from, offsetTop: () => from, height: () => to - from });
        setTimeout(() => {
          Reflect.deleteProperty(toolbar, 'getBoundingClientRect');
          done(typed.toJSON() as DOMRect);
        }, 100);
      }), 400);
    }, { once: true }));
    return { inBetween };
  }, seen);
  await resize(sheet, size);
  const { top, bottom } = await turned.evaluate(({ inBetween }) => inBetween);
  expect(bottom, `${where}, in between`).toBeGreaterThan(0);
  expect(top, `${where}, in between`).toBeLessThan(212);
  await site.comeToRest();
}

/** Opens something to type in, low in the window. */
const TYPED: Record<string, (page: Page, site: Site) => Promise<Locator>> = {
  async 'a text on a page'(page, site) {
    const sheet = await open(page, site, 'pdf-sign');
    await goTo(sheet, 0.5);
    await page.mouse.click(160, 700);
    return sheet;
  },
  async 'a text on a picture'(page, site) {
    const sheet = await open(page, site, 'annotate');
    await goTo(sheet, 0.5);
    await button(page, 'Text').click();
    await page.mouse.click(160, 700);
    return sheet;
  },
  async 'a field of a form'(page, site) {
    await site.open('/pdf-sign');
    await site.drop(await pdf('form.pdf', [{
      draw: (sheet, { doc }) => doc.getForm().createTextField('Place and date').addToPage(sheet, { x: 60, y: 60, width: 200, height: 24 }),
    }, 'Terms']));
    await page.getByRole('textbox', { name: 'Place and date' }).click();
    return page.getByRole('region', { name: 'Page 1' });
  },
};

/** A phone on its side, where Safari shows only the lower end of the window above its keyboard, and upright again. */
const BOTH_WAYS: [where: string, size: { width: number; height: number }, seen: Seen][] = [
  ['on its side', TURNED, [324, 390]],
  ['upright again', UPRIGHT, [0, 369]],
];
/** The last line is seen, where the next letter comes. If it has no room, it is in the middle, and only the space above and below its letters is cut off. */
function expectEndInSight({ bottom, line }: Typed, [from, to]: Seen, where: string): void {
  if (line > to - from) return expect({ middle: bottom - line / 2 }, where).toBeNear({ middle: (from + to) / 2 }, 0.6);
  expect(bottom - line, where).toBeGreaterThanOrEqual(from);
  expect(bottom, where).toBeLessThan(to - STRIP);
}

for (const [what, start] of Object.entries(TYPED)) {
  test(`what somebody types in stays in sight above the keyboard when the phone is turned: ${what}`, async ({ page, site }) => {
    await page.setViewportSize(UPRIGHT);
    const sheet = await start(page, site);
    await page.keyboard.type('Sofia, 26');
    await jumpAfterTurns(page);
    await site.openKeyboard(UPRIGHT.height - 369);
    for (const [where, size, seen] of BOTH_WAYS) {
      await turnWithKeyboard(site, sheet, size, seen, where);
      const { top, bottom, line } = await typedIn(page);
      expectEndInSight({ top, bottom, line }, seen, where);

      await page.keyboard.type('.');
      await site.comeToRest();
      const after = await typedIn(page);
      // The browser may want to see all of a line that has no room. Whichever part of it, nothing else is seen.
      if (line > seen[1] - seen[0]) {
        expect(after.top, `${where}, with the next letter`).toBeLessThanOrEqual(seen[0]);
        expect(after.bottom, `${where}, with the next letter`).toBeGreaterThan(seen[1] - 1);
      } else expect(after, `${where}, with the next letter`).toBeNear({ top, bottom }, 1.5);
    }
    await expect(page.locator(':focus')).toHaveValue('Sofia, 26..');
  });
}

test('nobody else moves the page while the phone is turned, whatever part of a pixel has been cut off', async ({ page, site }) => {
  test.slow();
  const [where, size, seen] = BOTH_WAYS[0]!;
  // On its side a text is 2.3 times as far down on its page. So after the turn, each of these is at another part of a pixel.
  for (const y of [700, 701, 702, 703]) {
    await page.setViewportSize(UPRIGHT);
    const sheet = await open(page, site, 'pdf-sign');
    await goTo(sheet, 0.5);
    await page.mouse.click(160, y);
    await page.keyboard.type('Sofia');
    await jumpAfterTurns(page);
    await site.openKeyboard(UPRIGHT.height - 369);
    await turnWithKeyboard(site, sheet, size, seen, `${where}, at ${y}`);
    expectEndInSight(await typedIn(page), seen, `${where}, at ${y}`);
  }
});

for (const what of ['a text on a page', 'a text on a picture']) {
  test(`of a text with many lines its end is in sight when the phone has been turned, where the next letter comes: ${what}`, async ({ page, site }) => {
    await page.setViewportSize(UPRIGHT);
    const sheet = await TYPED[what]!(page, site);
    await site.openKeyboard(UPRIGHT.height - 369);
    await page.keyboard.insertText(Array.from({ length: 12 }, (_, line) => `Item ${line + 1}`).join('\n'));
    // The page has gone up with every line.
    await page.waitForTimeout(800);
    await jumpAfterTurns(page);
    for (const [where, size, seen] of BOTH_WAYS) {
      await turnWithKeyboard(site, sheet, size, seen, where);
      const typed = await typedIn(page);
      expect(typed.bottom - typed.top, where).toBeGreaterThan(100);
      expectEndInSight(typed, seen, where);
    }
  });
}

for (const [caret, part] of [['end', 'last line'], ['start', 'middle']] as const) {
  test(`the ${part} of a text stays at its height when the phone is turned while somebody types at its ${caret}`, async ({ page, site }) => {
    await page.setViewportSize(UPRIGHT);
    const sheet = await open(page, site, 'pdf-sign');
    await goTo(sheet, 0.5);
    // On its side there has to be room above it for its buttons.
    await page.mouse.click(160, 450);
    await page.keyboard.insertText(Array.from({ length: 6 }, (_, line) => `Item ${line + 1}`).join('\n'));
    if (caret === 'start') await page.evaluate(() => (document.activeElement as HTMLTextAreaElement).setSelectionRange(0, 0));
    await page.keyboard.type('1');
    /** As a share of the way from the toolbar to the lower end of the window. */
    const height = async () => {
      const { top, bottom, line } = await typedIn(page);
      const start = await page.getByRole('toolbar').evaluate((element) => element.getBoundingClientRect().bottom);
      return { down: ((caret === 'end' ? bottom - line / 2 : (top + bottom) / 2) - start) / (page.viewportSize()!.height - start) };
    };
    const before = await height();
    for (const size of [TURNED, UPRIGHT]) {
      await turn(site, sheet, size);
      expect(await height()).toBeNear(before, 0.01);
    }
  });
}

test('the field that somebody has pressed last stays in sight when the phone is turned, also with no keyboard on the screen', async ({ page, site }) => {
  await page.setViewportSize(UPRIGHT);
  await site.open('/pdf-sign');
  await site.drop(await pdf('form.pdf', [{
    draw: (sheet, { doc }) => {
      for (const [name, y] of [['Name', 760], ['Place and date', 60]] as const) doc.getForm().createTextField(name).addToPage(sheet, { x: 60, y, width: 200, height: 24 });
    },
  }, 'Terms']));
  const field = (name: string) => page.getByRole('textbox', { name });
  await field('Name').click();
  // Whatever goes on in the page after a press is over by now.
  await page.waitForTimeout(300);
  await field('Place and date').click();
  await turn(site, page.getByRole('region', { name: 'Page 1' }), TURNED);
  expect(await placeOf(field('Place and date'))).toMatchObject({ isSeen: true });
});
