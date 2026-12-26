import { broughtByKeyboard, ignoreHeldKey } from '@jackofsome/kit';

/**
 * Puts `text` in the place of what stands in a box from `start` to `end`, the way typing does: the page hears of it, and Undo
 * takes it back in one step. A browser does that only where the cursor is, so the box gets the focus. Whoever has pressed a
 * button with a mouse or a finger still sees what they were looking at.
 */
export function replaceInText(box: HTMLTextAreaElement, { start, end, text }: { start: number; end: number; text: string }): void {
  const byKeyboard = broughtByKeyboard(document.activeElement!);
  const { scrollLeft, scrollTop } = box;
  const { scrollX, scrollY } = window;
  box.focus();
  ignoreHeldKey();
  // What stands before it goes in once more. If old text stays on both sides, Safari takes ten times as long.
  const whole = box.value.slice(0, start) + text;
  box.setSelectionRange(0, end);
  // Text is put in line by line by Chromium and Safari, and a few thousand lines take them longer than anybody waits. With HTML
  // they are quick, and no other text comes of it, except that Safari leaves out a line break at its end: `text` must not have
  // one there. Firefox takes only text here, and is quick with that.
  const html = whole.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
  if (!document.execCommand('insertHTML', false, html)) document.execCommand('insertText', false, whole);
  // The cursor would be at the end of the text, and with the next key the box would go there.
  box.setSelectionRange(start, start);
  // As long as the cursor is in the box, a phone shows its keyboard, and that would cover what has come of the press.
  if (!byKeyboard && matchMedia('(pointer: coarse)').matches) box.blur();
  // Chromium has brought the box into view by now, and Firefox goes to the cursor with the next frame.
  requestAnimationFrame(() => {
    box.scrollTo(scrollLeft, scrollTop);
    if (!byKeyboard) scrollTo(scrollX, scrollY);
  });
}
