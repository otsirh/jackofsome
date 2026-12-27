import type { BrowserContext, Page } from '@playwright/test';
import type { TestFile } from './files.ts';

/**
 * What a real iPhone does, and Playwright's does not: it is Safari's engine on a computer, in a small window. Each was seen
 * in the Safari of iOS 27.3.
 */
export async function beLikeAnIphone(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    // Playwright sends touches and says that there is no touch screen.
    Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { get: () => 5 });

    // Instead of saving a PDF, it goes to it as to another page. Pictures, archives and all other files it saves.
    const types = new Map<string, string>();
    const { createObjectURL } = URL;
    URL.createObjectURL = (blob) => {
      const address = createObjectURL.call(URL, blob);
      types.set(address, (blob as Blob).type);
      return address;
    };
    const { click } = HTMLAnchorElement.prototype;
    HTMLAnchorElement.prototype.click = function () {
      if (types.get(this.href) === 'application/pdf') console.error(`An iPhone does not save ${this.download}, but shows it in place of the page`);
      click.call(this);
    };
  });
}

/** What a view inside an app calls itself, unless the app has given it a name of its own. */
const VIEWS = {
  iPhone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
  Android: 'Mozilla/5.0 (Linux; Android 10; K; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36',
};

/**
 * What becomes of a file in the share sheet: the person sends it or saves it, or closes the sheet, or there is no sheet at
 * all, because the press was too long ago when the file was ready. Safari's engine waits for two seconds.
 */
type Outcome = 'taken' | 'closed' | 'too late';

interface SharedFile extends TestFile {
  type: string;
  /** Whether the browser still counted the press by then. */
  pressed: boolean;
}

/** The share sheet of the system, which no test can open. */
export interface ShareSheet {
  /** What becomes of the next files, one after another. Those after them are taken. */
  next(...outcomes: Outcome[]): Promise<void>;
  /** All files that it was asked to show, also when nothing came of that. */
  files(): Promise<SharedFile[]>;
}

interface Kept { files: { file: File; pressed: boolean }[]; outcomes: Outcome[] }

/** For the pages that are opened from here on. Without a sheet, the browser does not know of sharing at all. */
async function useShareSheet(page: Page, isThere = true): Promise<ShareSheet> {
  await page.addInitScript((isThere) => {
    const kept: Kept = { files: [], outcomes: [] };
    Object.assign(window, { shareSheet: kept });
    const share = async ({ files }: { files: File[] }) => {
      kept.files.push(...files.map((file) => ({ file, pressed: navigator.userActivation.isActive })));
      const outcome = kept.outcomes.shift() ?? 'taken';
      if (outcome !== 'taken') throw new DOMException('', outcome === 'closed' ? 'AbortError' : 'NotAllowedError');
    };
    const canShare = ({ files }: { files: File[] }) => files.length > 0;
    for (const [name, value] of Object.entries({ share, canShare })) {
      Object.defineProperty(Navigator.prototype, name, { value: isThere ? value : undefined, configurable: true });
    }
  }, isThere);

  const inPage = () => page.evaluateHandle(() => (window as unknown as { shareSheet: Kept }).shareSheet);
  return {
    async next(...outcomes) {
      await (await inPage()).evaluate((kept, outcomes) => void kept.outcomes.push(...outcomes), outcomes);
    },
    async files() {
      return (await inPage()).evaluate(({ files }) => Promise.all(files.map(async ({ file, pressed }) => (
        { name: file.name, type: file.type, bytes: new Uint8Array(await file.arrayBuffer()), pressed }
      ))));
    },
  };
}

/**
 * The pages that are opened from here on are on a phone, in a browser that can share files. In Chromium and Firefox it is
 * one with Android, where fewer types of files can be shared, and in WebKit an iPhone. With `isIphone` it is one everywhere.
 */
export async function beOnAPhone(page: Page, { isIphone = false } = {}): Promise<ShareSheet> {
  await page.addInitScript((isIphone) => {
    const { matchMedia } = window;
    window.matchMedia = (query) => matchMedia(query === '(pointer: coarse)' ? 'all' : query);
    // Only Safari has it.
    if (isIphone && !('GestureEvent' in window)) Object.assign(window, { GestureEvent: class {} });
  }, isIphone);
  return useShareSheet(page);
}

/**
 * The pages that are opened from here on are open inside an app, as for whoever has followed a link in Messenger, in Viber or
 * in a mail program. An iPhone can share files there. Of a file that a link leads to nothing comes, or the app shows it in
 * place of the page: that was seen in the web view of macOS 27, which has the same engine, and a test in which it happens
 * fails. On Android there is no share sheet for a page, and the app is told of the link or not.
 */
export async function beInsideAnApp(page: Page, phone: keyof typeof VIEWS = 'iPhone'): Promise<ShareSheet> {
  await page.addInitScript(({ name, isIphone }) => {
    Object.defineProperty(Navigator.prototype, 'userAgent', { get: () => name });
    const { click } = HTMLAnchorElement.prototype;
    HTMLAnchorElement.prototype.click = function () {
      if (!this.download) click.call(this);
      else if (isIphone) console.error(`The app shows ${this.download} in place of the page, and the work is gone`);
    };
  }, { name: VIEWS[phone], isIphone: phone === 'iPhone' });
  return useShareSheet(page, phone === 'iPhone');
}
