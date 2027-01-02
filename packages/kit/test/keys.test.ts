import { afterEach, expect, test, vi } from 'vitest';
import { belongsToBrowser, belongsToField, belongsToInputMethod, hasCommandKey, historyShortcut, isSaveShortcut, shortcutLetter } from '../src/keys.ts';

const press = (key: string, code: string, held: Partial<Record<'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey', boolean>> = {}) => ({
  key, code, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...held,
});

test('the letter is the one the key types, wherever the key is', () => {
  expect(shortcutLetter(press('z', 'KeyZ'))).toBe('z');
  expect(shortcutLetter(press('Z', 'KeyZ'))).toBe('z');
  // German: Z is where a QWERTY keyboard has Y. French: where it has W.
  expect(shortcutLetter(press('z', 'KeyY'))).toBe('z');
  expect(shortcutLetter(press('z', 'KeyW'))).toBe('z');
  expect(shortcutLetter(press('a', 'KeyQ'))).toBe('a');
});

test('a layout without Latin letters goes by the place of the key', () => {
  expect(shortcutLetter(press('я', 'KeyZ'))).toBe('z');
  expect(shortcutLetter(press('ζ', 'KeyZ'))).toBe('z');
  expect(shortcutLetter(press('Process', 'KeyC'))).toBe('c');
  expect(shortcutLetter(press('Enter', 'Enter'))).toBe('');
  expect(shortcutLetter(press('1', 'Digit1'))).toBe('');
});

test('with Ctrl, Alt or ⌘ a key belongs to the browser, and with Shift it does not', () => {
  for (const held of ['ctrlKey', 'altKey', 'metaKey']) expect(belongsToBrowser(press('ArrowDown', 'ArrowDown', { [held]: true })), held).toBe(true);
  expect(belongsToBrowser(press('ArrowDown', 'ArrowDown', { shiftKey: true }))).toBe(false);
  expect(belongsToBrowser(press('ArrowDown', 'ArrowDown'))).toBe(false);
});

test('undo and redo', () => {
  expect(historyShortcut(press('z', 'KeyZ', { ctrlKey: true }))).toBe('undo');
  expect(historyShortcut(press('z', 'KeyZ', { metaKey: true }))).toBe('undo');
  expect(historyShortcut(press('Z', 'KeyZ', { metaKey: true, shiftKey: true }))).toBe('redo');
  expect(historyShortcut(press('y', 'KeyY', { ctrlKey: true }))).toBe('redo');
  expect(historyShortcut(press('ю', 'KeyZ', { ctrlKey: true }))).toBe('undo');
  // German: the key that types Z asks to undo, the one in its QWERTY place to redo.
  expect(historyShortcut(press('z', 'KeyY', { ctrlKey: true }))).toBe('undo');
  expect(historyShortcut(press('y', 'KeyZ', { ctrlKey: true }))).toBe('redo');
});

test('saving', () => {
  const asksToSave = (key: string, code: string, held: Parameters<typeof press>[2], keyCode = 83) => isSaveShortcut({ ...press(key, code, held), keyCode });
  for (const held of [{ ctrlKey: true }, { metaKey: true }]) {
    expect(asksToSave('s', 'KeyS', held)).toBe(true);
    // With the caps lock on.
    expect(asksToSave('S', 'KeyS', held)).toBe(true);
    expect(asksToSave('ы', 'KeyS', held)).toBe(true);
    expect(asksToSave('σ', 'KeyS', held)).toBe(true);
    // Dvorak has S elsewhere, and O where it is on a QWERTY keyboard.
    expect(asksToSave('s', 'Semicolon', held)).toBe(true);
    expect(asksToSave('o', 'KeyS', held)).toBe(false);
    // "Save as" is the browser's, and so is AltGr+S, which types ś on a Polish keyboard.
    expect(asksToSave('S', 'KeyS', { ...held, shiftKey: true })).toBe(false);
    expect(asksToSave('ś', 'KeyS', { ...held, altKey: true })).toBe(false);
    // An input method has taken it for itself.
    expect(asksToSave('Process', 'KeyS', held, 229)).toBe(false);
  }
  expect(asksToSave('s', 'KeyS', {})).toBe(false);
});

test('what is not a shortcut is left alone', () => {
  expect(historyShortcut(press('z', 'KeyZ'))).toBeNull();
  expect(historyShortcut(press('y', 'KeyY', { metaKey: true }))).toBeNull();
  // AltGr reports itself as Ctrl with Alt; on a Polish keyboard AltGr+Z types ż.
  expect(historyShortcut(press('ż', 'KeyZ', { ctrlKey: true, altKey: true }))).toBeNull();
  expect(hasCommandKey(press('a', 'KeyA', { ctrlKey: true, altKey: true }))).toBe(false);
  expect(hasCommandKey(press('a', 'KeyA', { metaKey: true }))).toBe(true);
});

