import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import type { CDPSession, Locator, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import type { Lang } from '@jackofsome/kit';
import { findBarriers, findFaded } from './accessibility.ts';
import { pressLikeAReader } from './reader.ts';
import { asList, fileType, forPage, toPayload, type TestFile } from './files.ts';
import { findMisfits } from './fitting.ts';
import type { Guard } from './guard.ts';
import { Hands } from './hands.ts';

export type Scheme = 'light' | 'dark';

export interface OpenOptions {
  /** The language this person chose earlier. Left out, the site goes by the browser, which asks for English. */
  lang?: Lang;
  /** The colours the system asks for. */
  scheme?: Scheme;
  /** What earlier visits left in localStorage. */
  storage?: Record<string, string>;
}

/** Across and down, from the top left corner. */
export type Place = [x: number, y: number];

/** Sheets of paper in the pixels of a page, of which there are 96 to the inch. */
const SHEETS = { A4: { width: 794, height: 1123 }, A5: { width: 559, height: 794 }, Letter: { width: 816, height: 1056 } };

/** What a person does with the site, whichever tool is open. */
export class Site {
  /** What an input method shows in a text box and the person has not accepted yet. */
  private composed = '';
  /** What gives the page another screen, only as long as this is there. */
  private screen: CDPSession | undefined;

  constructor(private readonly page: Page, private readonly guard: Guard, private readonly isPhone = false) {}

  /** Opens an address, such as `/resize`, waits for the tool, and makes sure that it came in the language and the colours asked for. */
  async open(address = '/', { lang, scheme = 'light', storage = {} }: OpenOptions = {}): Promise<void> {
    const saved = lang ? { ...storage, 'jackofsome:shell:lang': lang } : storage;
    await this.page.emulateMedia({ colorScheme: scheme });
    // Before the first line of the site runs, and only this time: what the person changes later has to last.
    const script = await this.page.addInitScript((entries) => {
      for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
    }, saved);
    await this.page.goto(address);
    await script.dispose();
    // The top of the page comes first, and the main part after it: a tool, or that there is no such page, or that something
    // went wrong. What says "Loading…" until then is no main part.
    await this.page.locator('main').waitFor();
    // Asked of the page itself: a test that only believes it is in Arabic, or in the dark, checks nothing.
    expect(await this.looks(), 'The language and the colours of the page').toEqual(looksIn(lang ?? 'en', scheme));
    // Text moves when its font arrives, and a click aimed before that would miss.
    await this.page.evaluate(() => document.fonts.ready.then(() => {}));
  }

  /** Clicks a link to another part of the site and waits until that is there. Right after the click the page before still takes what is dropped. */
  async follow(name: string): Promise<void> {
    const before = (await this.page.locator('main').elementHandle())!;
    await this.page.getByRole('link', { name }).click();
    await before.waitForElementState('hidden');
    await this.page.locator('main').waitFor();
  }

  /** Chooses a language from the menu at the top. Whatever is on the page stays there. */
  async chooseLanguage(lang: Lang): Promise<void> {
    const { scheme } = await this.looks();
    await this.languageMenu.selectOption(lang);
    await expect.poll(() => this.looks(), 'The language and the colours of the page').toEqual(looksIn(lang, scheme));
  }

  /** The system changes its colours while the page is open. */
  async chooseScheme(scheme: Scheme): Promise<void> {
    const { lang } = await this.looks();
    await this.page.emulateMedia({ colorScheme: scheme });
    await expect.poll(() => this.looks(), 'The language and the colours of the page').toEqual(looksIn(lang, scheme));
  }

  get languageMenu(): Locator {
    return this.page.locator('.shell-lang select');
  }

  /** Gives files to the page the way its file picker does. Name a part of the page if it has more than one picker. */
  async give(files: TestFile | TestFile[], within: Locator | Page = this.page): Promise<void> {
    await within.locator('input[type=file]').setInputFiles(asList(files).map(toPayload));
  }

  /**
   * Gives the page files from the disk, where a page reads them only when it needs them. What this returns takes them away
   * from there, or only the one with this name.
   */
  async giveFromDisk(files: TestFile | TestFile[], within: Locator | Page = this.page): Promise<(name?: string) => Promise<void>> {
    const paths = await Promise.all(asList(files).map(async ({ name, bytes }) => {
      const path = test.info().outputPath(name);
      await writeFile(path, bytes);
      return path;
    }));
    await within.locator('input[type=file]').setInputFiles(paths);
    return async (name) => {
      for (const path of paths) if (name === undefined || basename(path) === name) await rm(path);
    };
  }

  /**
   * Clicks a button that opens the system's file picker, or does something else that opens it, and chooses the files there.
   * `meanwhile` is what happens while it is open.
   */
  async pick(files: TestFile | TestFile[], action: Locator | (() => Promise<unknown>), meanwhile?: () => Promise<unknown>): Promise<void> {
    const [picker] = await Promise.all([this.page.waitForEvent('filechooser'), typeof action === 'function' ? action() : action.click()]);
    await meanwhile?.();
    await picker.setFiles(asList(files).map(toPayload));
  }

  /**
   * For a person who has only a keyboard: from the next page on, the test fails if the page hears of a mouse or a finger.
   * On Linux and on Windows, Chromium tells every new page where the mouse is, although nobody has moved it. So a movement
   * counts only from the first key on.
   */
  async putMouseAway(): Promise<void> {
    await this.page.addInitScript(() => {
      let hasBegun = false;
      window.addEventListener('keydown', () => (hasBegun = true), true);
      for (const type of ['pointermove', 'pointerdown', 'mousemove', 'mousedown', 'touchstart', 'wheel']) {
        window.addEventListener(type, () => {
          if (hasBegun || !type.endsWith('move')) console.error(`There is no mouse here, and the page hears of a ${type}`);
        }, true);
      }
    });
  }

  /**
   * Goes to something on the page with the Tab key, and with Shift if it lies further back. Safari stops at buttons
   * only with Option held down as well, unless the person has set it to always stop there.
   */
  async tabTo(target: Locator): Promise<void> {
    await target.waitFor();
    // Until then the key passes it by.
    await expect(target).toBeEnabled();
    const isSafari = this.page.context().browser()!.browserType().name() === 'webkit';
    const isBack = await target.evaluate((element) => Boolean(document.activeElement!.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_PRECEDING));
    const keys = `${isBack ? 'Shift+' : ''}${isSafari ? 'Alt+' : ''}Tab`;
    for (let stops = 0; stops < 100; stops++) {
      if (await target.evaluate((element) => element === document.activeElement)) return;
      await this.page.keyboard.press(keys);
    }
    throw new Error(`Nobody gets to ${target} with ${keys}`);
  }

  /** Zooms the browser: the page has less room, and the screen more pixels for each of its own. Only Chromium lets a test do this. */
  async zoom(factor: number): Promise<void> {
    const { width, height } = this.page.viewportSize()!;
    await this.changeScreen(width / factor, height / factor, factor);
  }

  /**
   * Drags the window to a screen with so many pixels for one of the page. Only Chromium lets a test do this, and it tells the
   * page of the new screen only if the window gets another size as well. So that gets a little lower, and stays as wide as it was.
   */
  async moveToScreen(ratio: number): Promise<void> {
    const { width, height } = this.page.viewportSize()!;
    await this.changeScreen(width, height - ratio, ratio);
  }

  /**
   * Brings up the keyboard of a phone, so many pixels high, or takes it away again with 0. The window stays as it is, and less
   * of it is seen. No browser lets a test open a real one, so the page is only told of it, and nothing covers what lies there.
   */
  async openKeyboard(height: number): Promise<void> {
    await this.page.evaluate((height) => {
      Object.defineProperty(visualViewport, 'height', { configurable: true, value: innerHeight - height });
      visualViewport!.dispatchEvent(new Event('resize'));
    }, height);
  }

  /** Waits until the page has stood still for some frames. On a slow computer that takes longer than any time one could think of. */
  comeToRest(): Promise<void> {
    return this.page.evaluate(comeToRest);
  }

  /**
   * How many times as long as usual this computer needs for what a page does by itself, and never less than once. A limit in milliseconds
   * is multiplied by it, or a slow computer would fail where nothing holds the page. To be asked before the page has much to do.
   */
  async slowness(): Promise<number> {
    const engine = this.page.context().browser()!.browserType().name() as keyof typeof USUAL_TIME;
    return Math.max(1, (await this.page.evaluate(layOutText)) / USUAL_TIME[engine]);
  }

  private async changeScreen(width: number, height: number, deviceScaleFactor: number): Promise<void> {
    this.screen ??= await this.page.context().newCDPSession(this.page);
    await this.screen.send('Emulation.setDeviceMetricsOverride', { width: Math.round(width), height: Math.round(height), deviceScaleFactor, mobile: false });
    await expect.poll(() => this.page.evaluate(() => devicePixelRatio)).toBeCloseTo(deviceScaleFactor, 3);
  }

  /** Drags files from the desktop and drops them, on the dashed box unless another place is named. */
  async drop(files: TestFile | TestFile[], target: Locator = this.page.locator('.dropzone')): Promise<void> {
    await target.drop({ files: asList(files).map(toPayload) });
  }

  /**
   * Drops a folder with these files in it. A slash in a name stands for a folder inside that one. The folder is a real one,
   * on the disk, because of any other a page can tell the difference. Only Chromium lets a test bring one in.
   */
  async dropFolder(name: string, files: TestFile[], target: Locator = this.page.locator('.dropzone')): Promise<void> {
    const folder = test.info().outputPath(name);
    await mkdir(folder, { recursive: true });
    for (const file of files) {
      const path = join(folder, file.name);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, file.bytes);
    }
    await target.scrollIntoViewIfNeeded();
    const { x, y, width, height } = (await target.boundingBox())!;
    const browser = await this.page.context().newCDPSession(this.page);
    for (const type of ['dragEnter', 'dragOver', 'drop'] as const) {
      const data = { items: [], files: [folder], dragOperationsMask: 1 };
      await browser.send('Input.dispatchDragEvent', { type, x: x + width / 2, y: y + height / 2, data });
    }
    await browser.detach();
  }

  /**
   * Pastes a file, as after taking a screenshot. `text` is what some programs put beside it: Word copies a
   * paragraph together with a picture of it. The page may not be listening yet, so this goes on until it
   * takes the file. With `ignored` it is pasted once, and the page has to leave it alone. A picture that was copied is a file
   * that the browser makes at this moment. `savedAt` is for files that somebody copied from a folder.
   */
  async paste(
    files: TestFile | TestFile[], { text, target, ignored = false, savedAt }: { text?: string; target?: Locator; ignored?: boolean; savedAt?: number } = {},
  ): Promise<void> {
    const content = { text, savedAt, files: asList(files).map((file) => ({ name: file.name, type: fileType(file), bytes: forPage(file) })) };
    const paste = async () => {
      const place = target ? await target.elementHandle() : await this.page.evaluateHandle(() => document.activeElement ?? document.body);
      return this.page.evaluate(pasteInto, { place, content });
    };
    if (ignored) expect(await paste(), 'the page takes what was pasted').toBe(false);
    else await expect.poll(paste, { message: 'the page takes what was pasted' }).toBe(true);
  }

  /**
   * Holds back the next file that the page reads, as if it first had to come from iCloud or a network drive, or the next picture
   * that it packs, if that is first. What this returns lets it go, and is done once the page has it and has had time to draw
   * what it made of it.
   */
  async holdNextFile(): Promise<() => Promise<void>> {
    const letGo = await this.page.evaluateHandle(holdNextRead);
    return () => letGo.evaluate((letGo) => letGo());
  }

  /**
   * Holds back the file with this name, however often the page asks for it or for a part of it: one that has to come from
   * iCloud, and nobody knows whether it ever will. `begun`: how it begins can be read, and only the whole of it does not
   * come. What this returns lets it come.
   */
  async holdFile(name: string, { begun = false } = {}): Promise<() => Promise<void>> {
    const letCome = await this.page.evaluateHandle(holdReads, { name, begun });
    return () => letCome.evaluate((letCome) => letCome());
  }

  /**
   * For a clock that stands still (`page.clock.pauseAt()`): lets time go by in small steps until this is seen. What appears some
   * time after something has begun may begin late on a slow computer.
   */
  async letTimePassUntil(seen: Locator): Promise<void> {
    await expect(async () => {
      await this.page.clock.runFor(100);
      await expect(seen).toBeVisible({ timeout: 1 });
    }).toPass({ intervals: [20], timeout: 30_000 });
  }

  /**
   * Clicks a place on a picture or on a page of a document. `width` is how wide that is in its own measure, the
   * pixels of the picture or the points of the page, and the place is in the same. Left out, both are as on the screen.
   */
  async clickAt(area: Locator, place: Place, width?: number): Promise<void> {
    await this.getThere();
    await area.click({ position: await onScreen(area, place, width) });
  }

  /** Presses a place once, as `clickAt` does, and on a phone with a finger: a tap. */
  async pressAt(area: Locator, place: Place, width?: number): Promise<void> {
    if (!this.isPhone) return this.clickAt(area, place, width);
    await this.getThere();
    await area.tap({ position: await onScreen(area, place, width) });
  }

  /**
   * Nobody gets from a button to the work as fast as a test. What a tool says above the work changes 100 ms after a press
   * (`atWork.ts` in the kit). With more lines the work can go down by as much, and a place measured just before that is gone.
   */
  private async getThere(): Promise<void> {
    await this.page.waitForTimeout(150);
  }

  /**
   * Selects everything on the page, as "Select All" in the menu of the browser does. Ctrl+A may mean something else to
   * a tool. It waits for the area: what is selected too early goes away together with what was there before the file.
   */
  async selectAll(area: Locator): Promise<void> {
    await expect(area).toBeVisible();
    await this.page.evaluate(() => document.execCommand('selectAll'));
    expect(await this.selectedText()).not.toBe('');
  }

  /** The text that is selected on the page. On Windows Firefox parts its lines with two characters. */
  async selectedText(): Promise<string> {
    const [text, canCopy] = await this.page.evaluate(() => [String(getSelection()).replaceAll('\r\n', '\n'), isSecureContext] as const);
    const context = this.page.context();
    if (text === '' || !canCopy || !context.browser()?.version().startsWith('109.')) return text;
    // Chrome 109 names what cannot be selected as well, and leaves that out only when it copies. It lets only a page with the focus read that.
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await this.page.evaluate(() => {
      window.focus();
      // A test may have something of its own in the place of `navigator.clipboard.writeText`.
      return Clipboard.prototype.writeText.call(navigator.clipboard, '');
    });
    await this.page.keyboard.press('ControlOrMeta+c');
    return this.page.evaluate(() => navigator.clipboard.readText());
  }

  /**
   * Moves the mouse to a place on something, as on the screen. It scrolls there if it has to, and makes sure that nothing lies
   * on top. That is asked as before a click. Before a `hover()` Playwright listens to where the mouse moves, and Safari's
   * engine makes up such a move, at the place where the mouse was, 100 ms after the page has moved under it. Then there is
   * something on top, and what Playwright tries next never ends well if the thing is higher than the window.
   */
  async pointAt(area: Locator, position: { x: number; y: number }): Promise<void> {
    await area.click({ position, trial: true });
    const { x, y } = (await area.boundingBox())!;
    await this.page.mouse.move(x + position.x, y + position.y);
  }

  /**
   * Presses the mouse at one place and lets it go at another. The places are as in `clickAt`. `meanwhile` is what happens
   * when it is halfway there.
   */
  async drag(area: Locator, from: Place, to: Place, width?: number, meanwhile?: () => Promise<unknown>): Promise<void> {
    await this.getThere();
    await this.pointAt(area, await onScreen(area, to, width));
    await this.pointAt(area, await onScreen(area, from, width));
    const { x, y } = (await area.boundingBox())!;
    const [start, end] = [await onScreen(area, from, width), await onScreen(area, to, width)];
    await this.carry([x + start.x, y + start.y], [x + end.x, y + end.y], meanwhile);
  }

  /**
   * Selects a text in a box, drags it with the mouse and lets it go in another box, or elsewhere in the same. It begins with a
   * line, and is let go where one begins there. The first line is 0.
   */
  async dragText(box: Locator, text: string, other: Locator, line = 0): Promise<void> {
    await box.focus();
    const own = await box.evaluate((element, text) => {
      const field = element as HTMLInputElement | HTMLTextAreaElement;
      const at = field.value.lastIndexOf(text);
      field.setSelectionRange(at, at + text.length);
      return field.value.slice(0, at).split('\n').length - 1;
    }, text);
    await this.getThere();
    const [{ letter, ...start }, end] = [await box.evaluate(startOfLine, own), await other.evaluate(startOfLine, line)];
    // Firefox drags a text only if it is taken hold of behind the middle of its first letter.
    start.x += letter;
    await this.pointAt(other, end);
    await this.pointAt(box, start);
    const [from, to] = [(await box.boundingBox())!, (await other.boundingBox())!];
    await this.carry([from.x + start.x, from.y + start.y], [to.x + end.x, to.y + end.y]);
  }

  /** The mouse is there already. */
  private async carry([fromX, fromY]: Place, [toX, toY]: Place, meanwhile?: () => Promise<unknown>): Promise<void> {
    await this.page.mouse.down();
    // A hand rests for a moment before it moves. Chromium and Safari drag what is selected only after such a press.
    await this.page.waitForTimeout(200);
    await this.page.mouse.move((fromX + toX) / 2, (fromY + toY) / 2, { steps: 4 });
    await meanwhile?.();
    await this.page.mouse.move(toX, toY, { steps: 4 });
    await this.page.mouse.up();
  }

  /**
   * Puts a finger down at one place and lifts it at another. Where a finger has to rest before it draws, `rested`
   * waits for what shows that it has. Only Chromium lets a test move a finger, in a context with `hasTouch`. In the
   * others it can tap, with `locator.tap()`.
   */
  async dragFinger(area: Locator, from: Place, to: Place, { width, rested }: { width?: number; rested?: () => Promise<unknown> } = {}): Promise<void> {
    await this.getThere();
    await area.scrollIntoViewIfNeeded();
    const { x, y } = (await area.boundingBox())!;
    const [start, end] = [await onScreen(area, from, width), await onScreen(area, to, width)];
    const browser = await this.page.context().newCDPSession(this.page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', way?: number) =>
      browser.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: way === undefined ? [] : [{ x: x + start.x + (end.x - start.x) * way, y: y + start.y + (end.y - start.y) * way }],
      });
    await touch('touchStart', 0);
    await rested?.();
    for (let step = 1; step <= 8; step++) await touch('touchMove', step / 8);
    // It stops before it lifts. After a flick the page would glide on, to a different place every time.
    await this.page.waitForTimeout(100);
    await touch('touchEnd');
    await browser.detach();
    await this.comeToRest();
  }

  /**
   * A pen or a mouse, and fingers beside it on the same glass. The places are as in `clickAt`. Only Chromium lets a test
   * have them all at once, in a context with `hasTouch`.
   */
  async hands(area: Locator, width?: number): Promise<Hands> {
    await this.getThere();
    await area.scrollIntoViewIfNeeded();
    const { x, y, ...size } = (await area.boundingBox())!;
    const scale = width === undefined ? 1 : size.width / width;
    const browser = await this.page.context().newCDPSession(this.page);
    return new Hands(browser, ([across, down]) => ({ x: x + across * scale, y: y + down * scale }));
  }

  /**
   * Presses a key for an input method, which is how Japanese, Chinese and Korean are typed. `letters` is what stands in
   * the text box after it, until the next key. Enter accepts them, and with none left the input method is done as well.
   * Chromium lets a test do this for real. In the others the text and the events are made by hand, the way each of
   * them was measured to tell a page: Firefox 162 and Safari's engine in macOS 27, on 2026-12-25.
   */
  async compose(key: string, letters: string): Promise<void> {
    const field = this.page.locator('input:focus, textarea:focus');
    const engine = this.page.context().browser()!.browserType().name();
    const isOver = key === 'Enter' || letters === '';
    if (engine === 'chromium') {
      await field.waitFor();
      const browser = await this.page.context().newCDPSession(this.page);
      await browser.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, windowsVirtualKeyCode: TAKEN });
      if (key === 'Enter') await browser.send('Input.insertText', { text: letters });
      else await browser.send('Input.imeSetComposition', { text: letters, selectionStart: letters.length, selectionEnd: letters.length });
      await browser.detach();
    } else {
      await field.evaluate(composeByHand, { key, letters, before: this.composed, isOver, isSafari: engine === 'webkit', keyCode: TAKEN });
    }
    this.composed = isOver ? '' : letters;
    await this.page.keyboard.up(key);
  }

  /** Clicks a button, or does something else, and returns the file that the browser saves because of it. */
  async download(action: Locator | (() => Promise<unknown>)): Promise<TestFile> {
    // Waits longer than a click does: a large file can take its time on a busy computer.
    const [download] = await Promise.all([
      this.page.waitForEvent('download', { timeout: 45_000 }),
      typeof action === 'function' ? action() : action.click(),
    ]);
    this.guard.claim(download);
    // Playwright keeps it in a temporary folder of its own, never in the person's Downloads.
    const bytes = await readFile(await download.path());
    await download.delete();
    return { name: download.suggestedFilename(), bytes: new Uint8Array(bytes) };
  }

  /**
   * Prints the page on A4, with the margins of a browser and without backgrounds. On a computer they are left out unless somebody
   * asks for them. Only Chromium lets a test print. What the others would do is to be seen with `onPaper`.
   */
  async print(): Promise<TestFile> {
    const [top, right, bottom, left] = Array<string>(4).fill('1cm');
    return { name: 'printed.pdf', bytes: new Uint8Array(await this.page.pdf({ format: 'A4', margin: { top, right, bottom, left } })) };
  }

  /** Lays the page out as for a sheet of paper, makes sure that no line is cut off at its end, and lets `look` at it. */
  async onPaper(format: keyof typeof SHEETS, look: () => Promise<void>): Promise<void> {
    const screen = this.page.viewportSize()!;
    // Playwright changes only the styles. A browser that prints tells the page as well, and before it does.
    await this.page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    await this.page.emulateMedia({ media: 'print' });
    await this.page.setViewportSize(SHEETS[format]);
    expect(await this.page.evaluate(findCutOff), `What is cut off on ${format}`).toEqual([]);
    await look();
    await this.page.setViewportSize(screen);
    await this.page.emulateMedia({ media: null });
    await this.page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  }

  /**
   * The test means to cause this: an error in the console, a request that the policy stops. Any other
   * problem still fails the test, and so does this one if it never comes. See `guard.ts` for how they read.
   */
  expectError(pattern: RegExp): void {
    this.guard.expect(pattern);
  }

  /** A problem that does not fail the test, whether it comes or not. It is for a page that is not the site as it is now. */
  overlook(pattern: RegExp): void {
    this.guard.overlook(pattern);
  }

  /** All that a screen reader has said of its own accord on this page, and not because the keyboard has come to something. */
  heard(): Promise<string[]> {
    return this.page.evaluate(() => (window as unknown as { heard: string[] }).heard);
  }

  /** Has a screen reader press it. That is neither a key nor a mouse, though the browser makes it look like one. */
  async pressAloud(button: Locator): Promise<void> {
    await pressLikeAReader(button);
  }

  /**
   * Checks what is on the screen against WCAG 2.0, 2.1 and 2.2, levels A and AA: in light and in dark, in English
   * and in Arabic, without opening the page again. Then whether it can be read, and what is chosen seen, in the light and
   * the dark palette of high contrast. Afterwards the page is in the language and colours it was in.
   * What axe cannot decide counts too. `except` is a selector of what to leave out: a mistake of the site that has a
   * failing test of its own, or a place where axe cannot tell, such as text on a picture, and a person has looked. `undecided` lets
   * through only that axe cannot tell, and only where what it says matches.
   */
  async expectAccessible({ except, undecided }: { except?: string; undecided?: RegExp } = {}): Promise<void> {
    const before = await this.looks();
    const barriers: string[] = [];
    for (const lang of ['en', 'ar'] as const) {
      await this.chooseLanguage(lang);
      for (const scheme of ['light', 'dark'] as const) {
        await this.chooseScheme(scheme);
        barriers.push(...(await findBarriers(this.page, except)).map((barrier) => `${lang}, ${scheme}: ${barrier}`));
      }
    }
    await this.chooseLanguage(before.lang);
    // Safari has no such mode. The WebKit of Playwright says that it does, and leaves every color as it is.
    if (this.page.context().browser()!.browserType().name() !== 'webkit') {
      await this.page.emulateMedia({ forcedColors: 'active' });
      for (const scheme of ['light', 'dark'] as const) {
        await this.chooseScheme(scheme);
        barriers.push(...(await findFaded(this.page, except)).map((barrier) => `high contrast, ${scheme}: ${barrier}`));
      }
      await this.page.emulateMedia({ forcedColors: null });
    }
    await this.chooseScheme(before.scheme);
    const isLetThrough = (barrier: string) => barrier.includes(', which could not be decided,') && Boolean(undecided?.test(barrier));
    expect(barriers.filter((barrier) => !isLetThrough(barrier)), 'What stands in the way of people with disabilities').toEqual([]);
  }

  /**
   * The languages to try where the length of a text matters: all that the menu offers, in one engine. The others differ in
   * how wide a letter or a field is, and for that the ones with long words, and one from the right, will do.
   */
  async languages(): Promise<Lang[]> {
    if (this.page.context().browser()!.browserType().name() !== 'chromium') return ['en', 'de', 'el', 'ar'];
    return this.languageMenu.locator('option').evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value as Lang));
  }

  /**
   * Checks that all of the page fits on this screen, in every language: that nothing sticks out or is cut off, that no two
   * things lie on each other, and that the page is not to be scrolled sideways. It does so once more with the text spread
   * out, and with text twice as large. Afterwards the page is in the language it was in. The test goes on if something does
   * not fit, so that one run names everything. `except` lets through what only the browser can be blamed for.
   */
  async expectToFit(what: string, { except }: { except?: RegExp } = {}): Promise<void> {
    // What goes by the size of the window has its own only once the browser has drawn the page in the new one.
    await this.comeToRest();
    const before = await this.looks();
    const misfits: string[] = [];
    for (const lang of await this.languages()) {
      await this.chooseLanguage(lang);
      misfits.push(...(await findMisfits(this.page)).map((misfit) => `${lang}: ${misfit}`));
    }
    await this.chooseLanguage(before.lang);
    expect.soft(misfits.filter((misfit) => !except?.test(misfit)), `What does not fit on the screen: ${what}`).toEqual([]);
  }

  /** The scheme is told from the background that is really there, not from what the browser was asked for. */
  private looks(): Promise<PageLooks> {
    return this.page.evaluate(() => {
      const [red = 0, green = 0, blue = 0] = getComputedStyle(document.body).backgroundColor.match(/\d+/g)!.map(Number);
      const { lang, dir } = document.documentElement;
      return { lang: lang as Lang, dir, scheme: red + green + blue < 384 ? 'dark' : 'light' };
    });
  }
}

