import { createContext, useContext, useEffectEvent, useLayoutEffect, useState, type RefObject } from 'react';
import { glide } from './bringIntoView.ts';
import { filesOf } from './reading.ts';

/**
 * Told which files a tool took, if it was given more than it takes, and an empty list once it has taken all it was given.
 * The shell says so above the tool.
 */
export const TakenContext = createContext<(files: File[]) => void>(() => {});

/** Told what a tool did not take out of a folder, by name. The shell says this too, until other files come. */
export const LeftOutContext = createContext<(names: string[]) => void>(() => {});

interface Options {
  /** The box that the files go into, with the attribute that `boxAt` looks for. Without one they are for the page as a whole. */
  box?: RefObject<HTMLElement | null>;
  /** How many files there is room for. */
  atMost?: number;
}

/**
 * Takes the files that are dropped or pasted anywhere on the page. With null it takes none: a file must not take the place
 * of the work that is open. `over` says that files are being dragged over the page and would be taken, and `take` is the
 * way in for those that a file picker brings.
 */
export function usePageFiles(onFiles: ((files: File[]) => void) | null, { box, atMost = Infinity }: Options = {}) {
  const setTaken = useContext(TakenContext);
  const [over, setOver] = useState(false);

  const take = (files: File[]) => {
    if (files.length === 0 || !onFiles) return;
    const taken = files.slice(0, atMost);
    setTaken(taken.length < files.length ? taken : []);
    // What comes of the files is said in the box, and they may have been dropped far from it.
    if (box) glide((behavior) => box.current?.scrollIntoView({ behavior, block: 'nearest' }));
    onFiles(taken);
  };
  const receive = useEffectEvent(take);
  // A part of the page may have taken the event for itself. And what is dragged may be text or a link, which are no files.
  const takesDrop = useEffectEvent((event: DragEvent) => (
    onFiles !== null && !event.defaultPrevented && event.dataTransfer!.types.includes('Files') && (!box || boxAt(event) === box.current)
  ));
  const takesPaste = useEffectEvent((event: ClipboardEvent, files: File[]) => (
    onFiles !== null && !event.defaultPrevented && (!box || boxInUse(event) === box.current) && !isText(event, files, box?.current)
  ));

  // A layout effect, so that the box takes files from the moment it can be seen.
  useLayoutEffect(() => {
    const stop = new AbortController();
    const { signal } = stop;
    /** The part of the page that the pointer is over. */
    let entered: EventTarget | null = null;
    document.addEventListener('dragenter', ({ target }) => {
      entered = target;
    }, { signal });
    document.addEventListener('dragover', (event) => {
      const taken = takesDrop(event);
      if (taken) event.preventDefault();
      setOver(taken);
    }, { signal });
    document.addEventListener('dragleave', ({ target }) => {
      // On the way from one part to another, the new one is entered first. If none was, the pointer has left the page.
      if (target === entered) setOver(false);
    }, { signal });
    document.addEventListener('drop', (event) => {
      setOver(false);
      if (!takesDrop(event)) return;
      event.preventDefault();
      receive(filesOf(event.dataTransfer));
    }, { signal });
    document.addEventListener('paste', (event) => {
      const files = pastedFiles(event);
      if (files.length === 0 || !takesPaste(event, files)) return;
      event.preventDefault();
      receive(files);
    }, { signal });
    return () => stop.abort();
  }, []);

  return { over, take };
}

/** A box that takes files from the whole page. One that takes only what lands on it says `here`. */
const FROM_PAGE = '[data-files-from=page]';

/** Whether a file is on its way to a box. Another one would take its place, so a box that waits for none goes before it. */
const isAwaiting = (box: Element) => box.matches('[data-file-awaited]');

/**
 * The box that a file goes into when it is dropped: the one it lands on, or else the nearest of those that take files from
 * the whole page. Of two boxes side by side, that is the one in the same half of the page.
 */
function boxAt({ clientX: x, clientY: y }: DragEvent): Element | undefined {
  const distance = (box: Element) => {
    const { left, right, top, bottom } = box.getBoundingClientRect();
    return Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom));
  };
  const boxes = [...document.querySelectorAll('[data-files-from]')]
    .filter((box) => box.matches(FROM_PAGE) || distance(box) === 0)
    .sort((one, other) => distance(one) - distance(other));
  return boxes.find((box) => distance(box) === 0 || !isAwaiting(box)) ?? boxes[0];
}

/**
 * One picture that was copied may come in several formats, each as a file called `image` that the browser makes at this moment.
 * The first is all that is needed. Files from a folder can be called that too, but they were there before.
 */
function pastedFiles({ clipboardData }: ClipboardEvent): File[] {
  const files = filesOf(clipboardData);
  const isMadeNow = ({ name, lastModified }: File) => /^image\.\w+$/.test(name) && Date.now() - lastModified < 2000;
  return files.every(isMadeNow) ? files.slice(0, 1) : files;
}

/** The box that a file goes into when it is pasted: the one with the cursor in it, or else the first. */
function boxInUse({ target }: ClipboardEvent): Element | undefined {
  const boxes = [...document.querySelectorAll(FROM_PAGE)];
  return boxes.find((box) => box.contains(target as Node)) ?? boxes.find((box) => !isAwaiting(box)) ?? boxes[0];
}

/**
 * Text copied from Word or Excel comes with a picture of itself. Where text can be typed it is the text that is meant,
 * unless it is only the names of the files: a file copied on a Mac brings its name along. In names a й may be two characters.
 */
function isText({ target, clipboardData }: ClipboardEvent, files: File[], box?: HTMLElement | null): boolean {
  const field = target instanceof Element && target.matches(':read-write');
  if (!field && !box?.querySelector('textarea')) return false;
  const lines = clipboardData!.getData('text/plain').split(/[\r\n]+/).filter(Boolean);
  const names = files.map(({ name }) => name.normalize());
  return lines.length > 0 && !lines.every((line) => names.includes(line.normalize()));
}
