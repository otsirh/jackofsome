import { CutOffError, IMAGE_PICKER, imageMessages, openImage } from '@jackofsome/image';
import { Dropzone, fileType, useMessages, usePastedFile, type ToolProps } from '@jackofsome/kit';
import { useEffect, useRef, useState } from 'react';
import css from './annotate.module.css';
import { Annotator } from './Annotator.tsx';
import { messages } from './messages.ts';

export interface OpenedImage {
  name: string;
  type: string;
  bitmap: ImageBitmap;
}

export default function AnnotateTool({ initialFile }: ToolProps) {
  const t = useMessages(messages);
  const { cutOff } = useMessages(imageMessages);
  const [image, setImage] = useState<OpenedImage | null>(null);
  const [problem, setProblem] = useState<'openFailed' | 'cutOff' | 'nothingToPaste' | null>(null);
  /** Set by the editor: whether replacing the image would lose work. */
  const dirty = useRef(false);

  const open = async (file: Blob, name: string) => {
    if (dirty.current && !window.confirm(t.unsaved)) return;
    try {
      const bitmap = await openImage(file);
      dirty.current = false;
      setProblem(null);
      setImage({ name, type: fileType({ name, type: file.type }), bitmap });
    } catch (error) {
      console.error(error);
      setProblem(error instanceof CutOffError ? 'cutOff' : 'openFailed');
    }
  };
  usePastedFile((file) => void open(file, file.name));
  useFreed(image?.bitmap ?? null);
  useEffect(() => {
    if (initialFile) void open(initialFile, initialFile.name);
    // Only the file the tool was opened with; later ones arrive by other ways.
  }, [initialFile]);

  const pasteFromClipboard = async () => {
    try {
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((candidate) => candidate.startsWith('image/'));
        if (type) return await open(await item.getType(type), 'image.png');
      }
      setProblem('nothingToPaste');
    } catch {
      setProblem('nothingToPaste');
    }
  };

  if (image) {
    return (
      <>
        {problem && <p className={`error ${css.problem}`} role="alert">{problem === 'cutOff' ? cutOff : t[problem]}</p>}
        <Annotator
          // A new image starts with a clean editor.
          key={`${image.name}:${bitmapId(image.bitmap)}`}
          image={image}
          onDirty={(value) => {
            dirty.current = value;
          }}
          onClose={() => {
            dirty.current = false;
            setImage(null);
          }}
        />
      </>
    );
  }
  return (
    <main className={css.start}>
      <Dropzone accept={IMAGE_PICKER} title={t.dropTitle} action={t.choose} onFile={(file) => void open(file, file.name)}>
        <button type="button" className="btn" onClick={() => void pasteFromClipboard()}>{t.paste}</button>
        <p className={css.muted}>{t.local}</p>
        {problem && <p className="error" role="alert">{problem === 'cutOff' ? cutOff : t[problem]}</p>}
      </Dropzone>
    </main>
  );
}

/** Frees an image once it is off the screen. A photo takes tens of megabytes, and a phone has few to spare. */
function useFreed(bitmap: ImageBitmap | null): void {
  const shown = useRef<ImageBitmap | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    const previous = shown.current;
    shown.current = bitmap;
    if (previous !== bitmap) previous?.close();
  }, [bitmap]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      // Not at once: while developing, React takes a component down and puts it straight back.
      setTimeout(() => mounted.current || shown.current?.close());
    };
  }, []);
}

const ids = new WeakMap<ImageBitmap, number>();
let lastId = 0;
function bitmapId(bitmap: ImageBitmap): number {
  let id = ids.get(bitmap);
  if (id === undefined) ids.set(bitmap, (id = ++lastId));
  return id;
}
