import { useEffect, useEffectEvent, useId, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { hasToWrap } from './direction.ts';
import { readText } from './files.ts';
import { direction, useLang, useMessages } from './i18n.ts';
import { broughtByKeyboard } from './keyboard.ts';
import { ignoreHeldKey } from './keys.ts';
import { useLineEnds } from './lineEnds.ts';
import { messages } from './messages.ts';
import { FileError, type FileFailure } from './reading.ts';
import { STAYS_HERE } from './staysHere.ts';
import { usePageFiles } from './usePageFiles.ts';
import { useSettled } from './useSettled.ts';

interface Props {
  label: string;
  placeholder: string;
  value: string;
  /** `from` is the file that the text was read from, unless somebody typed it. */
  onChange: (value: string, from?: File) => void;
  /** A file to start with, read as if it had been dropped on the pane. */
  file?: File | null;
  /** Keeps a file's line ends, also while it is edited. Otherwise the text is exactly what the box holds, and that knows only \n. */
  keepLineEnds?: boolean;
  /** Given while there is room for two files at once: takes them if they come together. */
  onPair?: (files: File[]) => void;
  inputRef?: Ref<HTMLTextAreaElement>;
  children?: ReactNode;
}

/**
 * A text box that text can be typed or pasted into, or a file dropped on. While it is empty, it takes a file that is dropped
 * or pasted anywhere on the page. A text that is in it gives way only to a file dropped on the box itself.
 */
export function TextPane({ label, placeholder, value, onChange, file, keepLineEnds, onPair, inputRef, children }: Props) {
  const t = useMessages(messages);
  const lang = useLang();
  const id = useId();
  const box = useRef<HTMLElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [failure, setFailure] = useState<'notText' | FileFailure | null>(null);
  /** The file that the box waits for. What was given before it, or before something was typed, is not wanted any more. */
  const awaited = useRef<File>(null);
  const [opening, setOpening] = useState(false);
  // It is there at once, unless it has to come from iCloud or a network drive first.
  const slow = useSettled(opening, 400) && opening;

  const change = (text: string, from?: File) => {
    setOpening(awaited.current !== null);
    setFailure(null);
    onChange(text, from);
  };
  const typing = useLineEnds(value, (text) => {
    awaited.current = null;
    change(text);
  });
  const wraps = useMemo(() => hasToWrap(typing.value, direction(lang)), [typing.value, lang]);
  const open = (opened: File | undefined) => {
    if (!opened) return;
    awaited.current = opened;
    setOpening(true);
    /** Ends the waiting. False if this file is not the one that is waited for any more. */
    const arrives = () => {
      if (awaited.current !== opened) return false;
      awaited.current = null;
      setOpening(false);
      return true;
    };
    readText(opened, lang, { keepLineEnds }).then(
      (text) => arrives() && change(text, opened),
      (error: unknown) => arrives() && setFailure(error instanceof FileError ? error.reason : 'notText'),
    );
  };
  // Only when the file is given: a new language must not bring it back over what was typed since.
  const openGiven = useEffectEvent(open);
  useEffect(() => {
    if (file) openGiven(file);
  }, [file]);
  const { over, take } = usePageFiles((files) => (onPair && files.length > 1 ? onPair(files) : open(files[0])), { box, atMost: onPair ? 2 : 1 });

  return (
    <section ref={box} data-files-from={value === '' ? 'page' : 'here'} className={over ? 'text-pane text-pane-over' : 'text-pane'}>
      <header>
        <label htmlFor={id}>{label}</label>
        {value !== '' && (
          <button
            type="button" className="btn btn-quiet"
            onClick={({ currentTarget }) => {
              // The button goes away with the text. What the keyboard is wanted for next is the box.
              if (broughtByKeyboard(currentTarget)) {
                box.current!.querySelector('textarea')!.focus();
                ignoreHeldKey();
              }
              change('');
            }}
          >
            {t.clear}
          </button>
        )}
        <button type="button" className="btn btn-quiet" onClick={() => picker.current?.click()}>{t.openFile}</button>
        <input
          ref={picker} type="file" hidden
          onChange={(event) => {
            take([...(event.target.files ?? [])]);
            event.target.value = '';
          }}
        />
      </header>
      <textarea
        ref={inputRef} id={id} placeholder={placeholder} data-wrap={wraps || undefined} {...typing}
        {...STAYS_HERE} autoCapitalize="off" autoCorrect="off"
      />
      {slow ? <p role="status">{t.opening}</p>
        : failure && <p className="error" role="alert">{failure === 'notText' ? t.notText : t.fileFailures[failure]}</p>}
      {children}
    </section>
  );
}
