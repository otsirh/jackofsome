import { useRef, useState, type ReactNode } from 'react';

interface Props {
  /** What the file picker offers: MIME types and extensions. Without it, any file. Dropped files are passed on unchecked. */
  accept?: string[];
  onFile?: (file: File) => void;
  /** Instead of `onFile`, where several files at once make sense. */
  onFiles?: (files: File[]) => void;
  title: string;
  action: string;
  children?: ReactNode;
}

export function Dropzone({ accept, onFile, onFiles, title, action, children }: Props) {
  const receive = (files: File[]) => {
    if (files.length === 0) return;
    if (onFiles) onFiles(files);
    else onFile?.(files[0]!);
  };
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
        receive([...event.dataTransfer.files]);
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
        multiple={Boolean(onFiles)}
        accept={accept?.join(',')}
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = '';
          receive(files);
        }}
      />
    </div>
  );
}
