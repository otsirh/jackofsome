import { belongsToInputMethod, historyShortcut, STAYS_HERE, typed, typingBox, useAboveKeyboard, useExactLetters, useLang, useMessages } from '@jackofsome/kit';
import { useEffect, useRef } from 'react';
import { plainText } from '../engine/characters.ts';
import { startsRight } from '../engine/scripts.ts';
import type { TextItem } from '../engine/types.ts';
import { documentFontFamily, textBlock } from '../fonts.ts';
import { messages } from '../messages.ts';
import css from '../pdf-sign.module.css';
import { growsLeft, type Size } from './place.ts';
import { ItemTools } from './PlacedItem.tsx';
import { lowerInFile } from './quirks.ts';

interface Props {
  draft: TextItem;
  /** The id of the text on how to finish. */
  describedBy: string;
  /** The size of the page, in points. */
  page: Size;
  scale: number;
  onType: (text: string, typing?: string) => void;
  onResize: (larger: boolean) => void;
  onCommit: () => void;
  onRemove: () => void;
}

/** Text while it is being typed. It becomes an item once the user is done. */
export function TextDraft({ draft, describedBy, page, scale, onType, onResize, onCommit, onRemove }: Props) {
  const t = useMessages(messages);
  const lang = useLang();
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const element = input.current!;
    element.focus({ preventScroll: true });
    element.setSelectionRange(element.value.length, element.value.length);
  }, [draft.id]);
  useAboveKeyboard(input, draft);

  const exact = useExactLetters();
  const block = textBlock(draft, page, lang);
  const fromRight = growsLeft(draft);
  // A number that stands on a line from the right is read from the left all the same. It ends where the line begins.
  const isNumber = fromRight && !startsRight(draft.text) && block.lines.length === 1;
  const { around, input: own } = typingBox(block, scale, startsRight(draft.text) || isNumber, exact);
  const fontFamily = documentFontFamily(draft.text, lang);
  const lower = lowerInFile(block.size * scale, exact(block.size * scale), fontFamily);
  // The box is wider than a single letter, and has that room where the next ones go.
  const left = fromRight ? draft.right! * scale - Number(around.width) : draft.x * scale;
  return (
    <div
      className={css.draft}
      data-draft={draft.id}
      data-from-right={fromRight || undefined}
      style={{ ...around, left, top: draft.y * scale, fontFamily }}
      onClick={(event) => event.stopPropagation()}
      // The buttons are a part of it: with the keyboard they are gone to from the text, which stays open. So it does when
      // another window or tab comes to the front: the person fetches something from there, and goes on where the cursor is.
      onBlur={(event) => event.target !== document.activeElement && !event.currentTarget.contains(event.relatedTarget) && onCommit()}
      onKeyDown={(event) => {
        // On the buttons as well the keys are for this text. The page would put the tool away, or undo something else.
        event.stopPropagation();
        if (event.key === 'Escape' && !belongsToInputMethod(event.nativeEvent)) (event.target as HTMLElement).blur();
        // From there Chromium would take back the last letter of the text, while the person looks at its size.
        else if (event.target !== input.current && historyShortcut(event.nativeEvent)) event.preventDefault();
      }}
    >
      <textarea
        ref={input}
        dir="auto"
        aria-label={t.text}
        aria-describedby={describedBy}
        value={draft.text}
        style={{ ...own, top: Number(own.top) + lower, ...(isNumber && { textAlign: 'right' }) }}
        {...STAYS_HERE}
        {...typed(plainText, onType)}
      />
      <ItemTools
        above={draft.y * scale} beside={(fromRight ? draft.right! : page.width - draft.x) * scale} onResize={onResize} onRemove={onRemove}
      />
    </div>
  );
}