async function onScreen(area: Locator, [x, y]: Place, width?: number): Promise<{ x: number; y: number }> {
  const box = (await area.boundingBox())!;
  const scale = width === undefined ? 1 : box.width / width;
  return { x: x * scale, y: y * scale };
}

/** Runs in the page. Where a line of a text box begins, half-way up its letters, from the corner of the box, and how large they are. */
function startOfLine(box: Element, line: number): { x: number; y: number; letter: number } {
  const { width, height } = box.getBoundingClientRect();
  const style = getComputedStyle(box);
  const [left, top, lineHeight, letter] = [style.paddingLeft, style.paddingTop, style.lineHeight, style.fontSize].map(parseFloat) as [number, number, number, number];
  // Where a browser would not draw letters as small as they have to be, the whole box is made smaller.
  const scale = width / (box as HTMLElement).offsetWidth;
  const y = box instanceof HTMLTextAreaElement ? (top + (line + 0.5) * lineHeight) * scale : height / 2;
  return { x: (left + 1) * scale, y, letter: letter * scale };
}

/**
 * Runs in the page. What has more in it than it is wide: the page itself, or a part of it that only a screen can scroll. What has no
 * height has nothing in it to read, such as the ruler of `exactLetters.ts`.
 */
function findCutOff(): string[] {
  const all = document.documentElement;
  return [all, ...all.querySelectorAll('*')]
    .filter((element) => element.scrollWidth > element.clientWidth + 1 && element.scrollHeight > 0 && (element === all || getComputedStyle(element).overflowX !== 'visible'))
    .map((element) => `<${element.localName}> ${element.textContent.trim().slice(0, 40)}`);
}

