import { broughtDown, ownPadding, STAYS_HERE, typed, useExactLetters, useLang, useMessages } from '@jackofsome/kit';
import { useId, useMemo, useState, type ComponentProps, type CompositionEvent, type CSSProperties, type FocusEvent } from 'react';
import { flushSync } from 'react-dom';
import { keepInCells } from '../engine/cells.ts';
import { fieldText } from '../engine/characters.ts';
import { isOn, optionFor } from '../engine/read.ts';
import { MASK, MIDDLE } from '../engine/text.ts';
import type { ButtonWidget, FieldValue, Option, TextWidget, Widget } from '../engine/types.ts';
import { cellFontFamily, documentFontFamily, fitCells, fitField, fontsHere } from '../fonts.ts';
import { messages } from '../messages.ts';
import css from '../pdf-sign.module.css';
import { baselineOf } from './quirks.ts';

interface Props {
  widget: Widget;
  value: FieldValue;
  /** What stands there as long as nobody is writing in it, if the form writes the value in a way of its own. */
  look?: string;
  /** Nobody is to change it. */
  readOnly: boolean;
  /** The form does not take the value. */
  isRefused: boolean;
  /** Whether the person has given it this value. */
  isChanged: boolean;
  /** The widget named by the value of a checkbox or radio field. */
  chosen: ButtonWidget | undefined;
  /** The width of the page, in points. */
  across: number;
  scale: number;
  /**
   * `typing` is there as long as more of the same can follow: with every letter, and not with a choice. For what was cleaned
   * see `typed()`.
   */
  onChange: (value: FieldValue, typing?: string, isCleaned?: boolean) => void;
  onSign: () => void;
}

/** So many pixels of a list that other texts can be written into belong to its arrow. A finger has to find it too. */
const ARROW = 24;

/** Whether a key is just being dealt with. What a list reports now, it has done itself. A choice from its menu comes later. */
let byKey = false;
const onKey = () => {
  byKey = true;
  setTimeout(() => (byKey = false));
};

