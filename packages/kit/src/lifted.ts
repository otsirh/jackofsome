/** What is known of a pointer that is down. */
export type Pressed = Pick<PointerEvent, 'pointerType' | 'target'>;

/**
 * What the page hears of a field only once no finger is on it any more. Safari on an iPhone does not always tell when one is
 * lifted: if it has brought up the menu with "Paste", or selected a word, no `pointerup` comes, and the `touchend` comes only
 * with the next finger, however long that takes. And of that one Safari says that it is the second on the glass. This was
 * seen in iOS 27.3 on 2026-12-27.
 */
export const AFTER_FINGER = ['mouseup', 'keydown', 'beforeinput', 'copy', 'paste'] as const;

/** Those of the pointers that are fingers and were put on this. By one of the events above, they have been lifted. */
export const fingersOn = (target: EventTarget | null, down: ReadonlyMap<number, Pressed>): number[] =>
  [...down].filter(([, pressed]) => pressed.pointerType === 'touch' && pressed.target === target).map(([pointer]) => pointer);
