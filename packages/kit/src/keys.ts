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
