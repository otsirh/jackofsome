import type { InputEvent as ReactInputEvent } from 'react';

type Box = HTMLInputElement | HTMLTextAreaElement;
/** What is in the box that a text is dragged out of, and in the one that it is dragged into. */
type Both = Record<'from' | 'to', string>;

/**
 * Keeps what is changed in a field. When a part of the page is drawn anew, React writes into every field there what it knows
 * of it. A change that it has not heard of by then is gone. Each of the listeners here, and `hearOfAll()`, has a test that
 * fails without it.
 */
export function keepChanges(): void {
  /** The box that a text is being dragged out of, and what was in it. The text is between the two places. */
  let source: { box: Box; text: string; start: number; end: number } | null = null;
  /** What was in the box that the browser is just changing. */
  let was = '';
  /** What was dragged into a box from others. */
  const moves = new WeakMap<Box, { from: Box; before: Both; after: Both }[]>();

  // It has to be there even for a change that it does nothing about. What waits for an answer, such as a file that is being
  // read, goes on in Safari after the next listener that runs. If none ran before a text changes, that would be React's, about
  // to hear of the change, and the page would be drawn anew first. A key would do the same, but none is heard when an input
  // method puts in the chosen word, or a text is changed from a menu.
  window.addEventListener('beforeinput', ({ target, inputType, defaultPrevented }) => {
    const box = target as Box;
    if (inputType === 'deleteByDrag' && !defaultPrevented) {
      source = { box, text: box.value, start: box.selectionStart!, end: box.selectionEnd! };
      // The next text that is dropped here may come from another window.
      setTimeout(() => (source = null));
    }
    if (inputType === 'insertFromDrop' || inputType?.startsWith('history')) was = box.value;
    // Within one box the page has to wait: if it was drawn anew before the text is back in, Safari would lose the text.
    if (inputType !== 'insertFromDrop' || !source || source.box === box) return;
    const { box: from, text, start, end } = source;
    // With the first word of a line Safari takes the line break before it too, and the rest would go on behind the line above.
    const isFirstWord = text[start - 1] === '\n' && end < text.length && text[end] !== '\n';
    if (isFirstWord && from.value === text.slice(0, start - 1) + text.slice(end)) from.setRangeText('\n', start - 1, start - 1);
    // Safari takes a text out of one box, puts it into the other, and only then tells of the first. The page has to hear of
    // that before the second one changes, as in the other browsers. There it has heard already, and this changes nothing.
    from.dispatchEvent(new InputEvent('input', { inputType: 'deleteByDrag', bubbles: true }));
  });

  // When Undo takes a text out of the box that it was dragged into, it belongs into the other one again. Safari shows it
  // there, but tells nobody, and `value` is without it until the box is written into. As that changes nothing on the screen,
  // it costs the box none of its own steps. In Firefox it takes another Undo, in that box. The same goes for Redo.
  window.addEventListener('input', (event) => {
    const { target, inputType, isTrusted } = event as InputEvent;
    const box = target as Box;
    const dragged = moves.get(box) ?? [];
    if (inputType === 'insertFromDrop' && source && source.box !== box) {
      const { box: from, text } = source;
      moves.set(box, [...dragged.slice(-9), { from, before: { from: text, to: was }, after: { from: from.value, to: box.value } }]);
    }
    if (!isTrusted || !inputType?.startsWith('history')) return;
    for (const { from, before, after } of dragged) {
      for (const [one, other] of [[after, before], [before, after]] as const) {
        if (was !== one.to || box.value !== other.to || from.value !== one.from) continue;
        // In this way React does not notice it by itself, and can hear of it as of any other change.
        from.setRangeText(other.from, 0, 0xffffffff);
        return;
      }
    }
  }, true);

  // Nothing at all is heard before a choice from a list. So it is made once more, just before React looks.
  window.addEventListener('input', ({ target }) => {
    if (!(target instanceof HTMLSelectElement) || target.multiple) return;
    const { selectedIndex } = target;
    target.addEventListener('change', () => { target.selectedIndex = selectedIndex; }, { once: true });
  }, true);
}

/**
 * Undo can change two boxes at once: the one that a text was dragged into, and the one that it came from. With the first event
 * React has to hear of both. It takes them for one change only from inside of a listener of its own, which is why this is the
 * `onInput` of what all boxes are in.
 */
export function hearOfAll({ nativeEvent: { target, inputType, isTrusted } }: ReactInputEvent): void {
  // What is sent from here comes here again.
  if (!isTrusted || !inputType?.startsWith('history')) return;
  for (const box of document.querySelectorAll<Box>(':read-write')) {
    // React leaves what it has written into a box in its `defaultValue` as well.
    if (box !== target && box.value !== box.defaultValue) box.dispatchEvent(new InputEvent('input', { inputType, bubbles: true }));
  }
}
