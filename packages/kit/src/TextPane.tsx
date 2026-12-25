import { useEffect, useEffectEvent, useId, useRef, useState, type ReactNode, type Ref } from 'react';
import { readText } from './files.ts';
import { useLang, useMessages } from './i18n.ts';
import { messages } from './messages.ts';

interface Props {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  /** A file to start with, read as if it had been dropped on the pane. */
  file?: File | null;
  /** Hands over a file's line ends as they are. Otherwise the text is exactly what the box holds, and the box knows only \n. */
  keepLineEnds?: boolean;
  inputRef?: Ref<HTMLTextAreaElement>;
  children?: ReactNode;
}

/** A text box that text can be typed or pasted into, or a file dropped on. */
export function TextPane({ label, placeholder, value, onChange, file, keepLineEnds, inputRef, children }: Props) {
  const t = useMessages(messages);
  const lang = useLang();
  const id = useId();
  const picker = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [failed, setFailed] = useState(false);

  const change = (text: string) => {
    setFailed(false);
    onChange(text);
  };
  const open = (opened: File | undefined) => {
    if (opened) readText(opened, lang, { keepLineEnds }).then(change, () => setFailed(true));
  };
  // Only when the file is given: a new language must not bring it back over what was typed since.
  const openGiven = useEffectEvent(open);
  useEffect(() => {
    if (file) openGiven(file);
  }, [file]);

  return (
    <section
      className={over ? 'text-pane text-pane-over' : 'text-pane'}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(event) => {
        setOver(false);
        if (event.dataTransfer.files.length === 0) return;
        event.preventDefault();
        open(event.dataTransfer.files[0]);
      }}
    >
      <header>
        <label htmlFor={id}>{label}</label>
        {value !== '' && <button type="button" className="btn btn-quiet" onClick={() => change('')}>{t.clear}</button>}
        <button type="button" className="btn btn-quiet" onClick={() => picker.current?.click()}>{t.openFile}</button>
        <input
          ref={picker} type="file" hidden
          onChange={(event) => {
            open(event.target.files?.[0]);
            event.target.value = '';
          }}
        />
      </header>
      <textarea
        ref={inputRef} id={id} value={value} placeholder={placeholder}
        spellCheck={false} autoCapitalize="off" autoCorrect="off" wrap="off"
        onChange={(event) => change(event.target.value)}
      />
      {failed && <p className="error" role="alert">{t.notText}</p>}
      {children}
    </section>
  );
}