export function FormField({ widget, value, look, readOnly, isRefused, isChanged, chosen, across, scale, onChange, onSign }: Props) {
  const t = useMessages(messages);
  const { rect, label } = widget;
  const [isOpen, setOpen] = useState(false);
  // Only what has letters of its own is turned with them. What is pressed stays upright: "Sign here" is there to be read on the
  // screen, and a tick says the same whichever way it stands.
  const upright = placeOf({ ...widget, turn: 0 }, scale);
  // The title is the name of the field for a screen reader too. In an `aria-label` browsers look for words such as
  // "Street address" and "Card number", and offer to keep what is typed into a contract, whatever `autocomplete` says.
  const common = { className: css.formField, 'data-field': widget.id, title: label, disabled: readOnly, translate: 'no' as const };

  if (widget.kind === 'signature') {
    // Also where the form lets nobody fill it in: what is placed there is a picture on the page, and the field stays as it is.
    return (
      <button
        type="button" className={css.signField} data-field={widget.id} data-locked={readOnly || undefined}
        title={`${t.signHere}: ${label}`} aria-label={`${t.signHere}: ${label}`}
        style={{ ...upright, '--beside': `${(across - rect.x) * scale}px` } as CSSProperties} onClick={onSign}
      >
        <span>{t.signHere}</span>
      </button>
    );
  }

  if (widget.kind === 'password') {
    // As a field of the type "password" it would have browsers take the page for a login, and offer to keep what is in it.
    return (
      <input
        {...STAYS_HERE} {...common} disabled data-password value={widget.isFilled ? MASK : ''}
        style={{ ...placeOf(widget, scale), fontSize: Math.min(12, sizeOf(widget).height * 0.65) * scale }}
      />
    );
  }

  if (widget.kind === 'text') {
    const clean = (written: string, whole: string) => fieldText(widget, written, whole);
    const shown = isOpen || look === undefined ? value as string : look;
    const text = {
      ...common, value: shown, maxLength: widget.maxLength || undefined, 'aria-invalid': isRefused || undefined, ...typed(clean, onChange),
      onFocus({ target }: FocusEvent<HTMLInputElement | HTMLTextAreaElement>) {
        // Whoever comes here with the Tab key has all of it selected, and that goes with the text.
        const isAllSelected = target.value !== '' && target.selectionStart === 0 && target.selectionEnd === target.value.length;
        flushSync(() => setOpen(true));
        if (isAllSelected && shown !== value) target.select();
      },
      // When another window comes to the front, the person is still there.
      onBlur: ({ target }: FocusEvent) => target !== document.activeElement && setOpen(false),
    };
    if (widget.options?.length) {
      const { options } = widget;
      const option = optionFor(widget, value as string);
      const arrow = Math.min(ARROW, (sizeOf(widget).width * scale) / 2);
      // If what the form keeps an option under was written, the file will show the name of that option. Undo takes both for one.
      const onBlur = (event: FocusEvent) => {
        text.onBlur(event);
        if (option && option.label !== value && event.target !== document.activeElement) onChange(option.label, 'insertReplacementText');
      };
      return (
        <>
          <TextField widget={widget} text={{ ...text, onBlur }} isChanged={isChanged} scale={scale} arrow={arrow} />
          <List
            {...common} widget={widget} options={options} chosen={value ? [option?.value ?? value as string] : []}
            scale={scale} arrow={arrow}
            onChoose={([value = ''], typing) => onChange(options.find((option) => option.value === value)?.label ?? value, typing)}
          />
        </>
      );
    }
    if (!widget.comb) return <TextField widget={widget} text={text} isChanged={isChanged} scale={scale} />;
    // The browser counts characters, and a letter with its accents can be several.
    const keep = (written: string, cursor: number, known = text.value) => keepInCells(widget.maxLength, written, cursor, known);
    return <CellField widget={widget} text={{ ...text, maxLength: undefined, ...typed(clean, onChange, keep) }} scale={scale} />;
  }

  if (widget.kind === 'choice') {
    const { options, multiple } = widget;
    return <List {...common} aria-invalid={isRefused || undefined} widget={widget} options={options} chosen={value as string[]} multiple={multiple} scale={scale} onChoose={onChange} />;
  }

  const on = isOn(widget, chosen);
  return (
    <input
      {...common}
      type={widget.kind}
      // Radio groups are switched by our state, not by the browser's name grouping.
      checked={on}
      style={upright}
      data-round={widget.kind === 'radio' || undefined}
      data-once={widget.kind === 'radio' || undefined}
      onChange={() => onChange(on ? '' : widget.id)}
      // Browsers do not report a click on a radio that is already on; it clears the choice.
      onClick={widget.kind === 'radio' && on ? () => onChange('') : undefined}
    />
  );
}

type Turned = Pick<Widget, 'rect' | 'turn'>;

/** How large a field is the way it is read, which is on its side if it is turned. */
const sizeOf = ({ rect, turn }: Turned) => (turn % 180 === 0 ? rect : { width: rect.height, height: rect.width });

/**
 * Where a field is on the page, and turned as in the file. A box that is `larger`, for letters that would not be exact in
 * another, comes out just as large.
 */
export function placeOf(box: Turned, scale: number, larger = 1): CSSProperties {
  const { rect, turn } = box;
  const { width, height } = sizeOf(box);
  return {
    // The corner at the top left of whoever reads it. The box is turned around that one.
    left: (turn === 90 || turn === 180 ? rect.x + rect.width : rect.x) * scale,
    top: (turn === 180 || turn === 270 ? rect.y + rect.height : rect.y) * scale,
    width: width * scale * larger,
    height: height * scale * larger,
    ...(turn !== 0 && { rotate: `${turn}deg`, transformOrigin: '0 0' }),
    ...broughtDown(larger),
    // Its lines get thinner with it, and the styles make up for that.
    ...(larger > 1 && { '--larger': larger }),
  };
}

interface ListProps extends Pick<ComponentProps<'select'>, 'className' | 'title' | 'disabled' | 'translate' | 'aria-invalid'> {
  widget: Widget;
  options: Option[];
  /** The values of what is chosen. */
  chosen: string[];
  multiple?: boolean;
  scale: number;
  /** How many pixels its arrow has, if it is over a box to write in. The list lies over all of it, but lets only the arrow be seen and pressed. */
  arrow?: number;
  onChoose: (chosen: string[], typing?: string) => void;
}

