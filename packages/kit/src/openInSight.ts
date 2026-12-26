import { visibleWindow } from './visiblePart.ts';

/**
 * Opens a dialog in the size it always has, and in the middle of what is seen, on a page that has been made larger too. It
 * would open as large as the page, with its buttons out of the screen. An iPhone makes a page larger by itself as soon as
 * somebody goes into a field with small letters, which most fields of a form have, and leaves it so. And two fingers could not
 * make it smaller again where they come down on the pad for the signature, which takes every touch.
 *
 * What is given back is to be called before the dialog is closed.
 */
export function openInSight(dialog: HTMLDialogElement): () => void {
  const view = window.visualViewport!;
  const page = document.documentElement;
  let seen = view.height;
  let size = 1;
  // From the middle of the window, where every dialog opens, to the middle of what is seen. It has to be there before it opens:
  // Chromium moves the page to the button that gets the focus, and then the person is no longer where they have been.
  let x = view.offsetLeft + (view.width - page.clientWidth) / 2;
  let y = view.offsetTop + (view.height - page.clientHeight) / 2;
  const place = () => {
    size = Math.min(1, 1 / view.scale);
    // It becomes smaller around its middle. So it stays there also when it gets another height.
    dialog.style.transform = size === 1 ? '' : `translate(${x}px, ${y}px) scale(${size})`;
  };
  const moveToMiddle = () => {
    const [box, sight] = [dialog.getBoundingClientRect(), visibleWindow()];
    x += (sight.left + sight.right - box.left - box.right) / 2;
    y += (sight.top + sight.bottom - box.top - box.bottom) / 2;
    place();
  };
  const onResize = () => {
    // A person who makes the page still larger wants to see something in the dialog. A keyboard that has gone leaves more room.
    const isTooSmall = view.scale * size < 0.99;
    const hasMoreRoom = size < 1 && view.height > seen + 1;
    seen = view.height;
    if (isTooSmall || hasMoreRoom) moveToMiddle();
  };
  place();
  dialog.showModal();
  // The window of a phone is a little higher than the page says while the bar with the address is small.
  if (size < 1) moveToMiddle();
  view.addEventListener('resize', onResize);
  return () => view.removeEventListener('resize', onResize);
}
