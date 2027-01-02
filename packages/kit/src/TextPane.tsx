import {
  useCallback, useEffect, useEffectEvent, useId, useMemo, useRef, type ClipboardEvent, type DragEvent, type KeyboardEvent, type MouseEvent,
  type RefObject,
} from 'react';
import { hasToWrap } from './direction.ts';
import { readText } from './files.ts';
import { direction, useLang, useMessages } from './i18n.ts';
import { broughtByKeyboard } from './keyboard.ts';
import { historyShortcut, ignoreHeldKey } from './keys.ts';
import { useLate } from './late.ts';
import { afterChange, inBox, opened as asOpened, useLineEnds } from './lineEnds.ts';
import { messages } from './messages.ts';
import { formatBytes } from './numbers.ts';
import { FileError } from './reading.ts';
import { Status } from './said.tsx';
import { Sentence, setApart, type Elements } from './Sentence.tsx';
import { STAYS_HERE } from './staysHere.ts';
import { awaiting, broughtBack, changed, cleared, isLarge, notOpened, opened, pasted, savedElsewhere, type TextBox } from './textBox.ts';
import { usePageFiles } from './usePageFiles.ts';
import { useSettled } from './useSettled.ts';

type Step = (box: TextBox) => TextBox;

/** Bytes. A file with more is not open at once. */
const LARGE = 3_000_000;

interface Props {
  label: string;
  placeholder: string;
  box: TextBox;
  /** Has to work also when the pane is gone: a file may be read by then. */
  onChange: (step: Step) => void;
  /** Keeps a file's line ends, also while it is edited. Otherwise the text is exactly what the box holds, and that knows only \n. */
  keepLineEnds?: boolean;
  /** Given while there is room for two files at once: takes them if they come together. */
  onPair?: (files: File[]) => void;
  inputRef?: RefObject<HTMLTextAreaElement | null>;
  children?: Elements;
}

/**
 * A text box that text can be typed or pasted into, or a file dropped on. While it is empty, it takes a file that is dropped
 * or pasted anywhere on the page. A text that is in it gives way only to a file dropped on the box itself.
 *
 * A text that somebody has typed gives way to nothing for good: under the box is a button that brings it back.
 *
 * Of a large text the box has only a part, and it cannot be written in, see `isLarge()`. All else goes by the whole text.
 */
