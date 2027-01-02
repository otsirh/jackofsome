import { expect, jpeg, pdf, readPdf, test, type Page } from '@jackofsome/e2e';

const three = () => pdf('three.pdf', ['One', 'Two', 'Three']);
const AS_OPENED = ['1 three.pdf, p. 1', '2 three.pdf, p. 2', '3 three.pdf, p. 3'];

/** The pages in the order they are shown, each with its number and where it comes from. */
const pages = (page: Page) => page.getByRole('listitem');
/** What shows how far a page is turned. */
const picture = (page: Page, number: number) => pages(page).nth(number - 1).locator('[style*="rotate"]');
/** By its whole name: "Rotate" is for all the chosen pages, and "Rotate: Page 1" for one. */
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

const sixTimes = async (page: Page, keys: string) => {
  for (let time = 0; time < 6; time++) await page.keyboard.press(keys);
};

const WAYS = {
  'the buttons': {
    press: (page: Page, name: string) => button(page, name).click(),
    // All in one place, whatever may be there after the first few.
    undo: (page: Page) => button(page, 'Undo').click({ clickCount: 6 }),
    redo: (page: Page) => button(page, 'Redo').click({ clickCount: 6 }),
  },
  'the keyboard alone': {
    press: (page: Page, name: string) => button(page, name).press('Enter'),
    undo: (page: Page) => sixTimes(page, 'ControlOrMeta+z'),
    redo: (page: Page) => sixTimes(page, 'ControlOrMeta+Shift+z'),
  },
};

for (const [way, { press, undo, redo }] of Object.entries(WAYS)) {
  test(`undo pressed too often stops at the pages as they were opened, and redo leads all the way back, with ${way}`, async ({ page, site }) => {
    await site.open('/pdf-pages');
    await site.give(await three());
    await press(page, 'Rotate: Page 1');
    await press(page, 'Move later: Page 1');
    await press(page, 'Delete: Page 3');
    await expect(pages(page)).toHaveText(['1 three.pdf, p. 2', '2 three.pdf, p. 1']);

    await undo(page);
    await expect(pages(page)).toHaveText(AS_OPENED);
    await expect(picture(page, 1)).toHaveCSS('rotate', '0deg');
    await expect(button(page, 'Undo')).toBeDisabled();
    await expect(button(page, 'Redo')).toBeEnabled();

    await redo(page);
    await expect(button(page, 'Redo')).toBeDisabled();
    const saved = await site.download(() => press(page, 'Download PDF'));
    expect((await readPdf(saved)).pages.map(({ text, rotate }) => [text, rotate])).toEqual([['Two', 0], ['One', 90]]);
  });
}

test('a file added later is a step of its own, and what was undone before it can still be redone', async ({ page, site }) => {
  await site.open('/pdf-pages');
  await site.give(await three());
  await button(page, 'Rotate: Page 1').click();
  await button(page, 'Undo').click();
  await site.pick(await pdf('annex.pdf', ['Annex']), button(page, 'Add files'));
  await expect(pages(page)).toHaveText([...AS_OPENED, '4 annex.pdf']);

  await button(page, 'Undo').click();
  await expect(pages(page)).toHaveText(AS_OPENED);
  await expect(button(page, 'Undo')).toBeDisabled();
  await button(page, 'Redo').click();
  await button(page, 'Redo').click();
  await expect(pages(page)).toHaveText([...AS_OPENED, '4 annex.pdf']);
  await expect(picture(page, 1)).toHaveCSS('rotate', '90deg');
});

test('leaving asks about pages that only undo would bring back, and not about those that were downloaded', async ({ page, site }) => {
  const questions: string[] = [];
  page.on('dialog', (dialog) => {
    questions.push(dialog.message());
    return dialog.dismiss();
  });
  const leave = () => page.getByRole('link', { name: 'jackofsome' }).click();
  await site.open('/pdf-pages');
  await site.give(await three());
  await button(page, 'Rotate: Page 1').click();
  await button(page, 'Undo').click({ clickCount: 6 });
  await leave();
  await expect.poll(() => questions).toEqual(['Your pages have not been downloaded. Discard them?']);

  await button(page, 'Redo').click();
  await button(page, 'Select all').click();
  await button(page, 'Delete').click();
  await expect(page.getByText('No pages left.')).toBeVisible();
  await leave();
  await expect.poll(() => questions).toHaveLength(2);

  await button(page, 'Undo').click();
  await site.download(button(page, 'Download PDF'));
  await leave();
  await expect(page).toHaveURL('/');
  expect(questions).toHaveLength(2);
});

test('no photo is lost to a button that is pressed while they open', async ({ page, site }) => {
  // A press could throw a photo away in the moment between its coming in and its showing on the page, which is far too short
  // to be met by chance. But React leaves its drawing to `setImmediate`, where there is one, and this one lets a press go first.
  await page.addInitScript(() => Object.assign(window, {
    setImmediate: (draw: () => void) => setTimeout(() => {
      dispatchEvent(new Event('drawing'));
      draw();
    }),
  }));
  const photos = Array.from({ length: 20 }, (_, index) => jpeg(`${index + 1}.jpg`, 40, 30));
  await site.open('/pdf-pages');
  await site.give(photos[0]!);
  await button(page, 'Rotate: Page 1').evaluate((rotate: HTMLElement) => addEventListener('drawing', () => rotate.click()));
  await site.pick(photos.slice(1), button(page, 'Add files'));
  await expect(pages(page)).toHaveText(photos.map(({ name }, index) => `${index + 1} ${name}`));
});

/**
 * Runs in the page. Long work pauses now and then, so that the page can take a click: it sends itself a message, and goes
 * on when that comes. From now on it does not come, until what this returns is called.
 */
function holdNextPause(): () => void {
  const { MessageChannel } = window;
  const held: (() => void)[] = [];
  window.MessageChannel = class extends MessageChannel {
    constructor() {
      super();
      const { port2 } = this;
      port2.postMessage = (message: unknown) => void held.push(() => MessagePort.prototype.postMessage.call(port2, message));
    }
  };
  return () => {
    window.MessageChannel = MessageChannel;
    for (const send of held) send();
  };
}

test('whoever leaves while the file is being made gets no file, and nothing goes wrong', async ({ page, site }) => {
  page.on('dialog', (dialog) => dialog.accept());
  // So many pages that the work on them pauses.
  const long = await pdf('long.pdf', Array.from({ length: 100 }, (_, index) => `Page ${index + 1}`));
  await site.open('/pdf-pages');
  await site.give(long);
  await expect(pages(page)).toHaveCount(100);

  const goOn = await page.evaluateHandle(holdNextPause);
  await button(page, 'Download PDF').click();
  await expect(button(page, 'Download PDF')).toHaveText('Saving…');
  await page.getByRole('link', { name: 'jackofsome' }).click();
  // The address is another one before the page is: until then the tool is still there, and so is whoever waits for the file.
  const back = page.getByRole('link', { name: 'Organize PDF pages' });
  await expect(back).toBeVisible();
  await goOn.evaluate((goOn) => goOn());

  // Now it has all the time it needs: the same work is done once more, from the start. Should the one that was left still
  // give a file, or write an error to the console, this test fails like any other.
  await back.click();
  // The home page takes files too, and is still there for a moment.
  await expect(page).toHaveTitle('Organize PDF pages · jackofsome');
  await site.give(long);
  await expect(pages(page)).toHaveCount(100);
  await site.download(button(page, 'Download PDF'));
});
