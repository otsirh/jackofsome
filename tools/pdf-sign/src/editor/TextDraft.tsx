import { useLang, useMessages } from '@jackofsome/kit';
import { useEffect, useRef } from 'react';
import { startsRight } from '../engine/scripts.ts';
import type { TextItem } from '../engine/types.ts';
import { documentFontFamily } from '../fonts.ts';
import { messages } from '../messages.ts';
import css from '../pdf-sign.module.css';
import { ItemTools } from './PlacedItem.tsx';

interface Props {
  draft: TextItem;
  scale: number;
  onChange: (change: Partial<TextItem>) => void;
  onCommit: () => void;
  onRemove: () => void;
}

/** Text while it is being typed. It becomes an item once the user is done. */
export function TextDraft({ draft, scale, onChange, onCommit, onRemove }: Props) {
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
      data-right={startsRight(draft.text) || undefined}
      style={{ left: draft.x * scale, top: draft.y * scale, fontSize: draft.size * scale, fontFamily: documentFontFamily(draft.text, lang) }}
      onClick={(event) => event.stopPropagation()}
    >
      {/* The hidden copy gives the box its size; the textarea fills it. */}
      <span className={css.itemText} aria-hidden="true">{draft.text + '\u200b'}</span>
      <textarea
        ref={input}
        dir="auto"
        aria-label={t.text}
        value={draft.text}
        spellCheck={false}
        onChange={(event) => onChange({ text: event.target.value })}
        onBlur={onCommit}
        onKeyDown={(event) => {
          if (event.key === 'Escape') event.currentTarget.blur();
        }}
      />
      <ItemTools
        below={draft.y * scale < 56}
        onResize={(factor) => onChange({ size: Math.min(96, Math.max(5, Math.round(draft.size + (factor > 1 ? 1 : -1)))) })}
        onRemove={onRemove}
      />
    </div>
  );
}
