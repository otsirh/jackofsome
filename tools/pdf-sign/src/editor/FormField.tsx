import { useLang, useMessages } from '@jackofsome/kit';
import type { CSSProperties } from 'react';
import { fieldText } from '../engine/characters.ts';
import { isOn } from '../engine/read.ts';
import { fieldFontSize } from '../engine/text.ts';
import type { ButtonWidget, FieldValue, Widget } from '../engine/types.ts';
import { documentFontFamily } from '../fonts.ts';
import { messages } from '../messages.ts';
import css from '../pdf-sign.module.css';
import { typed } from './typed.ts';

interface Props {
  widget: Widget;
  value: FieldValue;
  /** The widget named by the value of a checkbox or radio field. */
  chosen: ButtonWidget | undefined;
  scale: number;
  onChange: (value: FieldValue) => void;
  onSign: () => void;
}

export function FormField({ widget, value, chosen, scale, onChange, onSign }: Props) {
  const t = useMessages(messages);
  const lang = useLang();
  const { rect, label, readOnly } = widget;
  const style: CSSProperties = {
    left: rect.x * scale,
    top: rect.y * scale,
    width: rect.width * scale,
    height: rect.height * scale,
  };
  // The title is the name of the field for a screen reader too. In an `aria-label` browsers look for words such as
  // "Street address" and "Card number", and offer to keep what is typed into a contract, whatever `autocomplete` says.
  const common = { className: css.formField, 'data-field': widget.id, title: label, disabled: readOnly };

  if (widget.kind === 'signature') {
    return (
      <button type="button" {...common} aria-label={label} className={css.signField} style={style} onClick={onSign}><span>{t.signHere}</span></button>
    );
  }

  if (widget.kind === 'text') {
    const size = fieldFontSize(widget) * scale;
    const text = {
      ...common,
      value: value as string,
      maxLength: widget.maxLength || undefined,
      ...typed((written, whole) => fieldText(widget, written, whole), onChange),
    };
    Object.assign(style, { fontSize: size, textAlign: widget.align, fontFamily: documentFontFamily(text.value, lang) });
    if (widget.multiline) return <textarea autoComplete="off" dir="auto" {...text} style={style} />;
    if (widget.comb) {
      // One cell per character: a monospaced advance equal to the cell width.
      const cell = style.width as number / widget.maxLength;
      Object.assign(style, { fontFamily: 'monospace', letterSpacing: `calc(${cell}px - 1ch)`, paddingLeft: `calc(${cell / 2}px - .5ch)`, paddingRight: 0, textAlign: 'left' });
    }
    return <input type="text" autoComplete="off" dir={widget.comb ? undefined : 'auto'} {...text} style={style} />;
  }

  if (widget.kind === 'choice') {
    style.fontSize = Math.min(12, rect.height * 0.65) * scale;
    const selected = value as string[];
    style.fontFamily = documentFontFamily(widget.options.map((option) => option.label).join(' '), lang);
    if (widget.multiple) {
      return (
        <select
          multiple autoComplete="off" {...common} style={{ ...style, fontSize: 11 * scale }} value={selected}
          onChange={(event) => onChange([...event.target.selectedOptions].map((option) => option.value))}
        >
          {widget.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      );
    }
    return (
      <select
        autoComplete="off" {...common} style={style} value={selected[0] ?? ''}
        onChange={(event) => onChange(event.target.value ? [event.target.value] : [])}
      >
        {!widget.options.some((option) => option.value === '') && <option value="" />}
        {widget.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    );
  }

  const on = isOn(widget, chosen);
  return (
    <input
      {...common}
      type={widget.kind}
      // Radio groups are switched by our state, not by the browser's name grouping.
      checked={on}
      style={style}
      data-round={widget.kind === 'radio' || undefined}
      onChange={() => onChange(on ? '' : widget.id)}
      // Browsers do not report a click on a radio that is already on; it clears the choice.
      onClick={widget.kind === 'radio' && on ? () => onChange('') : undefined}
    />
  );
}
