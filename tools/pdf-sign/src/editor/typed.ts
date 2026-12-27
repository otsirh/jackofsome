import type { ChangeEvent, ClipboardEvent, CompositionEvent } from 'react';
import { flushSync } from 'react-dom';

type Box = HTMLInputElement | HTMLTextAreaElement;

/** Where an input method is at work, with which Japanese, Chinese and Korean are typed. */
const composing = new WeakSet<Box>();

/** A page has room for no more than 140 lines, in the smallest letters. */
const MANY_LINES = 200;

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
     *
     * In that way browsers put it in line by line, as if it was typed. The page would stand still for many seconds with
     * a whole document. Such a text they paste by themselves, at once, and it is cleaned after that.
     */
    onPaste(event: ClipboardEvent<Box>) {
      const pasted = event.clipboardData.getData('text/plain');
      // What joins two letters or keeps them apart can also be pasted by itself, between them.
      const text = clean(pasted, event.currentTarget.value + pasted);
      const isLong = text.split('\n', MANY_LINES).length === MANY_LINES;
      if (text !== pasted && !isLong && document.execCommand('insertText', false, text)) event.preventDefault();
    },
    /** Everything else: keys, a text that is dragged in, the emoji of a phone. */
    onChange({ target: box, nativeEvent }: ChangeEvent<Box>) {
      const { inputType } = nativeEvent as Partial<InputEvent>;
      // What an input method suggests is its own until the person accepts it. To change that would end its work. And a text
      // that is dragged about in the box is on its way. If the box was written into now, it would not find its place there.
      if (composing.has(box) || inputType === 'deleteByDrag') onType(box.value, inputType, false);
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
