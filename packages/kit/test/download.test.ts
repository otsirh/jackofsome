import { resolveObjectURL } from 'node:buffer';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { filesOf, read } from './code.ts';

// There is no screen here, only what it would show.
vi.mock('react', async (original) => ({ ...(await original<object>()), useSyncExternalStore: (_: unknown, now: () => unknown) => now() }));

type Files = typeof import('../src/files.ts');
let downloadBlob: Files['downloadBlob'];
let finishedFile: Files['finishedFile'];
/** What the browser was given to save. */
let saved: { name: string; blob: Pick<Blob, 'text' | 'type'> }[];

beforeEach(async () => {
  vi.useFakeTimers();
  saved = [];
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', {
    createElement: () => ({
      href: '',
      download: '',
      click() {
        saved.push({ name: this.download, blob: resolveObjectURL(this.href)! });
      },
    }),
  });
  // What was handed over in one test is not remembered in the next.
  vi.resetModules();
  ({ downloadBlob, finishedFile } = await import('../src/files.ts'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const wait = (milliseconds: number) => vi.advanceTimersByTime(milliseconds);
/** The page hears of it, in the way that browsers tell. Only a mouse has its clicks counted. */
const tell = (type: string, details: { detail?: number; key?: string; repeat?: boolean } = {}) =>
  void window.dispatchEvent(Object.assign(new Event(type), details));

/** Ways to press a button, each of which does what the button is for. */
const click = (act: () => void, detail = 1) => {
  tell('click', { detail });
  act();
};
const enter = (act: () => void, repeat = false) => {
  tell('keydown', { key: 'Enter', repeat });
  click(act, 0);
};

/** What a tool does that has its file ready. Every time it is written out anew. */
const save = (text = 'a', name = 'data.json') => {
  const bytes = new TextEncoder().encode(text);
  return downloadBlob(new Blob([bytes], { type: 'application/json' }), name, bytes);
};
const texts = () => Promise.all(saved.map(({ blob }) => blob.text()));

describe('a button pressed twice in a row gives one file', () => {
  test('with a mouse, however slowly the system lets a double click be made', () => {
    click(save);
    wait(150);
    click(save, 2);
    wait(3000);
    click(save, 3);
    expect(saved).toHaveLength(1);
  });

  test('with a finger or a key, which nobody counts', () => {
    for (const press of [click, enter]) {
      saved = [];
      wait(5000);
      press(save);
      for (let more = 0; more < 5; more++) {
        wait(600);
        press(save);
      }
      expect(saved).toHaveLength(1);
    }
  });

  test('with Enter held down, however late it starts to repeat', () => {
    enter(save);
    wait(1800);
    for (let more = 0; more < 100; more++) {
      enter(save, true);
      wait(90);
    }
    expect(saved).toHaveLength(1);
  });

  test('while the file is still being made', () => {
    // Nothing of the first one was to be seen yet, and a large picture takes seconds.
    click(() => setTimeout(save, 4000));
    wait(900);
    click(() => setTimeout(save, 6000));
    wait(10_000);
    expect(saved).toHaveLength(1);
  });
});

test('pressed again a few seconds later, it gives another file', () => {
  for (const press of [click, enter]) {
    saved = [];
    wait(5000);
    press(save);
    wait(2000);
    press(save);
    wait(2000);
    press(save);
    expect(saved).toHaveLength(3);
  }
});

test('whoever goes on asking gets another one, however long it takes to make', () => {
  const makeSlowly = () => setTimeout(save, 3000);
  click(makeSlowly);
  wait(3100);
  // The file has come, but only just: this was on its way before anybody could see it.
  click(makeSlowly);
  wait(3500);
  expect(saved).toHaveLength(1);
  // Seconds after the press before, though not after the file that it would have brought.
  click(makeSlowly);
  wait(3500);
  expect(saved).toHaveLength(2);
});

test('whatever else the person does in the meantime does not make the row longer', () => {
  save();
  for (let more = 0; more < 5; more++) {
    wait(600);
    click(() => {});
  }
  wait(600);
  click(save);
  wait(500);
  // Holding an arrow down scrolls the page, and presses no button.
  for (let more = 0; more < 50; more++) {
    tell('keydown', { key: 'ArrowDown', repeat: more > 0 });
    wait(90);
  }
  click(save);
  expect(saved).toHaveLength(3);
});

test('after something was dropped, pasted or chosen it is no second press, and the same file comes at once', () => {
  click(save);
  for (const other of ['drop', 'paste', 'change']) {
    tell(other);
    click(save);
    click(save, 2);
  }
  expect(saved).toHaveLength(4);
});

test('what has changed is a new file, however fast it is asked for', async () => {
  click(() => save('a'));
  click(() => save('b'), 2);
  click(() => save('bb'), 3);
  click(() => save('bb', 'other.json'), 4);
  // Not the last one, so the person has gone back to it.
  click(() => save('a'), 5);
  expect(await texts()).toEqual(['a', 'b', 'bb', 'bb', 'a']);
  expect(saved[3]!.name).toBe('other.json');
});

test('two pictures are two files, also when nothing but the button tells them apart', () => {
  const [one, other] = [new Blob(['x']), new Blob(['x'])];
  click(() => downloadBlob(one, 'photo.jpg'));
  click(() => downloadBlob(other, 'photo.jpg'));
  click(() => downloadBlob(other, 'photo.jpg'), 2);
  expect(saved).toHaveLength(2);
});

test('a file that has the time in it is known by what it was made from', () => {
  let now = 0;
  const work = ['page 1'];
  const make = (madeFrom: string[]) => downloadBlob(new Blob([`${madeFrom} at ${now++}`]), 'pages.pdf', madeFrom);
  click(() => make(work));
  click(() => make(work), 2);
  expect(saved).toHaveLength(1);
  click(() => make([...work, 'page 2']), 3);
  expect(saved).toHaveLength(2);
});

test('a PDF has no type on an iPhone, which would show it in place of the page', async () => {
  const make = (name: string, type: string) => click(() => downloadBlob(new Blob([name], { type }), name));
  const types = () => saved.splice(0).map(({ blob }) => blob.type);
  const both = () => {
    wait(5000);
    make('signed.pdf', 'application/pdf');
    make('photo.png', 'image/png');
  };
  both();
  expect(types()).toEqual(['application/pdf', 'image/png']);

  // Safari is known by it. On a Mac it saves a PDF.
  Object.assign(window, { GestureEvent: class {} });
  vi.stubGlobal('navigator', { maxTouchPoints: 0 });
  both();
  expect(types()).toEqual(['application/pdf', 'image/png']);

  vi.stubGlobal('navigator', { maxTouchPoints: 5 });
  both();
  expect(await texts()).toEqual(['signed.pdf', 'photo.png']);
  expect(types()).toEqual(['application/octet-stream', 'image/png']);
});

describe('inside another app', () => {
  /** What the share sheet was given. */
  let shared: File[];
  /** What becomes of the next ones, in turn. Without a word on it the person takes them. */
  let outcomes: ('AbortError' | 'NotAllowedError')[];
  let takeWaiting: typeof import('../src/shareSheet.ts').takeWaiting;
  const canShare = vi.fn();
  /** Every time a new object, as a tool has a new one for everything that is changed. */
  let work: object;

  beforeEach(async () => {
    [shared, outcomes, work] = [[], [], {}];
    canShare.mockReset().mockReturnValue(true);
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148', maxTouchPoints: 5, canShare,
      share: async ({ files }: { files: File[] }) => {
        shared.push(...files);
        const outcome = outcomes.shift();
        if (outcome) throw new DOMException('', outcome);
      },
    });
    Object.assign(window, { GestureEvent: class {} });
    ({ takeWaiting } = await import('../src/shareSheet.ts'));
  });
  const sign = (text = 'signed', name = 'signed.pdf') => {
    const now = work;
    return downloadBlob(new Blob([text], { type: 'application/pdf' }), name, now, () => work === now);
  };
  const names = () => shared.map(({ name }) => name);
  /** Whether it is over by now, and if so, whether the person has the file. */
  const stateOf = (taken: Promise<boolean>) => Promise.race([taken, Promise.resolve('nobody knows yet')]);

  test('a file goes to the share sheet under its name and of its own type, and no link is followed', async () => {
    await expect(sign()).resolves.toBe(true);
    expect([shared[0]!.name, shared[0]!.type, await shared[0]!.text()]).toEqual(['signed.pdf', 'application/pdf', 'signed']);
    // Asked about this very file: a browser may take pictures and no archives.
    expect(canShare).toHaveBeenCalledWith({ files: shared });
    expect(saved).toEqual([]);
  });

  test('what cannot be shared goes to the link as anywhere else, and nobody knows whether it was saved', async () => {
    canShare.mockReturnValue(false);
    await expect(sign()).resolves.toBe(false);
    // On Android such a view knows nothing of sharing.
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Linux; Android 10; K; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36' });
    wait(5000);
    save();
    // The second press of a double click gives no second file there either.
    save();
    expect(saved.map(({ name }) => name)).toEqual(['signed.pdf', 'data.json']);
    expect(shared).toEqual([]);
  });

  test('a double click opens one sheet', async () => {
    const both = [sign(), sign()];
    await expect(Promise.all(both)).resolves.toEqual([true, true]);
    expect(names()).toEqual(['signed.pdf']);
  });

  test('whoever closes the sheet has no file, and gets it at the next press, however soon that comes', async () => {
    outcomes = ['AbortError'];
    await expect(sign()).resolves.toBe(false);
    await expect(sign()).resolves.toBe(true);
    expect(names()).toEqual(['signed.pdf', 'signed.pdf']);
  });

  test('a file that is refused, because it was not ready soon enough, waits for a press of its own', async () => {
    outcomes = ['NotAllowedError', 'AbortError'];
    const taken = sign();
    await vi.advanceTimersByTimeAsync(0);
    await expect(stateOf(taken)).resolves.toBe('nobody knows yet');
    // The sheet is opened and closed again. The file is still there.
    await takeWaiting();
    await expect(stateOf(taken)).resolves.toBe('nobody knows yet');
    await takeWaiting();
    await expect(taken).resolves.toBe(true);
    expect(await Promise.all(shared.map((file) => file.text()))).toEqual(['signed', 'signed', 'signed']);
    // Now it is nowhere any more.
    await takeWaiting();
    expect(shared).toHaveLength(3);
  });

  test('a file that was there at once was not refused for being late, so it does not wait', async () => {
    outcomes = ['NotAllowedError'];
    await expect(downloadBlob(new Blob(['a']), 'a.jpg')).resolves.toBe(false);
    await takeWaiting();
    expect(names()).toEqual(['a.jpg']);
  });

  test('what was changed since is in no file that waits, so that one is not handed over', async () => {
    outcomes = ['NotAllowedError'];
    const taken = sign();
    await vi.advanceTimersByTimeAsync(0);
    const before = work;
    work = {};
    await takeWaiting();
    expect(shared).toHaveLength(1);
    // Undone, it is the work that is in the file.
    work = before;
    await takeWaiting();
    await expect(taken).resolves.toBe(true);
  });

  test('a file that waits gives way to a newer one of its name, and to the next one that has to wait', async () => {
    outcomes = ['NotAllowedError'];
    const first = sign();
    await vi.advanceTimersByTimeAsync(0);
    // Such as the next one in a list. The person takes it, and the first one still waits.
    await expect(sign('annex', 'annex.pdf')).resolves.toBe(true);
    await expect(stateOf(first)).resolves.toBe('nobody knows yet');
    work = {};
    outcomes = ['NotAllowedError', 'NotAllowedError'];
    const second = sign('signed anew');
    await expect(first).resolves.toBe(false);
    await vi.advanceTimersByTimeAsync(0);
    const third = sign('annex', 'annex.pdf');
    await expect(second).resolves.toBe(false);
    await vi.advanceTimersByTimeAsync(0);
    // The work has changed, and a file of it is called something else by now.
    work = {};
    await expect(sign('annex, signed', 'annex-signed.pdf')).resolves.toBe(true);
    await expect(third).resolves.toBe(false);
  });
});

