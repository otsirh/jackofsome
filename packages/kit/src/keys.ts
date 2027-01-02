import { focusLedOn } from './secondPress.ts';

type Pressed = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>;

/**
 * The letter a shortcut such as Ctrl+Z is about, in lower case; '' for a key
 * that is no letter.
 *
 * It is the letter the key types, wherever the key is: Z and Y swap places on
 * a German keyboard, and a French one has Z where W is. A layout without Latin
 * letters, such as a Cyrillic or a Greek one, types none of them. There the
 * letter is the one a QWERTY keyboard has in that place.
 */
export function shortcutLetter(event: Pick<KeyboardEvent, 'key' | 'code'>): string {
  if (/^[a-z]$/i.test(event.key)) return event.key.toLowerCase();
  return /^Key[A-Z]$/.test(event.code) ? event.code.slice(3).toLowerCase() : '';
}

/** Whether the main modifier of shortcuts is held: Ctrl, or ⌘ on a Mac. Not AltGr, which reports itself as Ctrl with Alt. */
export function hasCommandKey(event: Pressed): boolean {
  return (event.ctrlKey || event.metaKey) && !event.altKey;
}

/**
 * Whether a key is pressed together with Ctrl, Alt or ⌘. Then it is the browser's, or the system's: Alt with an arrow goes
 * back, and ⌘ with one leads to the end of the page. Whoever takes the arrows or Delete for something on the page asks this
 * first. Otherwise a person who wants to scroll moves the box away from what it covers. Shift is not among these.
 */
export function belongsToBrowser(event: Pressed): boolean {
  return event.ctrlKey || event.metaKey || event.altKey;
}

/** What a key press asks of an undo history: Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y, with ⌘ for Ctrl on a Mac. */
export function historyShortcut(event: Pressed): 'undo' | 'redo' | null {
  if (!hasCommandKey(event)) return null;
  const letter = shortcutLetter(event);
  if (letter === 'z') return event.shiftKey ? 'redo' : 'undo';
  // On a Mac ⌘Y is the browser's: it opens the history.
  return letter === 'y' && !event.metaKey && !event.shiftKey ? 'redo' : null;
}

/** The key code that stands for any key an input method has taken. */
const TAKEN = 229;

/**
 * Whether a key press is for the input method, with which Japanese, Chinese and Korean are typed, and not for the page:
 * there Escape takes a suggestion back and Enter accepts it. Whoever acts on a key in a text box asks this first.
 *
 * `isComposing` alone is not enough: Safari ends the composition before the page hears of the key that did it. And it is
 * asked on `keydown`, because on the way up that key looks like any other.
 */
export function belongsToInputMethod(event: Pick<KeyboardEvent, 'isComposing' | 'keyCode'>): boolean {
  return event.isComposing || event.keyCode === TAKEN;
}

/**
 * Whether a key press asks to save: Ctrl+S, or ⌘S on a Mac. With Shift it is another shortcut, and the browser's.
 *
 * It counts in the middle of a word that an input method is still at work on. In Korean the last syllable always is, until the
 * next key. Only a press that the input method has taken for itself is not for the page.
 */
export function isSaveShortcut(event: Pressed & Pick<KeyboardEvent, 'keyCode'>): boolean {
  return hasCommandKey(event) && !event.shiftKey && shortcutLetter(event) === 's' && event.keyCode !== TAKEN;
}

/** The inputs with no text in them. All the others are typed into, also those for a number or a date. */
const WITHOUT_TEXT = ['checkbox', 'radio', 'range', 'color', 'file', 'image', 'button', 'submit', 'reset'];

/**
 * Whether a key press is for the field that has the focus, and not for the page. Whoever listens for keys on the window
 * asks this first.
 *
 * What is typed into keeps every key: it has a cursor, and an undo of its own. A menu, a check box and their like have
 * neither, so Ctrl+Z is for the page there, and so is Escape where there is nothing to close. All other keys they keep,
 * also those they have no use for: whoever presses Delete in a menu does not mean what is selected on the page.
 *
 * As long as a dialog is open, nothing is for the page behind it. The focus alone does not say so: a button that switches
 * itself off when it is pressed loses it, and then the keys go to the page, although the dialog is still there.
 */
export function belongsToField(event: Pressed & Pick<KeyboardEvent, 'target'>): boolean {
  if (document.querySelector('dialog[open]')) return true;
  const { tagName, type, isContentEditable } = event.target as HTMLInputElement;
  if (tagName === 'TEXTAREA' || isContentEditable || (tagName === 'INPUT' && !WITHOUT_TEXT.includes(type))) return true;
  if (tagName !== 'INPUT' && tagName !== 'SELECT') return false;
  const letter = hasCommandKey(event) ? shortcutLetter(event) : '';
  // Of these, only a list for several can be selected whole, and only a menu has something to close.
  if (letter !== '') return letter === 'a' && type === 'select-multiple';
  return event.key !== 'Escape' || type === 'select-one';
}

/**
 * For when a key has led somewhere else. While it is held down it repeats itself, and now it would do so there: Enter that
 * has opened a text box would fill it with empty lines, and Enter that has closed a dialog would press the next button.
 * So until a key is pressed anew, the page does not hear of it, and neither does a field: this alone does not ask
 * `belongsToField` first. For the button or the text box that has the focus now, not even that is enough if it comes too
 * quickly: see `ignoreSecondPress`.
 */
export function ignoreHeldKey(): void {
  window.addEventListener('keydown', ignoreHeld, true);
  focusLedOn();
}
function ignoreHeld(event: KeyboardEvent): void {
  if (!event.repeat) return window.removeEventListener('keydown', ignoreHeld, true);
  event.preventDefault();
  event.stopPropagation();
}
