/**
 * How the page goes to another place by itself. It glides, so that the eye can follow. Movement makes some people sick, and
 * whoever has asked the system for less of it is there at once.
 */
export const smoothly = (): ScrollBehavior => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');

/**
 * For the `ref` of a message about what has just been done. The toolbar with "Download" follows
 * the person down the page, and the message stands above everything, where it would not be seen.
 */
export const bringIntoView = (message: HTMLElement | null) => message?.scrollIntoView({ behavior: smoothly(), block: 'center' });
