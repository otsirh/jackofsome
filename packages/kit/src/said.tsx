import { useCallback, useEffect, useRef, type ComponentProps } from 'react';
import { later } from './later.ts';

/** For so long what was said stays on the page, in milliseconds. Whoever goes through it line by line would come by it as well. */
const STAY = 10_000;
/** After so long a screen reader knows a place, in milliseconds. It takes two frames. */
const KNOWN = 100;
/** Work that takes longer than this is spoken of, and after that every so often, in milliseconds. */
const LONG = 1000;
const AGAIN = 10_000;

/**
 * Has a screen reader say something, for whoever does not see it. Such a program only says what comes into a place that it
 * knows already. Of a message that is put on the page together with its `role="status"` it says nothing: README, "For somebody
 * who does not see the screen". So there is one place for all that is said, and it is on every page from the start.
 *
 * Each time the words come in an element of their own, beside those before. In the place of words that are the same they would
 * be no change to Chromium.
 */
export function say(words: string): void {
  if (words.trim() === '') return;
  const line = document.createElement('p');
  line.textContent = words;
  later(STAY, () => line.remove());
  // While a dialog is open, nothing outside of it is there for a screen reader. Its own place may be as new as the words are.
  const inDialog = document.querySelector('dialog[open] > [data-said]');
  if (inDialog) later(KNOWN, () => inDialog.append(line));
  else document.querySelector('body > [data-said]')!.append(line);
}

/** What is written in there. Each paragraph is said on its own, or a heading would run into what stands under it. */
const sayAll = (message: HTMLElement): void => message.innerText.split(/\n+/).forEach(say);

interface StatusProps extends Omit<ComponentProps<'p'>, 'role' | 'aria-live' | 'ref'> {
  ref?: (message: HTMLElement | null) => void;
  /** What is said, if the eyes are told it in another way, such as with an arrow between two sizes. */
  words?: string;
}

/**
 * A message that is said as it comes, and again if it says something else by then. For itself it is silent, because some
 * screen readers do speak of what comes together with its place, and then it would be heard twice. One that says that
 * something went wrong is a `role="alert"` and needs none of this.
 */
export function Status({ ref, words, ...rest }: StatusProps) {
  const own = useRef<HTMLElement>(null);
  const last = useRef<string>(undefined);
  // Not another one with every render, or the page would be led to the message again and again.
  const both = useCallback((message: HTMLElement | null) => {
    own.current = message;
    ref?.(message);
  }, [ref]);
  useEffect(() => {
    const now = words ?? own.current!.textContent;
    if (now === last.current) return;
    last.current = now;
    if (words === undefined) sayAll(own.current!);
    else say(words);
  });
  return <p {...rest} role="status" aria-live="off" ref={both} />;
}

/** The same for the `ref` of a whole panel. It is said once, as it comes, and not from the beginning with each thing that changes in it. */
export function sayPanel(panel: HTMLElement | null): void {
  if (panel) sayAll(panel);
}

/**
 * Says what is being worked on if that takes long, and how far it has got by then. To hear of every page would be too much.
 * Null while there is no such work.
 */
export function useProgress(text: string | null | undefined): void {
  const latest = useRef(text);
  useEffect(() => {
    latest.current = text;
  });
  const isBusy = Boolean(text);
  useEffect(() => {
    if (!isBusy) return;
    const tell = () => {
      say(latest.current!);
      timer = setTimeout(tell, AGAIN);
    };
    let timer = setTimeout(tell, LONG);
    return () => clearTimeout(timer);
  }, [isBusy]);
}
