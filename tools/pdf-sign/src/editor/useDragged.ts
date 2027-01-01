import { useRef, type DragEvent } from 'react';
import { lettersIn } from '../engine/letters.ts';

type Box = HTMLInputElement | HTMLTextAreaElement;
const isBox = (target: EventTarget): target is Box => target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;

/** Whether there is room in a box for all of this text. One with cells has one for each letter. */
function hasRoom({ value, maxLength, dataset: { cells } }: Box, text: string): boolean {
  if (cells) return lettersIn(value + text).length <= Number(cells);
  return maxLength < 0 || value.length + text.length <= maxLength;
}

/**
 * For what is dragged from one box into another. The browser takes it out of the one, and does not ask what becomes of it in
 * the other. `fieldOf` names the field of the form that a box belongs to.
 *
 * `dropped` says over which box a text was let go, as long as the browser is taking it there. Every drop has one of its own.
 */
export function useDragged(fieldOf: (box: Box) => string | undefined) {
  const dragged = useRef<Box | null>(null);
  const dropped = useRef<{ box: Box } | null>(null);

  const onDropCapture = (event: DragEvent) => {
    const [from, to] = [dragged.current, event.target];
    if (!from || !isBox(to)) return;
    dropped.current = { box: to };
    // Of a box that is gone with the last of its text, no `dragend` is heard.
    setTimeout(() => (dragged.current = dropped.current = null));
    if (from === to) return;
    // In every other place of its field the text is there already.
    if (fieldOf(from) !== undefined && fieldOf(from) === fieldOf(to)) event.preventDefault();
    // What has no room would be gone. So the text stays where it was too, and the other box takes as much as it can.
    if (hasRoom(to, from.value.slice(from.selectionStart!, from.selectionEnd!))) return;
    const keep = (event: Event) => (event as InputEvent).inputType === 'deleteByDrag' && event.preventDefault();
    from.addEventListener('beforeinput', keep);
    setTimeout(() => from.removeEventListener('beforeinput', keep));
  };

  return {
    dropped,
    toDrag: {
      onDragStart: ({ target }: DragEvent) => void (dragged.current = isBox(target) ? target : null),
      onDropCapture,
      onDragEnd: () => void (dragged.current = null),
    },
  };
}
