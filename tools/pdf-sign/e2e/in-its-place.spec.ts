import { expect, jpeg2000, loseFiles, pdf, rawPages, rawPdf, stream, test, type Locator, type Page, type Site, type TestFile } from '@jackofsome/e2e';

const WIDTH = 595;

/** The top of a page, where things are placed. */
const layer = (page: Page, number = 1) => page.getByRole('region', { name: `Page ${number}`, exact: true }).locator('[data-tool]');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

/** Opens three pages. Arabic has a font of its own, and that does not arrive until it is let through, or lost. */
async function openContract(page: Page, site: Site, contract?: TestFile): Promise<(isLost?: boolean) => void> {
  let letThrough: (isLost?: boolean) => void = () => {};
  const free = new Promise<boolean | undefined>((resolve) => (letThrough = resolve));
  await page.route(/NotoSansArabic/, async (route) => ((await free) ? route.abort() : route.continue()));
  await site.open('/pdf-sign');
  await site.drop(contract ?? await pdf('contract.pdf', ['', '', '']));
  return letThrough;
}

/** Writes on a page, that far from its top in points. */
async function write(page: Page, site: Site, y: number, text: string, number = 1): Promise<Locator> {
  await button(page, 'Text').click();
  await site.clickAt(layer(page, number), [120, y], WIDTH);
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
  return page.getByRole('application', { name: text });
}

/** From now on no file can be handed over, and a message says so. */
async function leaveNoRoom(page: Page, site: Site) {
  site.expectError(/No room for a file/);
  await page.evaluate(() => {
    HTMLAnchorElement.prototype.click = () => {
      throw new Error('No room for a file');
    };
  });
}

/** Longer than a page takes to move by itself. */
const settle = (page: Page) => page.waitForTimeout(1000);

test('a text that is dragged while a message comes lands where it is let go', async ({ page, site }) => {
  const letThrough = await openContract(page, site);
  await write(page, site, 60, 'سلام');
  const text = await write(page, site, 100, 'Sofia');
  /** Where it is on the page, in points. */
  const place = async () => {
    const [inner, outer] = [(await text.boundingBox())!, (await layer(page).boundingBox())!];
    return { x: ((inner.x - outer.x) * WIDTH) / outer.width, y: ((inner.y - outer.y) * WIDTH) / outer.width };
  };
  await leaveNoRoom(page, site);

  await button(page, 'Download PDF').click();
  await page.getByText('Loading font…', { exact: true }).waitFor();
  const before = await place();
  await site.drag(layer(page), [130, 100], [230, 180], WIDTH, async () => {
    letThrough();
    await button(page, 'Download PDF').waitFor();
    await settle(page);
  });
  await expect(page.getByText('The file could not be saved.').first()).toBeInViewport();
  // Two points are about a pixel on a phone.
  expect(await place()).toBeNear({ x: before.x + 100, y: before.y + 80 }, 2);
});

test('whoever is at another page by then is not taken back to a text that cannot be saved', async ({ page, site }) => {
  const letThrough = await openContract(page, site);
  await write(page, site, 60, 'سلام 👍');
  await button(page, 'Select').click();
  await button(page, 'Download PDF').click();
  await page.getByText('Loading font…', { exact: true }).waitFor();
  await site.clickAt(layer(page, 3), [300, 100], WIDTH);
  const before = (await layer(page, 3).boundingBox())!;
  letThrough();
  await expect(page.getByRole('alert')).toContainText('👍');
  await settle(page);
  expect(await layer(page, 3).boundingBox()).toBeNear(before);
});

test('a message that comes while somebody types is not under the keyboard of the phone', async ({ page, site }) => {
  const letThrough = await openContract(page, site);
  await write(page, site, 60, 'سلام');
  await leaveNoRoom(page, site);
  await button(page, 'Select').click();
  await button(page, 'Download PDF').click();
  await page.getByText('Loading font…', { exact: true }).waitFor();
  await site.clickAt(layer(page, 3), [300, 100], WIDTH);

  const { height } = page.viewportSize()!;
  await site.openKeyboard(300);
  letThrough();
  const message = page.locator('.notice-unseen');
  await expect(message).toContainText('The file could not be saved.');
  const end = async () => {
    const box = (await message.boundingBox())!;
    return Math.round(box.y + box.height);
  };
  expect(await end()).toBe(height - 300 - 16);
  for (const keyboard of [340, 0]) {
    await site.openKeyboard(keyboard);
    await expect.poll(end).toBe(height - keyboard - 16);
  }
});

/** From where to where the text that is being typed reaches with its buttons, and the messages that float over the page. */
async function reaches(page: Page) {
  const reach = async (parts: Locator) => {
    const boxes = await Promise.all((await parts.all()).map(async (part) => (await part.boundingBox())!));
    return { top: Math.min(...boxes.map(({ y }) => y)), bottom: Math.max(...boxes.map(({ y, height }) => y + height)) };
  };
  return {
    text: await reach(page.locator('[data-draft], [data-draft] button')),
    message: await reach(page.locator('.notice-unseen')),
    missing: await reach(page.locator('.notice-afloat')),
  };
}
const areApart = (one: { top: number; bottom: number }, other: { top: number; bottom: number }) => one.top >= other.bottom || one.bottom <= other.top;

