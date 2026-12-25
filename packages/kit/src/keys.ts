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
