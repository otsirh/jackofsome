import { expect, pdf, png, test, type Page } from '@jackofsome/e2e';

// The keyboard of a phone covers the lower half of the window, and with it the place for a text that has just been opened there.

/**
 * The iPhone 17e: how much of the page is seen with the bars of Safari, how much of that its keyboard takes, and over that a
 * strip in which Safari keeps every press for itself.
 */
const [WIDTH, HEIGHT, KEYBOARD, STRIP] = [390, 699, 330, 18];

/** A sheet that is longer than the window, so there is a place at the lower end of the window for a text. */
const SHEETS = {
  annotate: () => png('scan.png', 390, 1400, '#ffffff'),
  'pdf-sign': () => pdf('contract.pdf', ['One', 'Two', 'Three']),
};

/** Where the text that is being typed stands in the window, with its buttons. */
const place = (page: Page) => page.locator('main textarea').evaluate((input) => {
  const parts = [input.parentElement!, ...input.parentElement!.querySelectorAll('button')].map((part) => part.getBoundingClientRect());
  return { top: Math.min(...parts.map(({ top }) => top)), bottom: Math.max(...parts.map(({ bottom }) => bottom)) };
});
const isAbove = async (page: Page) => {
  const { top, bottom } = await place(page);
  return top > 0 && bottom < HEIGHT - KEYBOARD - STRIP;
};

