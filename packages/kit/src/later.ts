/**
 * Does something after so many milliseconds, once the page has heard of all that has happened until then, and returns the way to
 * call it off. In a page that was busy, a timer may come before the moves of a finger, or before the news that the browser has
 * scrolled. Those come with the next frame or right after it. Before the one after that they were there every time, in
 * Chromium and in the Safari of an iPad.
 */
export function later(time: number, act: () => void): () => void {
  let frame = 0;
  const timer = setTimeout(() => (frame = requestAnimationFrame(() => (frame = requestAnimationFrame(act)))), time);
  return () => {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
  };
}