test('a press that led to no file does not count', () => {
  // To a question or a mistake, and the tool never got as far as a file.
  click(() => {});
  click(save, 2);
  expect(saved).toHaveLength(1);
});

test('a file that could not be handed over is not taken for handed over, and the next press is not one too many', () => {
  const noRoom = vi.spyOn(URL, 'createObjectURL').mockImplementationOnce(() => {
    throw new RangeError('Out of memory');
  });
  click(() => expect(save).toThrow('Out of memory'));
  click(save, 2);
  expect(saved).toHaveLength(1);
  noRoom.mockRestore();
});

test('a file that the browser has no room for is none, and the page says so until there is one', async () => {
  const reported = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { useSaidOfFiles } = await import('../src/shareSheet.ts');
  const Real = Blob;
  const make = () => finishedFile([new TextEncoder().encode('signed'), ' by Maria'], 'application/pdf');
  const withoutRoom = async () => {
    // How Firefox says it. What Chromium does is in `blobs.test.ts`.
    vi.stubGlobal('Blob', class {
      constructor() {
        throw new RangeError('Out of memory');
      }
    });
    const made = await make();
    vi.stubGlobal('Blob', Real);
    return [made, useSaidOfFiles().noRoom];
  };
  const first = await withoutRoom();
  expect(first).toEqual([null, expect.any(String)]);
  // It is said anew, not only left standing there.
  const second = await withoutRoom();
  expect(second).toEqual([null, expect.any(String)]);
  expect(second[1]).not.toBe(first[1]);
  expect(reported).toHaveBeenCalledTimes(2);

  const file = await make();
  expect([file!.type, await file!.text(), useSaidOfFiles().noRoom]).toEqual(['application/pdf', 'signed by Maria', null]);
  reported.mockRestore();
});

test('a finished file is let go of after a minute, and until then the browser can read it', () => {
  const letGo = vi.spyOn(URL, 'revokeObjectURL');
  save();
  wait(59_000);
  expect(letGo).not.toHaveBeenCalled();
  wait(2000);
  expect(letGo).toHaveBeenCalledTimes(1);
  letGo.mockRestore();
  // Nothing is left to compare the next one with.
  save();
  expect(saved).toHaveLength(2);
});

/** With a link of its own a tool would give two files again, and whoever wrote it would press it only once. */
test('no tool hands over a file past the kit', () => {
  // What the browser tests are written with is not a part of the site.
  const handing = filesOf('{apps,packages,tools}/*/src/**/*.{ts,tsx}', ['packages/e2e/**'])
    .filter((file) => /\.download = |<a\b[^>]*\sdownload\b|showSaveFilePicker|navigator\.share\(/.test(read(file)));
  expect(handing).toEqual(['packages/kit/src/files.ts', 'packages/kit/src/shareSheet.ts']);
});