for (const [tool, sheet] of Object.entries(SHEETS)) {
  const openText = async (page: Page, y: number) => {
    await page.getByRole('button', { name: 'Text', exact: true }).click();
    await page.mouse.click(page.viewportSize()!.width / 2, y);
    await expect(page.locator('main textarea')).toBeFocused();
  };

  test(`a text low in the window comes above the keyboard of the phone, and every new line of it too: ${tool}`, async ({ page, site }) => {
    await page.setViewportSize({ width: WIDTH, height: HEIGHT });
    await site.open(`/${tool}`);
    await site.drop(await sheet());
    await openText(page, HEIGHT - 60);
    const opened = await place(page);
    // Nothing has come up yet, and nothing moves.
    expect(opened.bottom).toBeGreaterThan(HEIGHT - KEYBOARD);

    await site.openKeyboard(KEYBOARD);
    await expect.poll(() => isAbove(page), 'It is above the keyboard, where it can be pressed on').toBe(true);
    // No further than it has to be.
    await expect.poll(async () => (await place(page)).bottom).toBeGreaterThan(HEIGHT - KEYBOARD - STRIP - 10);
    for (const line of ['one', 'two', 'three', 'four']) {
      await page.keyboard.type(line);
      await page.keyboard.press('Enter');
    }
    await expect.poll(() => isAbove(page), 'The fifth line is above it as well').toBe(true);
  });

  for (const [when, onItsWay] of [['the keyboard has just come up', false], ['the page is on its way', true]] as const) {
    test(`it comes all the way up, although something above the work changes when ${when}: ${tool}`, async ({ page, site }) => {
      await page.setViewportSize({ width: WIDTH, height: HEIGHT });
      await site.open(`/${tool}`);
      await site.drop(await sheet());
      // Under a palm that rests on the glass the work is kept in its place in every frame. A font arrives, and a message takes one line more.
      await page.evaluate(() => {
        document.body.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 9, pointerType: 'touch', buttons: 1, bubbles: true }));
      });
      await openText(page, HEIGHT - 60);
      await page.evaluate((onItsWay) => {
        const from = scrollY;
        (onItsWay ? window : visualViewport!).addEventListener(onItsWay ? 'scroll' : 'resize', () => {
          if (!onItsWay || scrollY !== from) document.querySelector<HTMLElement>('main .notices')!.style.paddingTop = '24px';
        });
      }, onItsWay);
      await site.openKeyboard(KEYBOARD);
      await expect.poll(() => isAbove(page)).toBe(true);
      await site.comeToRest();
      expect((await place(page)).bottom, 'and no further than it has to be').toBeGreaterThan(HEIGHT - KEYBOARD - STRIP - 10);
    });
  }

  test(`it comes above all of the keyboard, although that gets a line of suggestions once the page is on its way: ${tool}`, async ({ page, site }) => {
    await page.setViewportSize({ width: WIDTH, height: HEIGHT });
    await site.open(`/${tool}`);
    await site.drop(await sheet());
    await openText(page, HEIGHT - 60);
    await page.evaluate((height) => {
      const from = scrollY;
      const grow = () => {
        if (scrollY === from) return;
        window.removeEventListener('scroll', grow);
        Object.defineProperty(visualViewport, 'height', { configurable: true, value: height });
        visualViewport!.dispatchEvent(new Event('resize'));
      };
      window.addEventListener('scroll', grow);
    }, HEIGHT - KEYBOARD);
    await site.openKeyboard(KEYBOARD - 60);
    await expect.poll(() => isAbove(page)).toBe(true);
    await site.comeToRest();
    expect((await place(page)).bottom, 'and no further than it has to be').toBeGreaterThan(HEIGHT - KEYBOARD - STRIP - 10);
  });

  for (const work of [90, 150]) test(`it comes above the keyboard on a slow phone too, where the page has to work for ${work} ms for every frame: ${tool}`, async ({ page, site }) => {
    await page.setViewportSize({ width: WIDTH, height: HEIGHT });
    await site.open(`/${tool}`);
    await site.drop(await sheet());
    await openText(page, HEIGHT - 60);
    await page.evaluate((ms) => {
      const work = () => {
        const end = performance.now() + ms;
        while (performance.now() < end);
        requestAnimationFrame(work);
      };
      work();
    }, work);
    await site.openKeyboard(KEYBOARD);
    await expect.poll(() => isAbove(page)).toBe(true);
  });

  test(`it glides there in one go, although an iPhone says a height on the way that is a 64th of a pixel lower: ${tool}`, async ({ page, site }) => {
    await page.setViewportSize({ width: WIDTH, height: HEIGHT });
    await site.open(`/${tool}`);
    await site.drop(await sheet());
    await openText(page, HEIGHT - 60);
    const seen = await page.evaluateHandle((height) => {
      const seen = { asked: 0, hairs: 0, askedByHair: 0 };
      const scrollTo = window.scrollTo.bind(window);
      window.scrollTo = ((options: ScrollToOptions) => {
        seen.asked++;
        scrollTo(options);
      }) as typeof window.scrollTo;
      // It does so wherever the page stands on a third of a pixel.
      window.addEventListener('scroll', () => {
        const before = seen.asked;
        for (const hair of [1 / 64, 0]) {
          Object.defineProperty(visualViewport, 'height', { configurable: true, value: height - hair });
          visualViewport!.dispatchEvent(new Event('resize'));
        }
        seen.hairs++;
        // Each time the page would set out from a stand once more.
        seen.askedByHair += seen.asked - before;
      });
      return seen;
    }, HEIGHT - KEYBOARD);
    await site.openKeyboard(KEYBOARD);
    await expect.poll(() => isAbove(page)).toBe(true);
    await site.comeToRest();
    const { hairs, askedByHair } = await seen.jsonValue();
    expect(hairs, 'It was on its way').toBeGreaterThan(0);
    expect(askedByHair).toBe(0);
  });

  test(`a long text that is pasted comes up to its last line, although the browser goes there as well: ${tool}`, async ({ page, site }) => {
    await page.setViewportSize({ width: WIDTH, height: HEIGHT });
    await site.open(`/${tool}`);
    await site.drop(await (tool === 'annotate' ? png('scan.png', 390, 3000, '#ffffff') : pdf('plan.pdf', [{ size: [595, 4800] }])));
    await openText(page, HEIGHT - 60);
    await site.openKeyboard(KEYBOARD);
    await expect.poll(() => isAbove(page)).toBe(true);
    await site.comeToRest();
    const frame = () => page.locator('[data-draft]').evaluate((frame) => frame.getBoundingClientRect().toJSON() as DOMRect);
    const { top, height } = await frame();
    // It ends beyond the window. The browser goes there by itself, and knows nothing of the keyboard. Firefox does so a moment later than the others.
    await page.keyboard.insertText(Array.from({ length: Math.ceil((HEIGHT - top) / height) + 5 }, (_, line) => `${line + 1}`).join('\n'));
    await expect.poll(async () => (await frame()).bottom).toBeLessThan(HEIGHT - KEYBOARD - STRIP);
    await site.comeToRest();
    expect((await frame()).bottom, 'and no further than it has to be').toBeGreaterThan(HEIGHT - KEYBOARD - STRIP - 10);
  });

  test(`whoever scrolls on with a finger as the keyboard comes up is not brought back: ${tool}`, async ({ page, site }) => {
    await page.setViewportSize({ width: WIDTH, height: HEIGHT });
    await site.open(`/${tool}`);
    await site.drop(await sheet());
    await openText(page, HEIGHT - 60);
    const { top } = await place(page);
    await page.evaluate(() => visualViewport!.addEventListener('resize', () => {
      // That is how a page hears that the browser has taken a finger for scrolling.
      document.body.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 9, pointerType: 'touch', bubbles: true }));
      window.scrollBy({ top: 20, behavior: 'instant' });
    }));
    await site.openKeyboard(KEYBOARD);
    await page.waitForTimeout(600);
    expect((await place(page)).top).toBeCloseTo(top - 20, 0);
  });

  test(`the page does not move under a finger, and the text comes up once that has been lifted: ${tool}`, async ({ page, site }) => {
    await page.setViewportSize({ width: WIDTH, height: HEIGHT });
    await site.open(`/${tool}`);
    await site.drop(await sheet());
    await openText(page, HEIGHT - 60);
    const touch = (type: string) => page.evaluate((type) => {
      document.body.dispatchEvent(new PointerEvent(type, { pointerId: 9, pointerType: 'touch', bubbles: true }));
    }, type);
    // Where a browser glides nowhere, as on Windows without its animations, the page may have got there before the finger comes.
    const pressedAt = await page.evaluateHandle(() => {
      const pressedAt = { scrollY: 0 };
      addEventListener('pointerdown', () => (pressedAt.scrollY = scrollY), true);
      return pressedAt;
    });
    const expectOnlyAfterIt = async (keyboard: number) => {
      await site.openKeyboard(keyboard);
      await page.waitForTimeout(500);
      expect(await pressedAt.evaluate((pressedAt) => scrollY - pressedAt.scrollY)).toBeCloseTo(0, 0);
      await touch('pointerup');
      await expect.poll(async () => (await place(page)).bottom).toBeLessThan(HEIGHT - keyboard - STRIP);
      await site.comeToRest();
    };
    await touch('pointerdown');
    await expectOnlyAfterIt(KEYBOARD - 60);
    // Many press twice where once is enough. The second time the keyboard is just there.
    await page.evaluate(() => visualViewport!.addEventListener('resize', () => {
      document.body.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 9, pointerType: 'touch', bubbles: true }));
    }));
    await expectOnlyAfterIt(KEYBOARD);
  });

  test(`it comes up also after a finger of which nobody says that it was lifted: ${tool}`, async ({ page, site }) => {
    await page.setViewportSize({ width: WIDTH, height: HEIGHT });
    await site.open(`/${tool}`);
    await site.drop(await sheet());
    await openText(page, HEIGHT - 60);
    const input = page.locator('main textarea');
    // Once on the cursor. That brings up the menu of the system, and Safari on an iPhone tells of nothing but the press.
    await input.evaluate((input) => input.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 9, pointerType: 'touch', bubbles: true })));
    // "Paste" in that menu. Then something above the work changes, as soon as the page is on its way.
    await input.evaluate((input) => input.dispatchEvent(new ClipboardEvent('paste', { clipboardData: new DataTransfer(), bubbles: true })));
    await page.evaluate(() => addEventListener('scroll', () => window.scrollBy({ top: -40, behavior: 'instant' }), { once: true }));
    await site.openKeyboard(KEYBOARD);
    await expect.poll(async () => (await place(page)).bottom).toBeLessThan(HEIGHT - KEYBOARD - STRIP);
  });

  test(`where only a part of a pixel is still covered, nothing is moved with every letter: ${tool}`, async ({ page, site }) => {
    await page.setViewportSize({ width: WIDTH, height: HEIGHT });
    await site.open(`/${tool}`);
    await site.drop(await sheet());
    await openText(page, HEIGHT - 60);
    // As Safari does it, which cuts off the fractions.
    const asked = await page.evaluateHandle(() => {
      const asked: number[] = [];
      const scrollTo = window.scrollTo.bind(window);
      window.scrollTo = (({ top }: ScrollToOptions) => {
        asked.push(top!);
        scrollTo({ top: Math.floor(top!), behavior: 'instant' });
      }) as typeof window.scrollTo;
      return asked;
    });
    await site.openKeyboard(KEYBOARD + 0.5);
    await expect.poll(() => asked.evaluate((asked) => asked.length), 'It is brought up').toBeGreaterThan(0);
    await page.keyboard.type('a');
    await page.waitForTimeout(200);
    const before = await asked.evaluate((asked) => asked.length);
    await page.keyboard.type('few more letters');
    await page.waitForTimeout(200);
    expect(await asked.evaluate((asked, before) => asked.slice(before), before)).toEqual([]);
  });

  test(`a text that has room above the keyboard stays where it is, whatever is typed into it: ${tool}`, async ({ page, site }) => {
    await page.setViewportSize({ width: WIDTH, height: HEIGHT });
    await site.open(`/${tool}`);
    await site.drop(await sheet());
    // The page could move both ways here.
    await expect.poll(() => page.evaluate(() => {
      window.scrollTo({ top: 300, behavior: 'instant' });
      return scrollY;
    })).toBe(300);
    await openText(page, 260);
    const { top } = await place(page);
    await site.openKeyboard(KEYBOARD);
    await page.waitForTimeout(500);
    expect((await place(page)).top, 'when the keyboard has come up').toBeCloseTo(top, 0);
    await page.keyboard.type('one');
    await page.waitForTimeout(500);
    expect((await place(page)).top, 'after some letters').toBeCloseTo(top, 0);
  });

  test(`on a phone that lies on its side the line itself is seen, however little is left above the keyboard: ${tool}`, async ({ page, site }) => {
    const [height, left] = [330, 40];
    await page.setViewportSize({ width: 844, height });
    await site.open(`/${tool}`);
    await site.drop(await sheet());
    await openText(page, height - 40);
    await site.openKeyboard(height - left);
    const middle = () => page.locator('main textarea').evaluate((input) => {
      const { top, bottom } = input.getBoundingClientRect();
      return (top + bottom) / 2;
    });
    await expect.poll(middle).toBeLessThan(left - 8);
    expect(await middle()).toBeGreaterThan(8);
  });

  test(`whoever looks at another place is not taken back to the text by the bars of the browser: ${tool}`, async ({ page, site }) => {
    await page.setViewportSize({ width: WIDTH, height: HEIGHT });
    await site.open(`/${tool}`);
    await site.drop(await sheet());
    const scrollTo = (top: number) => page.evaluate((top) => {
      window.scrollTo({ top, behavior: 'instant' });
      return scrollY;
    }, top);
    // Only once the file is open there is so much of the page.
    await expect.poll(() => scrollTo(500)).toBe(500);
    await openText(page, HEIGHT - 400);
    await site.openKeyboard(KEYBOARD);
    // Back to the beginning. The text is now further down than the window reaches.
    await scrollTo(0);
    expect((await place(page)).top).toBeGreaterThan(HEIGHT);
    await site.openKeyboard(KEYBOARD + 45);
    await page.waitForTimeout(1000);
    expect(await page.evaluate(() => scrollY)).toBe(0);
  });
}
