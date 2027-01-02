import { beforeEach, describe, expect, test, vi } from 'vitest';
import { runHook } from './hook.ts';

let files: typeof import('../src/files.ts');
let sheet: typeof import('../src/shareSheet.ts');
/** The names of what the browser has saved. */
let saved: string[];
/** What the share sheet was given each time. */
let shared: File[][];
/** What becomes of it there, in turn. Without a word on it the person takes it. */
let outcomes: ('AbortError' | 'NotAllowedError')[];

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const SAFARI = `${IPHONE} Version/26.0 Mobile/15E148 Safari/604.1`;
const CHROME = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const FIREFOX = 'Mozilla/5.0 (Android 15; Mobile; rv:140.0) Gecko/140.0 Firefox/140.0';

/** The page is open here. As far as is known, no browser says no to a file because of its type before somebody shares it. */
function openIn(userAgent: string, { isComputer = false, canShare = (() => true) as (() => boolean) | null } = {}): void {
  // Safari is known by it.
  vi.stubGlobal('window', Object.assign(new EventTarget(), / Version\/|iPhone/.test(userAgent) && { GestureEvent: class {} }));
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)' && !isComputer }));
  const share = async ({ files }: { files: File[] }) => {
    shared.push(files);
    const outcome = outcomes.shift();
    if (outcome) throw new DOMException('', outcome);
  };
  vi.stubGlobal('navigator', { userAgent, maxTouchPoints: isComputer ? 0 : 5, canShare, share });
}

beforeEach(async () => {
  vi.useFakeTimers();
  [saved, shared, outcomes] = [[], [], []];
  vi.stubGlobal('document', { createElement: () => ({ download: '', click() { saved.push(this.download); } }) });
  openIn(SAFARI);
  // What was handed over in one test is not remembered in the next.
  vi.resetModules();
  [files, sheet] = await Promise.all([import('../src/files.ts'), import('../src/shareSheet.ts')]);
  return () => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  };
});

describe('there is a button to share', () => {
  const PICTURES = ['image/jpeg', 'image/png', 'image/webp'];
  const shareable = () => ['application/pdf', ...PICTURES, 'application/json', 'application/zip'].filter(sheet.isShareable);

  test('for every file on an iPhone', () => expect(shareable()).toHaveLength(6));

  test('on Android for those that Chrome lets through, whatever it says of the others', () => {
    openIn(CHROME);
    expect(shareable()).toEqual(['application/pdf', ...PICTURES]);
  });

  test('but not where the browser shares no files', () => {
    for (const canShare of [() => false, null]) {
      openIn(FIREFOX, { canShare });
      expect(shareable()).toEqual([]);
    }
  });

  test('nor on a computer', () => {
    openIn('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15', { isComputer: true });
    expect(shareable()).toEqual([]);
  });

  test('nor inside another app, where the button for the file opens the sheet', () => {
    openIn(`${IPHONE} Mobile/15E148`);
    expect(shareable()).toEqual([]);
  });
});

