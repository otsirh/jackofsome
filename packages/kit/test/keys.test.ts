import { expect, test } from 'vitest';
import { belongsToInputMethod, hasCommandKey, historyShortcut, shortcutLetter } from '../src/keys.ts';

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
