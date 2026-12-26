import type { ChangeEvent, ClipboardEvent, CompositionEvent } from 'react';
import { flushSync } from 'react-dom';

type Box = HTMLInputElement | HTMLTextAreaElement;

/** Where an input method is at work, with which Japanese, Chinese and Korean are typed. */
const composing = new WeakSet<Box>();

/**
 * For a box to write in: whatever comes into it is cleaned at once, so that it shows what the file will have.
 *
 * The undo of the browser knows only of what it has put there itself. So it cannot take back what was cleaned, and neither
 * what a program has filled in, such as one that keeps passwords. That comes without an `inputType`.
 */
export const typed = (
  clean: (text: string, whole: string) => string,
  onType: (text: string, inputType: string | undefined, isCleaned: boolean) => void,
) => {
  const take = (box: Box, inputType: string | undefined) => {
    const written = box.value;
    const text = clean(written, written);
    if (text !== written) {
      const caret = clean(written.slice(0, box.selectionStart!), written).length;
      box.value = text;
      box.setSelectionRange(caret, caret);
    }
    onType(text, inputType, text !== written);
  };
  return {
    /**
     * Of a pasted text a field takes no more than its form allows. Marks that nobody can see would count, and push
     * the last digits of a number out. So the text goes in cleaned, in the one way that Undo knows about.
     */
    onPaste(event: ClipboardEvent<Box>) {
      const pasted = event.clipboardData.getData('text/plain');
      // What joins two letters or keeps them apart can also be pasted by itself, between them.
      const text = clean(pasted, event.currentTarget.value + pasted);
      if (text !== pasted && document.execCommand('insertText', false, text)) event.preventDefault();
    },
    /** Everything else: keys, a text that is dragged in, the emoji of a phone. */
    onChange({ target: box, nativeEvent }: ChangeEvent<Box>) {
      const { inputType } = nativeEvent as Partial<InputEvent>;
      // What an input method suggests is its own until the person accepts it. To change that would end its work.
      if (composing.has(box)) onType(box.value, inputType, false);
      else take(box, inputType);
    },
    onCompositionStart({ currentTarget: box }: CompositionEvent<Box>) {
      composing.add(box);
    },
    onCompositionEnd({ currentTarget: box }: CompositionEvent<Box>) {
      composing.delete(box);
      // Firefox tells of the same text once more, right after this. By then the page has to know it, or it would count twice.
      // React sees to that by itself only after a change.
      flushSync(() => take(box, 'insertFromComposition'));
    },
  };
};
