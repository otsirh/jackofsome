import { belongsToInputMethod, useLang, useMessages } from '@jackofsome/kit';
import { useEffect, useRef } from 'react';
import { plainText } from '../engine/characters.ts';
import { startsRight } from '../engine/scripts.ts';
import type { TextItem } from '../engine/types.ts';
import { documentFontFamily } from '../fonts.ts';
import { messages } from '../messages.ts';
import css from '../pdf-sign.module.css';
import { ItemTools } from './PlacedItem.tsx';
import { typed } from './typed.ts';

interface Props {
  draft: TextItem;
  /** The id of the text on how to finish. */
  describedBy: string;
  scale: number;
  onType: (text: string) => void;
  onResize: (larger: boolean) => void;
  onCommit: () => void;
  onRemove: () => void;
}

/** Text while it is being typed. It becomes an item once the user is done. */
export function TextDraft({ draft, describedBy, scale, onType, onResize, onCommit, onRemove }: Props) {
  const t = useMessages(messages);
  const lang = useLang();
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const element = input.current!;
    element.focus({ preventScroll: true });
    element.setSelectionRange(element.value.length, element.value.length);
  }, [draft.id]);

  return (
    <div
      className={css.draft}
      data-draft
      data-right={startsRight(draft.text) || undefined}
      style={{ left: draft.x * scale, top: draft.y * scale, fontSize: draft.size * scale, fontFamily: documentFontFamily(draft.text, lang) }}
      onClick={(event) => event.stopPropagation()}
      // The buttons are a part of it: with the keyboard they are gone to from the text, which stays open.
      onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && onCommit()}
      onKeyDown={(event) => {
        // On the buttons as well the keys are for this text. The page would put the tool away, or undo something else.
        event.stopPropagation();
        if (event.key === 'Escape' && !belongsToInputMethod(event.nativeEvent)) (event.target as HTMLElement).blur();
      }}
    >
      {/* The hidden copy gives the box its size; the textarea fills it. */}
      <span className={css.itemText} aria-hidden="true">{draft.text + '\u200b'}</span>
      <textarea
        ref={input}
        dir="auto"
        aria-label={t.text}
        aria-describedby={describedBy}
        value={draft.text}
        autoComplete="off"
        spellCheck={false}
        {...typed(plainText, onType)}
      />
      <ItemTools below={draft.y * scale < 56} onResize={onResize} onRemove={onRemove} />
    </div>
  );
}
