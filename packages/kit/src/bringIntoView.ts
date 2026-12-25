/**
 * For the `ref` of a message about what has just been done. The toolbar with "Download" follows
 * the person down the page, and the message stands above everything, where it would not be seen.
 */
export const bringIntoView = (message: HTMLElement | null) => message?.scrollIntoView({ behavior: 'smooth', block: 'center' });
