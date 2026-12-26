import { flushSync } from 'react-dom';

/**
 * Ends what is being typed, for a button that hands something over. A mouse, a finger and the keyboard take the focus from
 * the text before they press the button. Whoever presses it by voice does not, and some screen readers do not either. The
 * page is drawn anew before this comes back: Safari lets a page copy only within the press itself.
 */
export function endTyping(): void {
  const field = document.activeElement;
  if (field instanceof HTMLTextAreaElement) flushSync(() => field.blur());
}