describe('in a browser, a file that is to be shared', () => {
  let isUpToDate: boolean;
  beforeEach(() => void (isUpToDate = true));
  const hand = (way: 'download' | 'share', text = 'signed') =>
    files.downloadBlob(new Blob([text], { type: 'application/pdf' }), 'signed.pdf', text, () => isUpToDate, way);
  const names = () => shared.map((files) => files.map(({ name }) => name));

  test('goes to the sheet under its name and of its own type, and is not saved as well', async () => {
    await expect(hand('share')).resolves.toBe(true);
    const [file] = shared[0]!;
    expect([file!.name, file!.type, await file!.text()]).toEqual(['signed.pdf', 'application/pdf', 'signed']);
    expect(saved).toEqual([]);
  });

  test('is in no file if the person closes the sheet, and comes again at the next press', async () => {
    outcomes = ['AbortError'];
    await expect(hand('share')).resolves.toBe(false);
    await expect(hand('share')).resolves.toBe(true);
    expect([names(), saved]).toEqual([[['signed.pdf'], ['signed.pdf']], []]);
  });

  test('comes once if the button is pressed twice, and is still saved if that is asked for right after it', async () => {
    await expect(Promise.all([hand('share'), hand('share')])).resolves.toEqual([true, true]);
    await expect(hand('download')).resolves.toBe(true);
    expect([names(), saved]).toEqual([[['signed.pdf']], ['signed.pdf']]);
  });

  test('waits for a press of its own if it was made too late for the sheet', async () => {
    outcomes = ['NotAllowedError', 'AbortError'];
    const taken = hand('share');
    await vi.advanceTimersByTimeAsync(0);
    isUpToDate = false;
    await sheet.takeWaiting();
    expect(names()).toHaveLength(1);
    isUpToDate = true;
    await sheet.takeWaiting();
    await sheet.takeWaiting();
    await expect(taken).resolves.toBe(true);
    await sheet.takeWaiting();
    expect([names().length, saved]).toEqual([3, []]);
  });

  test('goes with its tool if it waits and is out of date by then, and can still be had if it is not', async () => {
    const shell = runHook(sheet.useSaidOfFiles, undefined);
    for (const now of ['signed', 'signed and dated']) {
      outcomes = ['NotAllowedError'];
      const tool = runHook((work: string) => sheet.useUpToDate(work), 'signed' as string);
      const taken = files.downloadBlob(new Blob(['signed']), 'signed.pdf', {}, tool.now, 'share');
      await vi.advanceTimersByTimeAsync(0);
      tool.again(now);
      tool.leave();
      await vi.advanceTimersByTimeAsync(0);
      const isThere = now === 'signed';
      expect(shell.now.waiting?.file.name).toBe(isThere ? 'signed.pdf' : undefined);
      await sheet.takeWaiting();
      await expect(taken).resolves.toBe(isThere);
    }
    expect([names().length, saved]).toEqual([3, []]);
  });

  test('is saved if there is no sheet for it even right after a press, as for one that is too large', async () => {
    outcomes = ['NotAllowedError', 'NotAllowedError'];
    const taken = hand('share');
    await vi.advanceTimersByTimeAsync(0);
    expect(saved).toEqual([]);
    await sheet.takeWaiting();
    await expect(taken).resolves.toBe(true);
    expect(saved).toEqual(['signed.pdf']);
    // Nothing waits any more.
    await sheet.takeWaiting();
    expect(names()).toHaveLength(2);

    // This one was there at the press, so it was not too late for the sheet.
    outcomes = ['NotAllowedError'];
    await expect(files.downloadBlob(new Blob(['a']), 'a.jpg', undefined, undefined, 'share')).resolves.toBe(true);
    expect(saved).toEqual(['signed.pdf', 'a.jpg']);
  });
});

test('several files are shared together as they are, and it is told if the system refuses that', async () => {
  const work = {};
  const all = ['one.jpg', 'two.jpg'].map((name) => ({ name, blob: new Blob([name], { type: 'image/jpeg' }) }));
  const share = () => files.shareFiles(all, 'images.zip', work);
  await expect(Promise.all([share(), share()])).resolves.toEqual([true, true]);
  expect(shared).toHaveLength(1);
  expect(await Promise.all(shared[0]!.map(async (file) => [file.name, file.type, await file.text()])))
    .toEqual(['one.jpg', 'two.jpg'].map((name) => [name, 'image/jpeg', name]));

  // A few seconds later it is a press of its own.
  vi.advanceTimersByTime(5000);
  window.dispatchEvent(new Event('click'));
  outcomes = ['AbortError', 'NotAllowedError'];
  await expect(share()).resolves.toBe(false);
  await expect(share()).rejects.toThrow(DOMException);
  // And the next press is not taken for the second one of the last.
  await expect(share()).resolves.toBe(true);
  expect(saved).toEqual([]);
});
