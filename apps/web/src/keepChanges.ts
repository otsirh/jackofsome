/**
 * Keeps what is typed or chosen in Safari just when something else arrives.
 *
 * What waits for an answer there, such as a file that is being read, goes on after the next listener that runs. When a
 * field had changed and nothing had been heard before it, that listener was React's, about to hear of it: the page was
 * drawn anew first, with the field as React knew it, and the change was gone. Of the two listeners here each has a test
 * in `keep-changes.spec.ts` that fails without it.
 */
export function keepChanges(): void {
  // It does nothing, and yet it has to stay: it runs before a text changes, so what waits goes on before that too. A
  // key would do the same, but none is heard when an input method puts in the chosen word, or a text is changed from a
  // menu.
  window.addEventListener('beforeinput', () => {});

  // Nothing at all is heard before a choice from a list. So it is made once more, just before React looks.
  window.addEventListener('input', ({ target }) => {
    if (!(target instanceof HTMLSelectElement) || target.multiple) return;
    const { selectedIndex } = target;
    target.addEventListener('change', () => { target.selectedIndex = selectedIndex; }, { once: true });
  }, true);
}