/** What there is to choose from, and what the field holds besides. A form can come with something that nobody could choose in it. */
function List({ widget, options, chosen, multiple = false, scale, arrow, onChoose, ...common }: ListProps) {
  const lang = useLang();
  const { fontSize, larger } = useExactLetters()((multiple ? 11 : Math.min(12, sizeOf(widget).height * 0.65)) * scale);
  const others = chosen.filter((value) => !options.some((option) => option.value === value)).map((value) => ({ value, label: value }));
  const all = [...others, ...options];
  const style = {
    ...placeOf(widget, scale, larger),
    fontSize,
    fontFamily: documentFontFamily(all.map(({ label }) => label).join(' '), lang),
    ...(arrow && { paddingRight: arrow * larger, clipPath: `inset(0 0 0 calc(100% - ${arrow * larger}px))` }),
  };
  return (
    <select
      autoComplete="off" {...common} data-over={arrow ? true : undefined} multiple={multiple} style={style} value={multiple ? chosen : chosen[0] ?? ''}
      onKeyDown={onKey} onKeyPress={onKey}
      onChange={({ target }) => {
        const values = Array.from(target.selectedOptions, ({ value }) => value);
        // The arrows and the first letters of a name go past other options on the way to the one that is meant.
        onChoose(multiple ? values : values.filter(Boolean), byKey ? 'key' : undefined);
      }}
    >
      {!multiple && !options.some(({ value }) => value === '') && <option value="" />}
      {all.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
    </select>
  );
}

interface TextProps extends Pick<Props, 'isChanged' | 'scale'> {
  widget: TextWidget;
  /** What the box to write in is like, whether it is for one line or for several. */
  text: ComponentProps<'input'> & ComponentProps<'textarea'> & { value: string };
  /** How many pixels the arrow of a list takes from it on the right. */
  arrow?: number;
}

/**
 * A text with a cell for each letter. No style puts letters into cells, but for those that are all as wide as each other. So
 * the browser has them in a font without shapes, where it shows the cursor and what is selected, and they are drawn over
 * that: each in the middle of its cell, as in the file.
 */
function CellField({ widget, text, scale }: Omit<TextProps, 'isChanged' | 'arrow'>) {
  const lang = useLang();
  const exact = useExactLetters();
  const [isComposing, setComposing] = useState(false);
  /** How far the letters of a longer text have been moved to the left. */
  const [scrolled, setScrolled] = useState(0);
  const { width, height, maxLength: cells, align, unit } = widget;
  const { size, letters, before } = useMemo(() => fitCells(widget, text.value, lang), [widget, text.value, lang, fontsHere()]);
  const { fontSize, larger } = exact(size * unit * scale);
  const point = unit * scale * larger;
  const place = placeOf(widget, scale, larger);
  const cell = (width * point) / cells;
  // As in a field with one line.
  const lineHeight = (height / size) * fontSize;
  const fontFamily = documentFontFamily(text.value, lang);
  const lower = text.value === '' ? 0 : (height / 2 + MIDDLE * size) * point - baselineOf(`${fontSize}px/${lineHeight}px ${fontFamily}`);
  // What is in the middle stands in cells too: with an odd number of them free, there is one more on the right.
  const isUneven = align === 'center' && (cells - letters.length) % 2 === 1;
  /** The cells that are seen, and the left side of each. A file can have a text there that is as long as a book. */
  const seen = letters.map(({ text, cell: at }) => ({ text, at, left: (at - before) * cell - scrolled }))
    .filter(({ left }) => left > -cell && left < cells * cell);
  return (
    <>
      <input
        {...STAYS_HERE} {...text} dir="auto" data-cells={cells}
        style={{
          ...place,
          padding: isUneven ? `0 ${cell}px 0 0` : 0,
          fontFamily: cellFontFamily(width / cells / size),
          fontSize,
          // There is nothing left to add in that font. But a browser can have another one, or widths in whole pixels.
          letterSpacing: `calc(${cell}px - 1ch)`,
          textAlign: align,
          // The line that an input method draws under its letters has their colour. In another font they would be seen twice.
          WebkitTextFillColor: isComposing ? undefined : 'transparent',
        }}
        onCompositionStart={(event: CompositionEvent<HTMLInputElement & HTMLTextAreaElement>) => {
          setComposing(true);
          text.onCompositionStart?.(event);
        }}
        onCompositionEnd={(event: CompositionEvent<HTMLInputElement & HTMLTextAreaElement>) => {
          setComposing(false);
          text.onCompositionEnd?.(event);
        }}
        onScroll={({ currentTarget: field }) => {
          // Behind the last cell there is no room for the cursor. A browser makes some, and the first letter would be gone.
          if (field.scrollWidth - field.clientWidth < cell) field.scrollLeft = 0;
          setScrolled(field.scrollLeft);
        }}
      />
      {text.value !== '' && (
        <span className={css.letters} aria-hidden translate="no" style={{ ...place, fontFamily, fontSize, lineHeight: `${lineHeight}px` }}>
          {seen.map(({ text, at, left }) => <span key={at} style={{ left, top: lower, width: cell }}>{text}</span>)}
        </span>
      )}
    </>
  );
}

/** A text has the size, the lines and the place that it will have in the file. */
function TextField({ widget, text, isChanged, scale, arrow = 0 }: TextProps) {
  const t = useMessages(messages);
  const lang = useLang();
  const exact = useExactLetters();
  const noteId = useId();
  const { rect, width, height, multiline, align, unit } = widget;
  const fit = useMemo(() => fitField(widget, text.value, lang), [widget, text.value, lang, fontsHere()]);
  // What was in the form before is not the person's to make shorter, and it keeps the drawing that it has in the file.
  const isCut = isChanged && !fit.isWhole;
  const { fontSize, larger } = exact(fit.size * unit * scale);
  const point = unit * scale * larger;
  const place = placeOf(widget, scale, larger);
  // One line fills the box, and its letters are in the middle. What enlarges the letters by themselves does the same to a line.
  const lineHeight = ((multiline ? fit.lineHeight : height) / fit.size) * fontSize;
  const fontFamily = documentFontFamily(text.value, lang);
  /** How much further down the first line stands in the file than the browser puts it here, in its whole pixels. */
  const lower = text.value === '' ? 0 : (fit.top + fit.lineHeight / 2 + MIDDLE * fit.size) * point - baselineOf(`${fontSize}px/${lineHeight}px ${fontFamily}`);
  let [above, below, left, right] = [0, 0, fit.side * point, fit.side * point];
  if (!multiline) {
    // The box keeps its height, and the line is in the middle of what these two leave of it. So it goes half as far.
    [above, below] = [Math.max(0, 2 * lower), Math.max(0, -2 * lower)];
  } else {
    above = Math.max(0, lower);
    // The lines stay where they are. Only the side that is free gets more or less room, or both if they are in the middle.
    const share = { left: 0, center: 0.5, right: 1 }[align];
    left -= fit.wider * point * share + ownPadding();
    right -= fit.wider * point * (1 - share) + ownPadding();
  }
  // On a small page the browser can leave more empty than there should be. The box gets wider by that.
  const beyond = { left: Math.max(0, -left), right: Math.max(0, -right) };
  const box = {
    ...text,
    dir: 'auto',
    'aria-invalid': isCut || text['aria-invalid'],
    'aria-describedby': isCut ? noteId : undefined,
    style: {
      ...place,
      width: width * point + beyond.left + beyond.right,
      // To its own left, wherever that is on the page.
      ...(beyond.left > 0 && { transform: `translateX(${-beyond.left / larger}px) scale(${1 / larger})`, transformOrigin: '0 0' }),
      // In a box for one line that has a `height`, Chrome and Safari go by the fonts of the letters instead of `lineHeight`.
      // Those of other scripts would stand higher or lower than in the file, and what hangs below a letter would be cut off.
      ...(!multiline && { height: 'auto', minHeight: place.height, maxHeight: place.height }),
      padding: `${above}px ${right + beyond.right + arrow * larger}px ${below}px ${left + beyond.left}px`,
      fontFamily,
      fontSize,
      lineHeight: `${lineHeight}px`,
      textAlign: align,
      // A scroll bar would take room from the lines, and there is nothing to scroll to.
      overflow: fit.isWhole ? 'hidden' : undefined,
    },
  };
  return (
    <>
      {multiline ? <textarea {...STAYS_HERE} {...box} /> : <input {...STAYS_HERE} {...box} />}
      {isCut && (
        <span
          id={noteId} className={css.fieldNote} role="alert" dir="auto"
          style={{ left: `clamp(0px, ${rect.x * scale}px, 100% - 16.25rem)`, top: (rect.y + rect.height) * scale }}
        >
          {t.noRoom}
        </span>
      )}
    </>
  );
}
