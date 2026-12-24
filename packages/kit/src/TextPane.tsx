import { useId, useRef, useState, type ReactNode, type Ref } from 'react';
import { readText } from './files.ts';
import { defineMessages, useMessages } from './i18n.ts';

const messages = defineMessages({
  bg: { open: 'Отвори файл', clear: 'Изчисти', notText: 'Този файл не е текстов.' },
  en: { open: 'Open file', clear: 'Clear', notText: 'This is not a text file.' },
});

interface Props {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  inputRef?: Ref<HTMLTextAreaElement>;
  children?: ReactNode;
}

/** A text box that text can be typed or pasted into, or a file dropped on. */
export function TextPane({ label, placeholder, value, onChange, inputRef, children }: Props) {
  const t = useMessages(messages);
  const id = useId();
  const picker = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [failed, setFailed] = useState(false);

  const change = (text: string) => {
    setFailed(false);
    onChange(text);
  };
  const open = (file: File | undefined) => {
    if (file) readText(file).then(change, () => setFailed(true));
  };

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
        <button type="button" className="btn btn-quiet" onClick={() => picker.current?.click()}>{t.open}</button>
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