/** Runs in the page. */
function holdNextRead(): () => Promise<void> {
  const { arrayBuffer } = Blob.prototype;
  const Packing = window.CompressionStream;
  let open = () => {};
  const gate = new Promise<void>((resolve) => (open = resolve));
  const over = new Promise<void>((done) => {
    const onlyOnce = () => {
      Blob.prototype.arrayBuffer = arrayBuffer;
      window.CompressionStream = Packing;
    };
    Blob.prototype.arrayBuffer = async function () {
      onlyOnce();
      await gate;
      return arrayBuffer.call(this).finally(done);
    };
    window.CompressionStream = class extends Packing {
      constructor(format: CompressionFormat) {
        super(format);
        onlyOnce();
        // Nothing comes out before this has begun.
        const held = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({ start: () => gate, flush: () => done() });
        Object.defineProperty(this, 'readable', { value: this.readable.pipeThrough(held) });
      }
    };
  });
  return async () => {
    open();
    await over;
    await new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn)));
  };
}

/** Runs in the page. */
function holdReads({ name, begun }: { name: string; begun: boolean }): () => void {
  const { arrayBuffer, slice } = Blob.prototype;
  const held = new WeakSet<Blob>();
  const isHeld = (blob: Blob) => held.has(blob) || (blob instanceof File && blob.name === name);
  let letCome = () => {};
  const here = new Promise<void>((resolve) => (letCome = resolve));
  Blob.prototype.slice = function (...range) {
    const part = slice.apply(this, range);
    if (isHeld(this) && !begun) held.add(part);
    return part;
  };
  Blob.prototype.arrayBuffer = async function () {
    if (isHeld(this)) await here;
    return arrayBuffer.call(this);
  };
  return letCome;
}