test('a message that comes while somebody types lies neither over the text nor over its buttons', async ({ page, site }) => {
  const [height, keyboard] = [699, 330];
  await page.setViewportSize({ width: 390, height });
  const letThrough = await openContract(page, site);
  await write(page, site, 60, 'سلام');
  await button(page, 'Download PDF').click();
  await page.getByText('Loading font…', { exact: true }).waitFor();
  await site.clickAt(layer(page, 2), [120, 400], WIDTH);
  await page.keyboard.type('So');
  await site.openKeyboard(keyboard);
  site.expectError(/NotoSansArabic|Failed to load|because of TypeError/);
  letThrough(true);
  const message = page.locator('.notice-unseen');
  await expect(message).toContainText('The file has not been saved yet.');

  /** The person sees all of the message, between the toolbar and so far from the top of the window. */
  const expectBoth = async (seen: number, where: string) => {
    const toolbar = (await page.getByRole('toolbar', { name: 'contract.pdf' }).boundingBox())!;
    await expect.poll(async () => {
      const { text, message } = await reaches(page);
      return {
        isApart: areApart(message, text),
        isSeen: message.top >= toolbar.y + toolbar.height && message.bottom <= seen,
      };
    }, `The text is ${where}`).toEqual({ isApart: true, isSeen: true });
  };
  /** Somebody moves the page and types on. */
  const moveTo = async (middle: number) => {
    await page.evaluate((middle) => {
      const { top, bottom } = document.querySelector('[data-draft]')!.getBoundingClientRect();
      window.scrollBy({ top: (top + bottom) / 2 - middle, behavior: 'instant' });
    }, middle);
    await page.keyboard.type('f');
    await settle(page);
  };
  const seen = height - keyboard;
  for (const [where, middle] of [['in the middle', seen / 2], ['at the lower end', seen - 40], ['near the toolbar', 180]] as const) {
    await moveTo(middle);
    await expectBoth(seen, where);
  }

  // It does not go to and fro: where it has gone to make way, it stays as long as it has room there.
  await site.openKeyboard(0);
  await moveTo(height - 40);
  await expectBoth(height, 'at the lower end of the window');
  const { top } = (await reaches(page)).message;
  await moveTo(height / 2);
  await expectBoth(height, 'in the middle of the window');
  expect((await reaches(page)).message.top).toBe(top);

  // On a phone that lies on its side there is hardly room for the line itself. The message waits under the keyboard.
  await page.setViewportSize({ width: 844, height: 330 });
  await site.openKeyboard(290);
  await page.keyboard.type('i');
  await expect.poll(async () => (await reaches(page)).message.top).toBeGreaterThan(330 - 290);
  await site.openKeyboard(0);
  await expectBoth(330, 'in a low window');
});

test('what the keyboard has come to is not hidden under a message', async ({ page, site }) => {
  const letThrough = await openContract(page, site);
  const text = await write(page, site, 500, 'سلام', 3);
  await leaveNoRoom(page, site);
  await button(page, 'Select').click();
  await button(page, 'Download PDF').click();
  await page.getByText('Loading font…', { exact: true }).waitFor();
  // Whoever goes on at the page before that comes from there to the text, and it comes into sight at the lower end of the window.
  await site.clickAt(layer(page, 2), [300, 100], WIDTH);
  letThrough();
  const message = page.locator('.notice-unseen');
  await expect(message).toContainText('The file could not be saved.');
  await expect(text).not.toBeInViewport();
  await site.tabTo(text);
  await expect(text).toBeInViewport({ ratio: 1 });
  await expect.poll(async () => {
    const [over, under] = [(await message.boundingBox())!, (await text.boundingBox())!];
    return over.y >= under.y + under.height || over.y + over.height <= under.y;
  }).toBe(true);
  await expect(message).toBeInViewport({ ratio: 1 });
});

test('of two messages one stands above the other, and neither lies over what somebody types', async ({ page, site }) => {
  const [height, keyboard] = [699, 330];
  await page.setViewportSize({ width: 390, height });
  site.expectError(/^Missing file: .*\/tool-assets\//);
  await loseFiles(page, /\/tool-assets\//, 'the home page');
  const picture = stream('q 64 0 0 64 300 642 cm /Picture Do Q');
  const letThrough = await openContract(page, site, rawPdf('contract.pdf', {
    ...rawPages(['', '', '']), 3: '<< /XObject << /Picture 35 0 R >> >>', 5: picture, 7: picture, 9: picture, 35: jpeg2000(),
  }));
  const [missing, message] = [page.locator('.notice-afloat'), page.locator('.notice-unseen')];
  await expect(missing).toContainText('Part of the site did not load.');
  await write(page, site, 60, 'سلام');
  await leaveNoRoom(page, site);
  await button(page, 'Download PDF').click();
  await page.getByText('Loading font…', { exact: true }).waitFor();
  await site.clickAt(layer(page, 2), [120, 300], WIDTH);
  await page.keyboard.type('Sofia');
  letThrough();
  await expect(message).toContainText('The file could not be saved.');
  const expectApart = async (where: string) => {
    await expect.poll(async () => {
      const { text, message, missing } = await reaches(page);
      return [areApart(message, text), areApart(missing, text), areApart(message, missing)];
    }, where).toEqual([true, true, true]);
  };
  await expectApart('Without a keyboard');
  for (const one of [missing, message]) await expect(one).toBeInViewport({ ratio: 1 });

  await site.openKeyboard(keyboard);
  await expectApart('Over the keyboard');
  // One of the two has room there.
  await expect.poll(async () => {
    const { message, missing } = await reaches(page);
    return Math.min(message.bottom, missing.bottom);
  }).toBeLessThan(height - keyboard);
});
