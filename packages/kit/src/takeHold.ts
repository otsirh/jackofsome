/**
 * For the press with which the hand takes hold of something on the page, to move it or to draw.
 *
 * If text is selected there, by Ctrl+A or a double click, the browser takes the same press for a drag of that text. It
 * keeps the pointer to itself, and what the hand meant to move stays behind. So the selection goes, and none begins until
 * the pointer is let go: once something is dragged past the edge of its page, Safari selects what lies around.
 */
export function takeHold(): void {
  window.getSelection()?.removeAllRanges();
  const letGo = new AbortController();
  const options = { capture: true, signal: letGo.signal };
  window.addEventListener('selectstart', (event) => event.preventDefault(), options);
  // Or until the next press, if the pointer is let go where the page cannot see it, over another window for one.
  for (const type of ['pointerup', 'pointercancel', 'pointerdown']) window.addEventListener(type, () => letGo.abort(), options);
}
