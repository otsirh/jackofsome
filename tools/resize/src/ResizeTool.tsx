import {
  canEncode, IMAGE_PICKER, IMAGE_TYPES, imageFailure, imageMessages, loadDecoder, ReadBackError, ReadBackNotice, useLacking,
  type ImageFailure, type Lacks, type OutputType, type Size,
} from '@jackofsome/image';
import {
  arrivalOf, bringIntoView, downloadBlob, DownloadButton, Dropzone, FileError, FileIcon, FileRow, FilesTotal, fileType, formatBytes, formatChange,
  inItsPlace, isFolder, isMistake, kitMessages, LateError, LeftOutContext, LoadError, MissingNotice, Notices, openFolder, Outdated, parseLimit,
  Sentence, splitUnit, STAYS_HERE, toolStorage, unitName, UNITS, untilHere, useDownloadAll, useKeyboard, useLang, useMessages, useMissing,
  usePageFiles, useProgress, useSettled, type FileFailure, type ToolProps, type Unit,
} from '@jackofsome/kit';
import { useContext, useEffect, useId, useRef, useState } from 'react';
import { convert, type Settings } from './convert.ts';
import { messages } from './messages.ts';
import { outputName } from './names.ts';
import css from './resize.module.css';

export { messages };

const FORMATS = { 'image/jpeg': 'JPG', 'image/png': 'PNG', 'image/webp': 'WebP' } as const satisfies Record<OutputType, string>;
const TYPES = Object.keys(FORMATS) as OutputType[];

/** The limits as typed. Kept as text, so that a half-typed number is not corrected under the fingers. */
interface Form {
  type: OutputType;
  bytes: string;
  unit: Unit;
  side: string;
}

const storage = toolStorage('resize');

/** What was asked for last time is most likely wanted again. */
function savedForm(): Form {
  const { type, bytes, unit, side } = storage.getFields<Form>('form');
  return {
    type: TYPES.find((one) => one === type) ?? 'image/jpeg',
    bytes: typeof bytes === 'string' ? bytes : '',
    unit: unit === 'kb' ? 'kb' : 'mb',
    side: typeof side === 'string' ? side : '',
  };
}

/** Shown in a limit left empty. Understood in every language, and as short as a number. */
const NO_LIMIT = '∞';
/** No file is asked to be smaller than this: a picture of a single dot takes about as much. */
const LEAST_BYTES = 1000;

interface Item {
  id: string;
  /** A folder is here too, until it is opened. Then the images in it take its place. */
  file: File;
  /** What the file is. Until it has been opened, there is only its name to go by. */
  from: string;
  /** Address of the small picture, once the image has been opened. */
  preview: string | null;
  original: Size | null;
  /** The picture in the file moves, and only a still one comes out. */
  animated: boolean;
  lacks?: Lacks;
  /** The settings that it was worked on with last. */
  doneFor: string | null;
  /** Why nothing came of that. */
  failure: 'open' | 'browser' | 'tooLarge' | ImageFailure | FileFailure | null;
  /** The decoder of HEIC photos did not arrive, or is long in coming, and without it this one cannot be opened. */
  lacksDecoder: boolean;
  /** It has not arrived yet, from iCloud or a network drive for example. */
  isLate: boolean;
  /** The last one, whatever has failed since: if the file is gone by now, nobody can make it again. */
  result: {
    blob: Blob;
    size: Size;
    /** The browser had no room for the size asked for, and this one is smaller. */
    capped: boolean;
    /** The settings that it was made with. */
    madeFor: string;
  } | null;
}

