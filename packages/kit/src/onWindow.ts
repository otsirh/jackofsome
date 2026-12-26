type Act = (event: Event) => void;

/** What is done at each kind of event, and how many have asked for it. */
const acts = new Map<string, Map<Act, number>>();
/** Before anything on the page hears of it, and also to hold back what the browser would do by itself, such as scrolling. */
const OPTIONS = { capture: true, passive: false };

function tell(event: Event): void {
  for (const act of acts.get(event.type)!.keys()) act(event);
}

/**
 * Does this at every event of a kind, wherever on the page it happens, until the function that it returns is called. What
 * several ask for is done once, until the last of them has stopped.
 *
 * That is for things of which there can be thousands, such as the pages of a document. If each had a listener of its own,
 * the browser would need some milliseconds for them at every move of the mouse.
 */
export function onWindow<Type extends keyof WindowEventMap>(type: Type, act: (event: WindowEventMap[Type]) => void): () => void {
  const all = acts.get(type) ?? new Map<Act, number>();
  acts.set(type, all);
  const own = act as Act;
  if (all.size === 0) window.addEventListener(type, tell, OPTIONS);
  all.set(own, (all.get(own) ?? 0) + 1);
  return () => {
    const left = all.get(own)! - 1;
    if (left > 0) return void all.set(own, left);
    all.delete(own);
    if (all.size === 0) window.removeEventListener(type, tell, OPTIONS);
  };
}
