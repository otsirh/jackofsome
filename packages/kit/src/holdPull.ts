/**
 * A phone loads the page anew when somebody pulls it down past its top. That is soon done by mistake, by scrolling up in a
 * hurry, and an iPhone does not even ask before it, as it has no `beforeunload` there (https://webkit.org/b/219102). Pulled to
 * the side past its edge, as with two fingers on a touchpad, a page makes way for the one before it. Here that would bring up
 * a question that nobody expects who only wanted to see the other side of something large. So neither is let through for as
 * long as there is something to lose.
 */
export function holdPull(on: boolean): void {
  // Not `contain`: Safari knows that too, and reloads all the same (https://webkit.org/b/275947). Safari goes by the first of
  // the two, and so do newer versions of Chrome. Older ones go by the second.
  for (const { style } of [document.documentElement, document.body]) style.overscrollBehavior = on ? 'none' : '';

  // Older iPhones are said to reload in spite of it. There the page takes the pull for itself, if it begins at the top. Every
  // scroll has to wait until the page has said whether it does, so no other browser is told to ask.
  if (!('GestureEvent' in window)) return;
  // Adding them once more changes nothing.
  if (on) {
    document.addEventListener('touchstart', onTouchStart, { passive: true });
    document.addEventListener('touchmove', onTouchMove, { passive: false });
  } else {
    document.removeEventListener('touchstart', onTouchStart);
    document.removeEventListener('touchmove', onTouchMove);
  }
}

/** Where a finger came down with nothing left to scroll up to. */
let start: { x: number; y: number } | null = null;

function onTouchStart({ touches, target }: TouchEvent): void {
  start = isAtTop(target as Element) ? { x: touches[0]!.clientX, y: touches[0]!.clientY } : null;
}

function onTouchMove(event: TouchEvent): void {
  const { clientX: x, clientY: y } = event.touches[0]!;
  // Two fingers make the page larger, and one can move it sideways. Once it moves, nobody can stop it.
  if (start && event.touches.length === 1 && y - start.y > Math.abs(x - start.x) && event.cancelable) event.preventDefault();
}

/** Whether nothing is left to scroll up to, neither in the page nor in a box under the finger. */
function isAtTop(target: Element): boolean {
  for (let box: Element | null = target; box; box = box.parentElement) if (box.scrollTop > 0) return false;
  // A page that is made larger is moved in another way.
  return window.visualViewport!.pageTop < 1;
}
