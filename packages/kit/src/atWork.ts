import { useSyncExternalStore } from 'react';
import { belongsToField, hasCommandKey, isSaveShortcut, shortcutLetter } from './keys.ts';
import { AFTER_FINGER, fingersOn, type Pressed } from './lifted.ts';

/**
 * What asks the page for something: the button that stands out, the one that shares, those in a message, and the menu of
 * languages at the top. Whoever has pressed one of these waits for the answer.
 */
const ASKING = '.btn-primary, .btn-share, :is(.notice, [role=alert], [role=status]) :is(button, label), header select';
/** Pressed alone they do nothing. They are also the first that is heard of whoever goes to another window for a while. */
const MODIFIERS = ['Shift', 'Control', 'Alt', 'AltGraph', 'Meta'];
/**
 * How long a pointer still counts as down after it was let go, in milliseconds. The click comes only then, that of a finger
 * a little later still, and it has to meet what was pressed.
 */
const CLICK_COMES = 100;

/** The person has scrolled, drawn or typed since they last asked for something. */
let goneOn = false;
/** The mouse, the pens and the fingers that are down. */
const down = new Map<number, Pressed>();
/** A `pointerdown` has come, and the `mousedown` after it not yet. */
let isPressed = false;
/** The last press was made up by the browser, because a screen reader has asked it to press something. */
let isMadeUp = false;
const hands = new Set<() => void>();
let isHeld = false;
let release: ReturnType<typeof setTimeout>;
const listeners = new Set<() => void>();

const listen = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

function hold(next: boolean): void {
  if (next === isHeld) return;
  isHeld = next;
  for (const listener of [...listeners]) listener();
}

function letGo(...pointers: number[]): void {
  for (const pointer of pointers) down.delete(pointer);
  clearTimeout(release);
  release = setTimeout(() => down.size === 0 && hold(false), CLICK_COMES);
}
function letGoOfAll(): void {
  down.clear();
  clearTimeout(release);
  hold(false);
}
const allOf = (type: string): number[] => [...down.keys()].filter((pointer) => down.get(pointer)!.pointerType === type);

/** Whether the person has gone on working since they last asked for something. Then they are not to be taken away from there. */
export const isAtWork = (): boolean => goneOn;

/** Whether this click comes from a mouse, a pen or a finger, and not from a key or a screen reader. */
export const isPressByHand = ({ detail }: Pick<MouseEvent, 'detail'>): boolean => detail > 0 && !isMadeUp;

/** Does this whenever a mouse, a pen or a finger is pressed, until it is called off. Not when a screen reader presses a button. */
export function onHand(act: () => void): () => void {
  hands.add(act);
  return () => void hands.delete(act);
}

/** Whether somebody holds on to something with the mouse, a pen or a finger. Until it is let go, nothing may move under it. */
export const useHeld = (): boolean => useSyncExternalStore(listen, () => isHeld);

/** Does this at once, or as soon as whatever is held has been let go. */
export function whenLetGo(act: () => void): void {
  if (!isHeld) return act();
  const stop = listen(() => {
    stop();
    act();
  });
}

function asks(target: EventTarget | null): boolean {
  const pressed = target as Element;
  // So does the button right before the one that stands out. A selector can say that too, but not to Firefox before 121.
  return Boolean(pressed.closest(ASKING) ?? pressed.closest('.btn')?.nextElementSibling?.matches('.btn-primary'));
}

/** Knows from now on what the hands of the person are at, for the whole site and before any tool hears of it. */
export function watchHands(): void {
  const on = <Type extends keyof WindowEventMap>(types: Type[], act: (event: WindowEventMap[Type]) => void) => {
    for (const type of types) window.addEventListener(type, act, { capture: true, passive: true });
  };

  // For a screen reader that presses a button, the browser makes up what a mouse would do. Measured with NVDA on 2027-01-02:
  // Chromium 158 even says of that `pointerdown` that it is from a mouse, but no click is counted in the `mousedown` after it.
  // Firefox 159 makes up no `pointerdown` at all.
  on(['pointerdown'], ({ pointerType }) => {
    isPressed = true;
    isMadeUp = false;
    if (pointerType !== 'mouse') for (const act of [...hands]) act();
  });
  on(['mousedown'], ({ detail }) => {
    isMadeUp = !isPressed || detail === 0;
    isPressed = false;
    if (!isMadeUp) for (const act of [...hands]) act();
  });
  // The page may have kept the `mousedown` back, and a finger that scrolls brings none.
  on(['pointercancel', 'click'], () => (isPressed = false));
  on(['pointerdown'], ({ target, button, isPrimary, pointerId, pointerType }) => {
    // The first of its kind: what was down before has left, and the page was not told, because what it was on has gone.
    if (isPrimary) letGo(...allOf(pointerType));
    // Many press a button twice, and the second time it may be switched off, and tell of no click any more.
    goneOn = !asks(target);
    // On the scrollbar of the window nobody tells when it is let go. A list that opens may keep that to itself as well.
    if (!goneOn || button !== 0 || target === document.documentElement || (target as Element).closest('select')) return;
    down.set(pointerId, { pointerType, target });
    hold(true);
  });
  on(['pointermove'], ({ buttons, pointerId }) => {
    // It was let go where the page could not see it, over the menu of the right button for one.
    if (buttons === 0 && down.has(pointerId)) letGo(pointerId);
  });
  on(['pointerup', 'pointercancel'], ({ type, pointerId, pointerType }) => {
    // A finger that scrolls is taken from the page, but it is still on the glass. Only its touch tells when it is not.
    if (type === 'pointerup' || pointerType !== 'touch') letGo(pointerId);
  });
  on(['touchend', 'touchcancel'], ({ touches }) => {
    if (touches.length === 0) letGo(...allOf('touch'));
  });
  on([...AFTER_FINGER], ({ target }) => {
    const lifted = fingersOn(target, down);
    if (lifted.length > 0) letGo(...lifted);
  });

  on(['wheel', 'touchmove'], () => (goneOn = true));
  on(['keydown'], (event) => {
    if (event.repeat || MODIFIERS.includes(event.key)) return;
    // Ctrl+S is as good as the button for the file, and where nothing can be typed, Ctrl+C is as good as the one that copies.
    const copies = hasCommandKey(event) && shortcutLetter(event) === 'c' && !belongsToField(event);
    goneOn = !copies && !isSaveShortcut(event);
  });
  // Enter and the space bar press a button too, and that is a click as well. With the arrows a menu only changes.
  on(['click', 'change'], ({ target }) => {
    if (asks(target)) goneOn = false;
    // A palm may have been on the page for long, and a message is still as it was before, with what its buttons do. Whoever
    // presses one of them means the work as it is now. React makes the message anew before it hears of the click itself.
    if (asks(target) || (target as Element).closest('.notices')) letGoOfAll();
  });
  // With new files the work begins anew.
  on(['drop', 'paste', 'change'], (event) => {
    if (bringsFiles(event)) goneOn = false;
  });
}

function bringsFiles({ type, target, dataTransfer, clipboardData }: Partial<DragEvent & ClipboardEvent>): boolean {
  if (type === 'change') return (target as HTMLInputElement).type === 'file';
  return Boolean((dataTransfer ?? clipboardData)?.files.length);
}
