import { resolveObjectURL } from 'node:buffer';
import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

type Files = typeof import('../src/files.ts');
let downloadBlob: Files['downloadBlob'];
let downloadBytes: Files['downloadBytes'];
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
  ({ downloadBlob, downloadBytes } = await import('../src/files.ts'));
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
const save = (text = 'a', name = 'data.json') => downloadBytes(new TextEncoder().encode(text), name, 'application/json');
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
  const make = (madeFrom: string[]) => downloadBytes(new TextEncoder().encode(`${madeFrom} at ${now++}`), 'pages.pdf', 'application/pdf', madeFrom);
  click(() => make(work));
  click(() => make(work), 2);
  expect(saved).toHaveLength(1);
  click(() => make([...work, 'page 2']), 3);
  expect(saved).toHaveLength(2);
});

test('a PDF has no type on an iPhone, which would show it in place of the page', async () => {
  const make = (name: string, type: string) => click(() => downloadBytes(new TextEncoder().encode(name), name, type));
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

test('a press that led to no file does not count', () => {
  // To a question or a mistake, and the tool never got as far as a file.
  click(() => {});
  click(save, 2);
  expect(saved).toHaveLength(1);
});

test('a file that the browser had no room for is not taken for handed over', () => {
  const noRoom = vi.spyOn(URL, 'createObjectURL').mockImplementationOnce(() => {
    throw new RangeError('Out of memory');
  });
  click(() => expect(save).toThrow('Out of memory'));
  click(save, 2);
  expect(saved).toHaveLength(1);
  noRoom.mockRestore();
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
  const root = resolve(import.meta.dirname, '../../..');
  // What the browser tests are written with is not a part of the site.
  const handing = globSync('{apps,packages,tools}/*/src/**/*.{ts,tsx}', { cwd: root, exclude: ['packages/e2e/**'] })
    .filter((file) => /\.download = |<a\b[^>]*\sdownload\b|showSaveFilePicker/.test(readFileSync(resolve(root, file), 'utf8')));
  expect(handing).toEqual(['packages/kit/src/files.ts']);
});