/** Runs in the page. What a finger scrolls is moved outside the page's own thread, which hears of it some frames later. */
function comeToRest(): Promise<void> {
  return new Promise((resolve) => {
    let still = 0;
    const scrolled = () => (still = 0);
    document.addEventListener('scroll', scrolled, { capture: true });
    const nextFrame = () => {
      if (still++ < 5) return requestAnimationFrame(nextFrame);
      document.removeEventListener('scroll', scrolled, { capture: true });
      resolve();
    };
    nextFrame();
  });
}

/** What `layOutText` takes on the computer where the limits were found, in milliseconds: an Apple M4, on 2027-01-01. */
const USUAL_TIME = { chromium: 20, firefox: 55, webkit: 45 };

/** Runs in the page. Milliseconds to lay out a plain text with no word twice, the quickest of some times: other programs come in between. */
function layOutText(): number {
  const box = document.createElement('div');
  box.style.cssText = 'position: fixed; width: 600px; visibility: hidden';
  document.body.append(box);
  const times = Array.from({ length: 5 }, (_, time) => {
    const start = performance.now();
    box.textContent = Array.from({ length: 50_000 }, (_, word) => `word${time}${word}`).join(' ');
    box.getBoundingClientRect();
    return performance.now() - start;
  });
  box.remove();
  return Math.min(...times);
}