export default function ResizeTool({ initialFiles }: ToolProps) {
  const t = useMessages(messages);
  const { notOpened, fileFailures, fileList, late } = useMessages(kitMessages);
  const ofImages = useMessages(imageMessages);
  const failures = { ...t.failures, ...ofImages, browser: notOpened, ...fileFailures };
  const lacking = useLacking();
  const lang = useLang();
  const [form, setForm] = useState(savedForm);
  const [items, setItems] = useState<Item[]>(() => initialFiles.map(newItem));
  /** The browser does not let the page read what it draws. Nothing is worked on until the person has it try again. */
  const [refused, setRefused] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();

  /** The form as it is by now. Undo can change both limits before the page is drawn anew, see `hearOfAll()`. */
  const latest = useRef(form);
  const change = (part: Partial<Form>) => {
    latest.current = { ...latest.current, ...part };
    setForm(latest.current);
    storage.set('form', JSON.stringify(latest.current));
  };
  const [writesWebp, setWritesWebp] = useState(true);
  useEffect(() => {
    void canEncode('image/webp').then(setWritesWebp);
  }, []);
  const type = form.type === 'image/webp' && !writesWebp ? 'image/jpeg' : form.type;

  // A unit typed with the number is the one that counts, and the list shows it.
  const { number, unit = form.unit } = splitUnit(form.bytes, 'kb', 'mb');
  const bytes = parseLimit(number, lang);
  const side = parseLimit(splitUnit(form.side, 'px').number, lang, true);
  const typedBytes = typeof bytes === 'number' ? Math.max(LEAST_BYTES, Math.round(bytes * UNITS[unit])) : bytes;
  const typedSide = typeof side === 'number' ? Math.max(1, Math.round(side)) : side;
  // Typing 1500 passes through 1, 15 and 150, and none of those should start any work.
  const maxBytes = useSettled(typedBytes, 500);
  const maxSide = useSettled(typedSide, 500);
  /** What is ready was made for other limits than those in the fields now, so it is not handed over. */
  const typing = maxBytes !== typedBytes || maxSide !== typedSide;
  /** Null while a limit cannot be read. Nothing is made then, because a file made without the limit would pass for one that keeps it. */
  const settings: Settings | null = maxBytes === 'unreadable' || maxSide === 'unreadable' ? null : { type, maxBytes, maxSide };
  const key = JSON.stringify(settings);

  // ------------------------------------------------------------------ files

  const addFiles = (files: File[]) => setItems((list) => [...list, ...files.map(newItem)]);
  const { over, take } = usePageFiles(items.length === 0 ? null : addFiles);
  const tellLeftOut = useContext(LeftOutContext);

  const previews = useRef(new Set<string>());
  const forget = (address: string | null) => {
    if (!address) return;
    URL.revokeObjectURL(address);
    previews.current.delete(address);
  };
  useEffect(() => {
    const addresses = previews.current;
    return () => addresses.forEach((address) => URL.revokeObjectURL(address));
  }, []);

  const update = (id: string, part: Partial<Item>) => setItems((list) => list.map((item) => (item.id === id ? { ...item, ...part } : item)));
  const remove = (item: Item) => {
    forget(item.preview);
    setItems((list) => list.filter((other) => other.id !== item.id));
  };
  useKeyboard(inItsPlace);

  // One image at a time, in order: each takes memory for all of its pixels while it is worked on.
  // That includes one given up halfway, which is why the next waits for it to let go.
  const queue = useRef(Promise.resolve());
  /** The one that was begun last, and the settings that it was begun with. */
  const [begun, setBegun] = useState<{ id: string; key: string } | null>(null);
  const unfinished = items.filter(({ doneFor, result }) => doneFor !== key && result?.madeFor !== key);
  // One that has to wait for the decoder, or has not arrived itself, lets the others go first. By the time it can have its
  // turn, one of those may be half done, and that is finished before.
  const ready = refused || !settings ? [] : unfinished.filter((item) => !item.lacksDecoder && !item.isLate);
  const pending = ready.find(({ id }) => id === begun?.id && key === begun.key) ?? ready[0] ?? null;
  useEffect(() => {
    if (!pending || !settings) return;
    // Given up when the settings change or the image is removed before it is ready.
    const stop = new AbortController();
    const { id, file } = pending;
    setBegun({ id, key });
    const finish = (outcome: Partial<Item>) => update(id, { failure: null, ...outcome, doneFor: key });
    const fail = (error: unknown) => {
      if (stop.signal.aborted) return;
      if (error instanceof ReadBackError) return setRefused(true);
      if (error instanceof LoadError) return update(id, { lacksDecoder: true });
      if (error instanceof LateError) return error.tell((isLate) => update(id, { isLate }));
      console.error(error);
      finish({ failure: imageFailure(error) ?? (error instanceof FileError ? error.reason : isMistake(error) ? 'browser' : 'open') });
    };
    if (isFolder(file)) {
      openFolder(file, IMAGE_TYPES).then(({ files, leftOut }) => {
        if (stop.signal.aborted) return;
        tellLeftOut(leftOut);
        setItems((list) => list.flatMap((item) => (item.id === id ? files.map(newItem) : item)));
      }, fail);
      return () => stop.abort();
    }
    const work = queue.current.then(() => arrivalOf(file, stop.signal)).then(() => convert(file, settings, !pending.preview, stop.signal));
    queue.current = work.then(() => {}, () => {});
    work.then(
      ({ preview, result, capped, ...about }) => {
        if (stop.signal.aborted) return;
        const address = preview && URL.createObjectURL(preview);
        if (address) previews.current.add(address);
        const outcome = result ? { result: { ...result, capped, madeFor: key } } : { failure: 'tooLarge' as const };
        finish({ ...about, ...outcome, ...(address && { preview: address }) });
      },
      fail,
    );
    return () => stop.abort();
    // The image itself and the settings do not change without one of these two changing.
  }, [pending?.id, key]);

  const lacksDecoder = unfinished.some((item) => item.lacksDecoder);
  /** Mostly the decoder is here in a moment. Until the page says that it is not, nobody gets the images without those that need it. */
  const isAwaited = useMissing() === null && lacksDecoder;
  useEffect(() => {
    if (!lacksDecoder) return;
    // Given up when no photo needs it any more.
    const stop = new AbortController();
    const goOn = () => stop.signal.aborted || setItems((list) => list.map((item) => ({ ...item, lacksDecoder: false })));
    // If it is here and does not work, opening the photos once more says so.
    untilHere(loadDecoder, stop.signal).then(goOn, goOn);
    return () => stop.abort();
  }, [lacksDecoder]);

  // -------------------------------------------------------------- download

  const done = items.filter((item) => item.result?.madeFor === key);
  const nameOf = ({ file, result }: Item) => outputName(file.name, result!.blob.type as OutputType);
  // The settings in the fields may not have reached the images yet.
  const contents = JSON.stringify([type, typedBytes, typedSide, items.map(({ id, result }) => [id, result?.madeFor])]);
  const { packing, failed: packingFailed, made, downloadAll } = useDownloadAll('images.zip', contents);
  useProgress(pending && !isAwaited ? t.working : null);

  // ---------------------------------------------------------------- render

  if (items.length === 0) {
    return (
      <main className={css.start}>
        <Dropzone accept={IMAGE_PICKER} title={t.dropTitle} action={t.choose} onFiles={addFiles}>
          <p className={css.muted}>{t.local}</p>
        </Dropzone>
      </main>
    );
  }

  // Somebody who has typed "1 5" may be on the way to 1 500. So this is said once the typing stops, and taken back at once.
  const unreadable = {
    bytes: maxBytes === 'unreadable' && typedBytes === 'unreadable',
    side: maxSide === 'unreadable' && typedSide === 'unreadable',
  };
  return (
    <main className={css.tool} data-over={over || undefined}>
      <div className={`toolbar ${css.toolbar}`}>
        <div className={css.options}>
          <div className={css.group} role="group" aria-label={t.format}>
            {TYPES.filter((option) => option !== 'image/webp' || writesWebp).map((option) => (
              <button key={option} type="button" className="btn" aria-pressed={type === option} onClick={() => change({ type: option })}>{FORMATS[option]}</button>
            ))}
          </div>
          <div className={css.field}>
            <label id={`${id}-bytes-label`} htmlFor={`${id}-bytes`}>{t.maxBytes}</label>
            <input
              id={`${id}-bytes`} type="text" inputMode="decimal" {...STAYS_HERE} size={6} placeholder={NO_LIMIT}
              value={form.bytes} aria-invalid={unreadable.bytes || undefined} aria-describedby={unreadable.bytes ? `${id}-bytes-problem` : undefined}
              onChange={(event) => change({ bytes: event.target.value, unit })}
            />
            <select aria-labelledby={`${id}-bytes-label`} value={unit} onChange={(event) => change({ bytes: number, unit: event.target.value as Unit })}>
              {(Object.keys(UNITS) as Unit[]).map((option) => <option key={option} value={option}>{unitName(option, lang)}</option>)}
            </select>
            {unreadable.bytes && (
              <p id={`${id}-bytes-problem`} className={`error ${css.unreadable}`} role="alert">
                {t.unreadable(formatBytes(1_500_000, lang).replace(' ', '\u00a0'))}
              </p>
            )}
          </div>
          <div className={css.field}>
            <label htmlFor={`${id}-side`}>{t.maxSide}</label>
            <input
              id={`${id}-side`} type="text" inputMode="numeric" {...STAYS_HERE} size={6} placeholder={NO_LIMIT}
              value={form.side} aria-invalid={unreadable.side || undefined}
              aria-describedby={unreadable.side ? `${id}-pixels ${id}-side-problem` : `${id}-pixels`}
              onChange={(event) => change({ side: event.target.value })}
            />
            <span id={`${id}-pixels`}>{t.pixels}</span>
            {unreadable.side && (
              <p id={`${id}-side-problem`} className={`error ${css.unreadable}`} role="alert">{t.unreadable(`1600\u00a0${t.pixels}`)}</p>
            )}
          </div>
        </div>
        <div className={css.finish}>
          <FilesTotal finished={done.map(({ file, result }) => ({ before: file.size, after: result!.blob.size }))} isPending={typing || pending !== null || isAwaited} />
          <button type="button" className="btn files-add" title={t.add} aria-label={t.add} onClick={() => input.current!.click()}>
            <FileIcon name="add" /><span>{t.add}</span>
          </button>
          <DownloadButton
            fileType={type} className="btn btn-primary" busy={packing ? fileList.packing : null}
            off={packing || typing || pending !== null || isAwaited || done.length === 0}
            onClick={(way) => void downloadAll(done.map((item) => ({ name: nameOf(item), blob: item.result!.blob })), way)}
          >
            <span>{items.length === 1 ? fileList.download : fileList.downloadAll}</span>
          </DownloadButton>
        </div>
      </div>

      <Notices>
        {packingFailed && <p className={`error ${css.problem}`} role="alert" ref={bringIntoView}>{fileList.packingFailed}</p>}
        {made && <Outdated key={made.key} className={css.refused} isUpToDate={made.isUpToDate} />}
        {refused && <div className={css.refused}><ReadBackNotice onRetry={() => setRefused(false)} /></div>}
      </Notices>

      <ul className="file-list">
        {items.map((item, index) => {
          const kind = FORMAT_NAMES[item.from];
          const isInWork = item === pending || (isAwaited && item.lacksDecoder);
          const made = item.result?.madeFor === key;
          const failure = !made && item.doneFor === key ? item.failure : null;
          // Where nothing came of these settings, what was made with the ones before can still be had.
          const result = made || failure ? item.result : null;
          const growth = result ? result.blob.size / item.file.size - 1 : 0;
          const resized = result && (result.size.width !== item.original?.width || result.size.height !== item.original.height);
          return (
            <FileRow
              key={item.id} number={index + 1} name={item.file.name} size={isFolder(item.file) ? null : item.file.size}
              preview={<span className={css.preview}>{item.preview && <img src={item.preview} alt="" draggable={false} />}</span>}
              facts={
                <>
                  {item.original && <span dir="ltr">{`${item.original.width} × ${item.original.height}`}</span>}
                  {kind && <span>{kind}</span>}
                </>
              }
              download={items.length > 1 || (failure && result) ? {
                fileType: type, off: typing || !result, onClick: (way) => void downloadBlob(result!.blob, nameOf(item), undefined, undefined, way),
              } : null}
              onRemove={() => remove(item)}
            >
              {failure && <p className="error" role="alert">{failures[failure]}</p>}
              {result && (
                <p className={`file-facts ${css.result}`}>
                  <FileIcon name="becomes" />
                  <span className="said">{fileList.now}</span>
                  <strong>{formatBytes(result.blob.size, lang)}</strong>
                  {resized && <span dir="ltr">{`${result.size.width} × ${result.size.height}`}</span>}
                  <span>{FORMAT_NAMES[result.blob.type]}</span>
                  {/* A drawing is not made of pixels, and next to those it hardly weighs anything. */}
                  {item.original && <span dir="ltr" className={growth > 0 ? css.grew : css.shrank}>{formatChange(growth, lang)}</span>}
                </p>
              )}
              {failure && result && <p className={css.muted}>{fileList.before}</p>}
              {!failure && !result && <p className={css.muted}>{item.isLate ? late(1) : isInWork ? t.working : fileList.waiting}</p>}
              {result?.capped && <p className={css.muted}>{t.capped}</p>}
              {item.animated && <p className={css.muted}>{ofImages.animated}</p>}
              {lacking(item.lacks).map((notice) => <p key={notice} className={css.muted}><Sentence>{notice}</Sentence></p>)}
            </FileRow>
          );
        })}
      </ul>
      <p className={css.note}>{t.clean}</p>

      <input
        ref={input} type="file" hidden multiple accept={IMAGE_PICKER.join(',')}
        onChange={(event) => {
          take([...(event.target.files ?? [])]);
          event.target.value = '';
        }}
      />
      <MissingNotice />
    </main>
  );
}

function newItem(file: File): Item {
  return {
    id: crypto.randomUUID(), file, from: fileType(file), preview: null, original: null, animated: false,
    doneFor: null, failure: null, lacksDecoder: false, isLate: false, result: null,
  };
}

/** What people call the formats, rather than what the files are registered as. */
const FORMAT_NAMES: Record<string, string> = {
  ...FORMATS, 'image/gif': 'GIF', 'image/avif': 'AVIF', 'image/bmp': 'BMP', 'image/heic': 'HEIC', 'image/heif': 'HEIF',
  'image/svg+xml': 'SVG',
};
