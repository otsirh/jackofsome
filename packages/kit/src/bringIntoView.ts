import { useState, useSyncExternalStore } from 'react';
import { isAtWork, whenLetGo } from './atWork.ts';
import { visiblePart } from './visiblePart.ts';

/**
 * How the page goes to another place by itself. It glides, so that the eye can follow, and stops as soon as somebody presses
 * on something: that must not go on under the hand. Movement makes some people sick, and whoever has asked the system for
 * less of it is there at once.
 */
export function smoothly(): ScrollBehavior {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return 'auto';
  window.addEventListener('pointerdown', standStill, { capture: true, once: true });
  return 'smooth';
}

/** In Firefox only another smooth scroll ends the one before, and in Safari only one that is not. */
function standStill(): void {
  for (const behavior of ['smooth', 'instant'] as const) window.scrollTo({ top: window.scrollY, behavior });
}

/**
 * For the `ref` of a message about what has just been done. The toolbar with "Download" follows the person down the page,
 * and the message stands above everything, where it would not be seen. So the page goes there. But whoever has gone on
 * working by then stays where they are, and hears of it from `UnseenNotice`.
 */
export function bringIntoView(message: HTMLElement | null): void {
  // Only then `Notices` has made up for the room that the message takes.
  if (message) queueMicrotask(() => whenLetGo(() => (isAtWork() && !message.closest('dialog') ? keepForLater(message) : leadTo(message))));
}

/**
 * The same for a message that undo can bring back. That is no reason to take anybody away from where they are, so only the
 * first one about each of these things counts.
 */
export function useShowOnce() {
  const [said] = useState(() => new Set<string>());
  return (...about: string[]) => (message: HTMLElement | null) => {
    if (!message || about.every((thing) => said.has(thing))) return;
    for (const thing of about) said.add(thing);
    bringIntoView(message);
  };
}

/** One that takes more than half of the window is shown from its start. */
export function leadTo(message: HTMLElement): void {
  message.scrollIntoView({ behavior: smoothly(), block: message.offsetHeight > innerHeight / 2 ? 'start' : 'center' });
}

/** The messages that came while the person was at work and that they have not seen yet, the oldest first. */
let unseen: readonly HTMLElement[] = [];
const listeners = new Set<() => void>();
let changes: MutationObserver;

const listen = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const useUnseen = (): readonly HTMLElement[] => useSyncExternalStore(listen, () => unseen);

/** What a message says first. */
export const startOf = (message: HTMLElement): HTMLElement => message.querySelector<HTMLElement>('h2, p, li') ?? message;

/** It can also be in the window and out of sight: the toolbar lies over it, or the page was made larger with two fingers. */
function isSeen(message: HTMLElement): boolean {
  const start = startOf(message);
  const { top, height } = start.getBoundingClientRect();
  const sight = visiblePart(start);
  const middle = top + height / 2;
  return middle > sight.top && middle < sight.bottom && start.contains(document.elementFromPoint((sight.left + sight.right) / 2, middle));
}

function keepForLater(message: HTMLElement): void {
  if (message.isConnected && !isSeen(message) && !unseen.includes(message)) set([...unseen, message]);
}

/** Takes one off, or all that have gone from the page or come into sight meanwhile. */
export const forget = (message: HTMLElement) => set(unseen.filter((other) => other !== message));
const lookAgain = () => set(unseen.filter((message) => message.isConnected && !isSeen(message)));

function set(next: readonly HTMLElement[]): void {
  if (next.length === unseen.length) return;
  unseen = next;
  changes ??= new MutationObserver(lookAgain);
  if (next.length > 0) {
    changes.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('scroll', lookAgain, { passive: true });
  } else {
    changes.disconnect();
    window.removeEventListener('scroll', lookAgain);
  }
  for (const listener of listeners) listener();
}
