// What tooNew.test.ts has to find, each asked for in another way. Nothing of it ever runs.

export function sample(context: CanvasRenderingContext2D, dialog: HTMLDialogElement, known: Partial<TextMetrics>, words: readonly string[]) {
  const { fontBoundingBoxAscent: above, ...rest } = context.measureText('x');
  // A test can look into a canvas that only says what it has.
  if ('lang' in context) return [above, rest, known['fontBoundingBoxDescent']];
  dialog.checkVisibility();
  window.addEventListener('scrollend', () => {}, { once: true });
  void fetch('/', { priority: 'low' });
  return [words.toSorted(), new ClipboardItem({}), Intl.Segmenter, document.createElement('canvas').getContext('2d', { willReadFrequently: true })];
}

/** It has names that a browser has as well, and they are its own. */
export const own = (shown: { lang: string; showPopover(): void }) => [shown.lang, shown.showPopover()];

export const Sample = () => (
  <search onScrollEnd={() => {}} style={{ textWrap: 'balance' }}>
    <input autoCorrect="off" /><link rel="modulepreload" />
  </search>
);
