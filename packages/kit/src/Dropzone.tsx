import { useRef, useState, type ReactNode } from 'react';

interface Props {
  /** MIME types for the file picker. Dropped files are passed on unchecked. */
  accept: string[];
  onFile: (file: File) => void;
  title: string;
  action: string;
  children?: ReactNode;
}

export function Dropzone({ accept, onFile, title, action, children }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  return (
    <div
      className={over ? 'dropzone dropzone-over' : 'dropzone'}
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        const file = event.dataTransfer.files[0];
        if (file) onFile(file);
      }}
    >
      <p className="dropzone-title">{title}</p>
      <button type="button" className="btn btn-primary btn-large" onClick={() => input.current?.click()}>
        {action}
      </button>
      {children}
      <input
        ref={input}
        type="file"
        hidden
        accept={accept.join(',')}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) onFile(file);
        }}
      />
    </div>
  );
}
