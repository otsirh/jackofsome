import { useState, useSyncExternalStore } from 'react';
import { isAtWork, whenLetGo } from './atWork.ts';
import { endTurn, isTurning } from './samePlace.ts';
import { visiblePart } from './visiblePart.ts';

/** Scrolls the page to where something is, in the way that it is told. */
type Go = (behavior: ScrollBehavior) => void;

/** For so long the page may be on its way, in milliseconds. */
const LONGEST_WAY = 2000;
/** Ends when the page is no longer on its way anywhere. */
let way: AbortController | undefined;
/** Leads it there once more, for as long as nobody has gone somewhere else by hand. */
let again: Go | undefined;

/**
 * Takes the page to another place by itself. It glides, so that the eye can follow, and stops as soon as somebody presses
 * on something: that must not go on under the hand. Movement makes some people sick, and whoever has asked the system for
 * less of it is there at once.
 */
export function glide(go: Go): void {
  endTurn();
  way?.abort();
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return go('auto');
  const { signal } = (way = new AbortController());
  window.addEventListener('pointerdown', standStill, { capture: true, signal });
  const letGo = () => (again = undefined);
  for (const type of ['wheel', 'keydown']) window.addEventListener(type, letGo, { capture: true, passive: true, signal });
  // A press that comes later has nothing to stop.
  const arrives = setTimeout(arrive, LONGEST_WAY);
  signal.addEventListener('abort', () => {
    letGo();
    clearTimeout(arrives);
  });
  setOff(again = go);
}
const arrive = () => way!.abort();

/**
 * While a page is gliding, Chrome can be told to move it at once and then to glide on, and it stops after a few pixels. It
 * makes no difference whether the next glide goes elsewhere. Two frames later it does as it is told. (Chrome 158 and 159.)
 *
 * Nobody else is told twice, and only Chromium has `userAgentData`. Safari does not get there if it hears the same again
 * before it has drawn anything, and with 90 milliseconds of work for every frame it never had by then.
 */
function setOff(go: Go): void {
  go('smooth');
  if ('userAgentData' in navigator) requestAnimationFrame(() => requestAnimationFrame(() => go === again && !isTurning() && go('smooth')));
}

/** For whoever has just moved the page by what has changed on it. That has ended its way, and it goes on from there. */
export function glideOn(): void {
  if (again && !isTurning()) setOff(again);
}

/**
 * Firefox goes on gliding if it is only told to stay where it is, so it is sent somewhere else and back. A second glide to
 * the same place would stop it as well, but if the page becomes shorter meanwhile, the next press goes past its button.
 */
function standStill(): void {
  arrive();
  const here = window.scrollY;
  for (const top of [here > 0 ? here - 1 : 1, here]) window.scrollTo({ top, behavior: 'instant' });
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

/** How many messages of the following kind are on the page. */
let missing = 0;

/**
 * The same for a message that a file of the site is missing or long in coming, if it has a place of its own on the page. As
 * long as it is there, the one that floats over the page is not shown (tokens.css): that one says less, and one is enough.
 * The styles could find that out by themselves with `:has()`, but Firefox 115 does not know it, and showed both.
 */
export function bringMissingIntoView(message: HTMLElement | null): (() => void) | undefined {
  if (!message) return;
  bringIntoView(message);
  const count = (more: number) => void document.body.toggleAttribute('data-missing', (missing += more) > 0);
  count(1);
  return () => count(-1);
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

/**
 * One that takes more than half of the window is shown from its start. On a page that was made larger with two fingers every
 * message is wider than what is seen, and there its lines are shown from their start.
 */
export function leadTo(message: HTMLElement): void {
  glide((behavior) => message.scrollIntoView({ behavior, block: message.offsetHeight > innerHeight / 2 ? 'start' : 'center', inline: 'start' }));
}

/** Shows something from its start, by its `scroll-margin` below the toolbar. Why not `scrollIntoView()`: see `keepInSight()` in keyboard.ts. */
export function leadToStart(element: HTMLElement): void {
  glide((behavior) => {
    const { top } = element.getBoundingClientRect();
    window.scrollTo({ top: window.scrollY + top - parseFloat(getComputedStyle(element).scrollMarginTop), behavior });
  });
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