test('a key belongs to the input method that takes it', () => {
  // Every browser, in the middle of the work. Chromium and Firefox also when the key ends it.
  expect(belongsToInputMethod({ keyCode: 229, isComposing: true })).toBe(true);
  // Safari has ended it by the time the page hears of the key.
  expect(belongsToInputMethod({ keyCode: 229, isComposing: false })).toBe(true);
  // The browser says that the work goes on, although it names the key as usual.
  expect(belongsToInputMethod({ keyCode: 27, isComposing: true })).toBe(true);
});

test('the next key is for the page again', () => {
  expect(belongsToInputMethod({ keyCode: 27, isComposing: false })).toBe(false);
  expect(belongsToInputMethod({ keyCode: 13, isComposing: false })).toBe(false);
});

/** What the function asks of the page: whether a dialog is open. */
const showPage = ({ dialog }: { dialog: boolean }) =>
  vi.stubGlobal('document', { querySelector: (selector: string) => (dialog && selector === 'dialog[open]' ? {} : null) });
afterEach(() => vi.unstubAllGlobals());

/** What has the focus. */
const element = (tagName: string, type = '', isContentEditable = false) => ({ tagName, type, isContentEditable }) as HTMLInputElement;
const inputs = (...types: string[]) => types.map((type) => element('INPUT', type));

/** With Ctrl, and with the key that a Mac has for it. */
const command = (key: string, code: string, shiftKey = false) => [press(key, code, { ctrlKey: true, shiftKey }), press(key, code, { metaKey: true, shiftKey })];
const alone = (...keys: string[]) => keys.map((key) => press(key, key));
/** The keys that the editors listen for. */
const EDITING = {
  undo: [...command('z', 'KeyZ'), ...command('Z', 'KeyZ', true), ...command('y', 'KeyY'), ...command('я', 'KeyZ')],
  copy: command('c', 'KeyC'),
  all: command('a', 'KeyA'),
  remove: alone('Delete', 'Backspace'),
  arrows: ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].flatMap((key) => [press(key, key), press(key, key, { shiftKey: true })]),
  escape: alone('Escape'),
};
type Whose = Record<keyof typeof EDITING, 'field' | 'page'>;

function expectWhose(focus: HTMLInputElement[], whose: Whose): void {
  for (const target of focus) {
    for (const [name, keys] of Object.entries(EDITING)) {
      for (const key of keys) {
        const about = `${target.tagName} ${target.type}: ${JSON.stringify(key)}`;
        expect(belongsToField({ ...key, target }) ? 'field' : 'page', about).toBe(whose[name as keyof Whose]);
      }
    }
  }
}

test('who gets a key depends on what has the focus', () => {
  showPage({ dialog: false });
  const [F, P] = ['field', 'page'] as const;
  const typedInto = [
    element('TEXTAREA', 'textarea'), element('DIV', undefined, true),
    ...inputs('text', 'search', 'password', 'email', 'url', 'tel', 'number', 'date', 'time', 'datetime-local', 'month', 'week'),
  ];
  const pressed = inputs('checkbox', 'radio', 'range', 'color', 'file', 'image', 'button', 'submit', 'reset');
  const noField = [element('BUTTON', 'button'), element('A'), element('DIV'), element('BODY')];

  // It has a cursor, and an undo of its own.
  expectWhose(typedInto,                              { undo: F, copy: F, all: F, remove: F, arrows: F, escape: F });
  // It has neither. But whoever presses Delete there does not mean what is selected on the page.
  expectWhose([element('SELECT', 'select-one')],      { undo: P, copy: P, all: P, remove: F, arrows: F, escape: F });
  expectWhose([element('SELECT', 'select-multiple')], { undo: P, copy: P, all: F, remove: F, arrows: F, escape: P });
  expectWhose(pressed,                                { undo: P, copy: P, all: P, remove: F, arrows: F, escape: P });
  // The focus stays on a button that was clicked, and what is selected is still to be moved and deleted.
  expectWhose(noField,                                { undo: P, copy: P, all: P, remove: P, arrows: P, escape: P });
});

test('a field keeps the keys that press it and choose in it', () => {
  showPage({ dialog: false });
  for (const target of [element('TEXTAREA', 'textarea'), element('SELECT', 'select-one'), ...inputs('text', 'checkbox', 'radio')]) {
    for (const key of alone(' ', 'Enter', 'b', 'Home', 'End', 'PageDown')) expect(belongsToField({ ...key, target }), `${target.type}: ${key.key}`).toBe(true);
  }
});

test('as long as a dialog is open, no key is for the page behind it', () => {
  showPage({ dialog: true });
  for (const target of [element('BUTTON', 'button'), element('DIALOG'), element('BODY')]) {
    for (const key of Object.values(EDITING).flat()) expect(belongsToField({ ...key, target }), `${target.tagName}: ${JSON.stringify(key)}`).toBe(true);
  }
});
