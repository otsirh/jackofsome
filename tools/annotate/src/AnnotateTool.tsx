import { aboutDrawing, IMAGE_PICKER, imageFailure, imageMessages, isAnimated, isLossy, openImage, useLacking, type ImageFailure } from '@jackofsome/image';
import {
  bringIntoView, Dropzone, FileError, isMistake, kitMessages, MissingNotice, Notices, readBytes, Sentence, useLate, useMessages, usePageFiles,
  useSettled, type FileFailure, type ToolProps,
} from '@jackofsome/kit';
import { useEffect, useRef, useState } from 'react';
import css from './annotate.module.css';
import { Annotator } from './Annotator.tsx';
import { messages } from './messages.ts';

export { messages };

export interface OpenedImage {
  name: string;
  /** How many bytes there were in its file, and whether it has lost something to come to so few: null if the file did not tell. */
  size: number;
  lossy: boolean | null;
  /** The picture in the file moves. What is opened does not: it is the first frame. */
  animated: boolean;
  bitmap: ImageBitmap;
}

export default function AnnotateTool({ initialFile }: ToolProps) {
  const t = useMessages(messages);
  const { opening: openingText, late, notOpened, fileFailures } = useMessages(kitMessages);
  const ofImages = useMessages(imageMessages);
  const problems = { ...t, ...ofImages, notOpened, ...fileFailures };
  const lacking = useLacking();
  const [image, setImage] = useState<OpenedImage | null>(null);
  const [problem, setProblem] = useState<'openFailed' | 'notOpened' | 'nothingToPaste' | ImageFailure | FileFailure | null>(null);
  /** Set by the editor: whether replacing the image would lose work. */
  const dirty = useRef(false);
  /** Gives up the image that was given last. One after it may be open sooner, and is the one that is wanted then. */
  const last = useRef<AbortController>(null);
  /** The one that is being opened. */
  const [opening, setOpening] = useState<Blob | null>(null);
  // Most images are there in a moment, and what is shown only for that long flickers.
  const slow = useSettled(opening !== null, 400) && opening !== null;
  // Before there is an image, the box says so.
  const isLate = useLate(image && opening);

  const open = async (file: Blob, name: string) => {
    last.current?.abort();
    const { signal } = (last.current = new AbortController());
    setOpening(file);
    // It was about the image before, and this one may have to wait for a file of the site.
    setProblem(null);
    try {
      const { lossy, animated } = await lookInto(file);
      const bitmap = await openImage(file, signal);
      // Only now: an image that does not open takes the place of nothing, and there may be more to lose by the time it does.
      if (signal.aborted || (dirty.current && !window.confirm(t.unsaved))) return bitmap.close();
      dirty.current = false;
      setImage({ name, size: file.size, lossy, animated: animated || Boolean(aboutDrawing(bitmap)?.moves), bitmap });
    } catch (error) {
      if (signal.aborted) return;
      console.error(error);
      setProblem(imageFailure(error) ?? (error instanceof FileError ? error.reason : isMistake(error) ? 'notOpened' : 'openFailed'));
    } finally {
      if (!signal.aborted) setOpening(null);
    }
  };
  const { over } = usePageFiles(image && (([file]) => void open(file!, file!.name)), { atMost: 1 });
  useFreed(image?.bitmap ?? null);
  useEffect(() => {
    if (initialFile) void open(initialFile, initialFile.name);
    return () => {
      // Whoever has left is not asked about an image that comes after that.
      last.current?.abort();
    };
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
        <Notices>
          {slow ? <p className={css.problem} role="status">{isLate ? late(1) : openingText}</p>
            : problem && <p className={`error ${css.problem}`} role="alert" ref={bringIntoView}>{problems[problem]}</p>}
          {image.animated && <p className={`notice ${css.problem}`} role="status">{ofImages.animated}</p>}
          {lacking(aboutDrawing(image.bitmap)?.lacks).map((notice) => <p key={notice} className={`notice ${css.problem}`} role="status"><Sentence>{notice}</Sentence></p>)}
        </Notices>
        <Annotator
          // A new image starts with a clean editor.
          key={`${image.name}:${bitmapId(image.bitmap)}`}
          image={image}
          over={over}
          onDirty={(value) => {
            dirty.current = value;
          }}
          onClose={() => {
            dirty.current = false;
            setImage(null);
          }}
        />
        <MissingNotice />
      </>
    );
  }
  return (
    <main className={css.start}>
      <Dropzone
        accept={IMAGE_PICKER} title={slow ? openingText : t.dropTitle} action={t.choose} opening={opening}
        onFile={(file) => void open(file, file.name)}
      >
        <button type="button" className="btn" onClick={() => void pasteFromClipboard()}>{t.paste}</button>
        <p className={css.muted}>{t.local}</p>
        {problem && <p className="error" role="alert">{problems[problem]}</p>}
      </Dropzone>
      <MissingNotice />
    </main>
  );
}

/**
 * What only the bytes of a file tell about its picture. Nothing holds on to them after that: once the picture is open, all of its
 * pixels are in memory, and there may be no room for the file as well.
 */
async function lookInto(file: Blob): Promise<Pick<OpenedImage, 'lossy' | 'animated'>> {
  const bytes = await readBytes(file);
  return { lossy: isLossy(bytes), animated: isAnimated(bytes) };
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