/** The key code by which every browser says that an input method has taken a key. */
const TAKEN = 229;

interface Composing {
  key: string;
  letters: string;
  before: string;
  isOver: boolean;
  isSafari: boolean;
  keyCode: number;
}

/** Runs in the page. In Safari the input method does its work before the page hears of the key, and in Firefox after. */
function composeByHand(element: Element, { key, letters, before, isOver, isSafari, keyCode }: Composing): void {
  const field = element as HTMLInputElement | HTMLTextAreaElement;
  const press = (name: string, isComposing: boolean) =>
    field.dispatchEvent(new KeyboardEvent('keydown', { key: name, keyCode, isComposing, bubbles: true, cancelable: true }));
  const tell = (type: string, data: string) => field.dispatchEvent(new CompositionEvent(type, { data, bubbles: true }));
  if (!isSafari) press('Process', before !== '');
  if (before === '') tell('compositionstart', '');
  const end = field.selectionEnd!;
  field.setSelectionRange(end - before.length, end);
  document.execCommand(letters === '' ? 'delete' : 'insertText', false, letters);
  if (isOver) tell('compositionend', letters);
  if (isSafari) press(key, !isOver);
}

interface PageLooks {
  lang: Lang;
  dir: string;
  scheme: Scheme;
}

const looksIn = (lang: Lang, scheme: Scheme): PageLooks => ({ lang, dir: lang === 'ar' ? 'rtl' : 'ltr', scheme });

interface Pasted {
  text: string | undefined;
  savedAt: number | undefined;
  files: { name: string; type: string; bytes: Uint8Array }[];
}

/** Runs in the page. Returns whether something there took what was pasted. */
function pasteInto({ place, content }: { place: Element | null; content: Pasted }): boolean {
  const clipboardData = new DataTransfer();
  for (const { name, type, bytes } of content.files) {
    clipboardData.items.add(new File([bytes as Uint8Array<ArrayBuffer>], name, { type, lastModified: content.savedAt ?? Date.now() }));
  }
  if (content.text !== undefined) clipboardData.setData('text/plain', content.text);
  const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, composed: true });
  // Firefox leaves out the files if they are handed over the usual way.
  Object.defineProperty(event, 'clipboardData', { value: clipboardData });
  return !place!.dispatchEvent(event);
}
