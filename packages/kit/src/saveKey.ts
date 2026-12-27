import { whenLetGo } from './atWork.ts';
import { isSaveShortcut } from './keys.ts';

/** What says of a button that Ctrl+S presses it, to a screen reader as well: see `DownloadButton`. */
const BUTTON = '[aria-keyshortcuts$="+S"]';
const DIALOG = 'dialog[open]';

/** It was pressed already, and waits until whatever is held has been let go. */
let isWaiting = false;

/**
 * Everywhere else Ctrl+S, or ⌘S on a Mac, saves what one is working on. A browser saves the web page with it, and whoever
 * presses Enter there out of habit believes that "Sign a PDF.html" is the signed contract. So for the whole site, and
 * wherever the focus is, the key presses the button for the finished file.
 *
 * It presses that very button, and does not call what is behind it. So whatever holds for a press holds for the key: a
 * button that is off does nothing, a second press in a row gives no second file, and the page goes to what the tool says.
 *
 * As long as something is open, the browser does not get the key, whether anything comes of it or not. Where no file can be
 * made of it as it is, and the button for one is not there, `data-no-file` says that something is open.
 */
export function saveWithKey(): void {
  // Heard here before any tool hears of it: a text box may keep its keys to itself.
  window.addEventListener('keydown', onKeyDown, true);
}

function onKeyDown(event: KeyboardEvent): void {
  if (!isSaveShortcut(event) || !document.querySelector(`${BUTTON}, ${DIALOG}, [data-no-file]`)) return;
  event.preventDefault();
  if (event.repeat || isWaiting || isElsewhere()) return;
  isWaiting = true;
  // What is just being drawn or moved is in no file before it is let go.
  whenLetGo(() => {
    isWaiting = false;
    if (!isElsewhere()) document.querySelector<HTMLElement>(BUTTON)?.click();
  });
}

/** Whoever has a dialog open is about something else. One can also come by itself, for the password of a file that has just arrived. */
const isElsewhere = () => document.querySelector(DIALOG) !== null;
