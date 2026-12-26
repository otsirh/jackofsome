import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { usePageFiles } from './usePageFiles.ts';

interface Props {
  /** What the file picker offers: MIME types and extensions. Without it, any file. Dropped and pasted files are passed on unchecked. */
  accept?: string[];
  onFile?: (file: File) => void;
  /** Instead of `onFile`, where several files at once make sense. */
  onFiles?: (files: File[]) => void;
  title: string;
  action: string;
  children?: ReactNode;
}

/** The field whose picker was opened last. Once it has left the page, a browser may throw it away unless somebody holds on to it. */
let asked: HTMLInputElement;

/** The box that a tool starts with. A file may be dropped or pasted anywhere on the page. */
export function Dropzone({ accept, onFile, onFiles, title, action, children }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const { over, take } = usePageFiles(onFiles ?? (([file]) => onFile?.(file!)), { box, atMost: onFiles ? undefined : 1 });
  // Not `onChange`, because React hears only of what is on the page. A file that was given before may open while the picker
  // is there, and take this box away. What is chosen then is for the tool all the same.
  useLayoutEffect(() => {
    const field = input.current!;
    field.onchange = () => {
      const files = [...field.files!];
      field.value = '';
      take(files);
    };
  });

  return (
    <div ref={box} data-files-from="page" className={over ? 'dropzone dropzone-over' : 'dropzone'}>
      <p className="dropzone-title">{title}</p>
      <button
        type="button" className="btn btn-primary btn-large"
        onClick={() => {
          asked = input.current!;
          asked.click();
        }}
      >
        {action}
      </button>
      {children}
      <input ref={input} type="file" hidden multiple={Boolean(onFiles)} accept={accept?.join(',')} />
    </div>
  );
}