export function TextPane({ label, placeholder, box, onChange, keepLineEnds, onPair, inputRef, children }: Props) {
  const { text, from, awaited, failure, before, edited, filled, part } = box;
  const t = useMessages(messages);
  const lang = useLang();
  const id = useId();
  const pane = useRef<HTMLElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const opening = awaited !== undefined;
  // It is there at once, unless it has to come from iCloud or a network drive first.
  // A large one takes a while in any case, and some of that time the page cannot say anything.
  const slow = (useSettled(opening, 400) && opening) || (awaited !== undefined && awaited.size > LARGE);
  const isLate = useLate(awaited);

  const shown = useMemo(() => (part ? text.slice(part.start, part.end) : text), [text, part]);
  const typing = useLineEnds(shown, (text, how) => onChange((box) => changed(box, text, how)));
  const wraps = useMemo(() => hasToWrap(typing.value, direction(lang)), [typing.value, lang]);

  const read = useEffectEvent((file: File) => {
    const arrive = (step: Step) => onChange((box) => (box.awaited === file ? step(box) : box));
    readText(file, lang, { keepLineEnds }).then(
      (text) => arrive((box) => opened(box, text, file)),
      (error: unknown) => arrive((box) => notOpened(box, error instanceof FileError ? error.reason : 'notText')),
    );
  });
  useEffect(() => {
    if (awaited) read(awaited);
  }, [awaited]);
  const { over, take } = usePageFiles((files) => {
    if (onPair && files.length > 1) onPair(files);
    else onChange((box) => awaiting(box, files[0]!));
  }, { box: pane, atMost: onPair ? 2 : 1 });

  /** What one box leaves to the next: whether the cursor was in it, and the height that somebody gave it. */
  const left = useRef({ focus: false, height: '' });
  const attach = useCallback((input: HTMLTextAreaElement) => {
    if (inputRef) inputRef.current = input;
    input.style.height = left.current.height;
    if (left.current.focus) {
      input.focus({ preventScroll: true });
      ignoreHeldKey();
    }
    left.current.focus = false;
    return () => {
      left.current = { focus: left.current.focus || input === document.activeElement, height: input.style.height };
    };
  }, [inputRef]);
  /** For a button that goes away when it is pressed. What the keyboard is wanted for next is the box. */
  const press = (step: Step) => ({ currentTarget }: MouseEvent<HTMLButtonElement>) => {
    left.current.focus = broughtByKeyboard(currentTarget);
    onChange(step);
  };

  /** In a new box the browser has nothing to undo. */
  const onKeyDown = (event: KeyboardEvent) => {
    if (!before || edited || historyShortcut(event.nativeEvent) !== 'undo') return;
    event.preventDefault();
    onChange(broughtBack);
  };
  const onCopy = ({ currentTarget: { selectionStart, selectionEnd, value } }: ClipboardEvent<HTMLTextAreaElement>) => {
    if (!part && selectionStart === 0 && selectionEnd === value.length) onChange((box) => savedElsewhere(box, box.text));
  };
  /** A large text does not get into the box, which would hold the page for seconds or close the tab. It comes as from a file. */
  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const { selectionStart, selectionEnd, value } = event.currentTarget;
    const put = inBox(event.clipboardData.getData('text/plain'));
    const whole = part ? put : value.slice(0, selectionStart) + put + value.slice(selectionEnd);
    // A text that became so large while somebody typed stays in the box, whatever little is added to it.
    if (!isLarge(isLarge(text) ? put : whole)) return typing.onPaste(event);
    event.preventDefault();
    const now = part ? put : afterChange(asOpened(text), whole, put).text;
    onChange((box) => pasted(box, now, whole === put));
  };
  const onDrop = (event: DragEvent<HTMLTextAreaElement>) => {
    const put = event.dataTransfer.files.length > 0 ? '' : inBox(event.dataTransfer.getData('text/plain'));
    if (!isLarge(put)) return;
    event.preventDefault();
    onChange((box) => pasted(box, put, true));
  };

  return (
    <section
      ref={pane} data-files-from={text === '' ? 'page' : 'here'} data-file-awaited={opening || undefined}
      className={over ? 'text-pane text-pane-over' : 'text-pane'}
    >
      <header>
        <label htmlFor={id}>{label}</label>
        {text !== '' && <button type="button" className="btn btn-quiet" onClick={press(cleared)}>{t.clear}</button>}
        <button type="button" className="btn btn-quiet" onClick={() => picker.current?.click()}>{t.openFile}</button>
        <input
          ref={picker} type="file" hidden
          onChange={(event) => {
            take([...(event.target.files ?? [])]);
            event.target.value = '';
          }}
        />
      </header>
      {/* A new box for every text that nobody has typed. In one that is filled anew, Chromium and Safari still know the steps
          that led to the old text, and "Redo" would write its letters into the new one. */}
      <textarea
        key={filled} ref={attach} id={id} placeholder={placeholder} data-wrap={wraps || undefined} readOnly={part !== undefined} {...typing}
        onKeyDown={onKeyDown} onCopy={onCopy} onCut={onCopy} onPaste={onPaste} onDrop={onDrop}
        {...STAYS_HERE} autoCapitalize="off" autoCorrect="off"
      />
      {slow ? <Status>{isLate ? t.late(1) : t.opening}</Status>
        : failure && <p className="error" role="alert">{failure === 'notText' ? t.notText : t.fileFailures[failure]}</p>}
      <div aria-live="polite">
        {part && (
          <div className="notice text-pane-before">
            <p><Sentence>{t.onlyPart(from ? `${setApart(from.name)}, ${formatBytes(from.size, lang)}` : '')}</Sentence></p>
          </div>
        )}
        {before && (
          <div className="notice text-pane-before">
            <p>{t.earlier}</p>
            <button type="button" className="btn" data-once onClick={press(broughtBack)}>{t.bringBack}</button>
          </div>
        )}
      </div>
      {children}
    </section>
  );
}
