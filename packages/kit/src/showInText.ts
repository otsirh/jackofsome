import { ignoreHeldKey } from './keys.ts';

/**
 * Marks characters in the box of a `TextPane` and brings them into view.
 *
 * Only Firefox scrolls to marked characters by itself, and no box tells where a character stands in it.
 * So the text is laid out once more, unseen, in an element that looks the same and can be measured.
 */
export function showInText(box: HTMLTextAreaElement, start: number, length: number): void {
  box.focus();
  ignoreHeldKey();
  box.setSelectionRange(start, start + length);

  const copy = document.createElement('div');
  copy.className = 'text-pane-copy';
  const { direction, unicodeBidi, textRendering } = getComputedStyle(box);
  Object.assign(copy.style, { direction, unicodeBidi, textRendering, width: `${box.clientWidth}px` });
  // The space stands for the end of the text, where there is nothing to measure.
  copy.textContent = `${box.value} `;
  box.after(copy);
  // What the box has marked, not what was asked for: the text can have become shorter in the meantime.
  const { selectionStart, selectionEnd } = box;
  const characters = new Range();
  characters.setStart(copy.firstChild!, selectionStart);
  characters.setEnd(copy.firstChild!, Math.max(selectionStart + 1, selectionEnd));
  const corner = copy.getBoundingClientRect();
  const mark = characters.getBoundingClientRect();
  copy.remove();

  const top = mark.top - corner.top;
  const left = mark.left - corner.left;
  box.scrollTop = top - box.clientHeight / 2;
  // The line is shown from its start for as long as the mark can be seen there.
  box.scrollLeft = left + mark.width <= box.clientWidth ? 0 : left - box.clientWidth / 2;

  // In a low window the box reaches beyond the screen, and then the page has to be scrolled too.
  const onScreen = box.getBoundingClientRect().top + top - box.scrollTop;
  if (onScreen < 0 || onScreen + mark.height > innerHeight) scrollBy(0, onScreen - innerHeight / 2);
}
