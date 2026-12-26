import {
  canEncode, CutOffError, IMAGE_PICKER, IMAGE_TYPES, imageMessages, loadDecoder, ReadBackError, ReadBackNotice, type OutputType, type Size,
} from '@jackofsome/image';
import {
  Button, downloadBlob, Dropzone, FileError, fileType, formatBytes, formatChange, inItsPlace, isFolder, isMistake, kitMessages, LeftOutContext,
  LoadError, MissingNotice, openFolder, parseLimit, splitUnit, toolStorage, unitName, UNITS, untilHere, useKeyboard, useLang, useMessages,
  usePageFiles, useSettled,
  type FileFailure, type ToolProps, type Unit,
} from '@jackofsome/kit';
import { useContext, useEffect, useId, useRef, useState } from 'react';
import { convert, type Settings } from './convert.ts';
import { Icon } from './Icon.tsx';
import { messages } from './messages.ts';
import { outputName, uniqueNames } from './names.ts';
import css from './resize.module.css';
import { zip } from './zip.ts';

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
  let saved: Partial<Form> = {};
  try {
    saved = JSON.parse(storage.get('form') ?? '{}') as Partial<Form>;
  } catch {
    // Not ours, or damaged: start afresh.
  }
  return {
    type: TYPES.includes(saved.type!) ? saved.type! : 'image/jpeg',
    bytes: typeof saved.bytes === 'string' ? saved.bytes : '',
    unit: saved.unit === 'kb' ? 'kb' : 'mb',
    side: typeof saved.side === 'string' ? saved.side : '',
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
  /** The settings that it was worked on with last. */
  doneFor: string | null;
  /** Why nothing came of that. */
  failure: 'open' | 'cutOff' | 'browser' | 'tooLarge' | FileFailure | null;
  /** The decoder of HEIC photos did not arrive, and without it this one cannot be opened. */
  lacksDecoder: boolean;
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
  const { notOpened, fileFailures } = useMessages(kitMessages);
  const failures = { ...t.failures, cutOff: useMessages(imageMessages).cutOff, browser: notOpened, ...fileFailures };
  const lang = useLang();
  const [form, setForm] = useState(savedForm);
  const [items, setItems] = useState<Item[]>(() => initialFiles.map(newItem));
  const [packing, setPacking] = useState(false);
  const [packingFailed, setPackingFailed] = useState(false);
  /** The browser does not let the page read what it draws. Nothing is worked on until the person has it try again. */
  const [refused, setRefused] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();

  const change = (part: Partial<Form>) => {
    const next = { ...form, ...part };
    setForm(next);
    storage.set('form', JSON.stringify(next));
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

  const remove = (item: Item) => {
    forget(item.preview);
    setItems((list) => list.filter((other) => other.id !== item.id));
  };
  useKeyboard(inItsPlace);

  // One image at a time, in order: each takes memory for all of its pixels while it is worked on.
  // That includes one given up halfway, which is why the next waits for it to let go.
  const queue = useRef(Promise.resolve());
  const unfinished = items.filter(({ doneFor, result }) => doneFor !== key && result?.madeFor !== key);
  // One that has to wait for the decoder lets the others go first.
  const pending = refused || !settings ? null : unfinished.find((item) => !item.lacksDecoder) ?? null;
  useEffect(() => {
    if (!pending || !settings) return;
    // Given up when the settings change or the image is removed before it is ready.
    const stop = new AbortController();
    const { id, file } = pending;
    const finish = (outcome: Partial<Item>) =>
      setItems((list) => list.map((item) => (item.id === id ? { ...item, failure: null, ...outcome, doneFor: key } : item)));
    const fail = (error: unknown) => {
      if (stop.signal.aborted) return;
      if (error instanceof ReadBackError) return setRefused(true);
      if (error instanceof LoadError) return setItems((list) => list.map((item) => (item.id === id ? { ...item, lacksDecoder: true } : item)));
      console.error(error);
      finish({ failure: error instanceof CutOffError ? 'cutOff' : error instanceof FileError ? error.reason : isMistake(error) ? 'browser' : 'open' });
    };
    if (isFolder(file)) {
      openFolder(file, IMAGE_TYPES).then(({ files, leftOut }) => {
        if (stop.signal.aborted) return;
        tellLeftOut(leftOut);
        setItems((list) => list.flatMap((item) => (item.id === id ? files.map(newItem) : item)));
      }, fail);
      return () => stop.abort();
    }
    const work = queue.current.then(() => convert(file, settings, !pending.preview, stop.signal));
    queue.current = work.then(() => {}, () => {});
    work.then(
      ({ from, original, animated, preview, result, capped }) => {
        if (stop.signal.aborted) return;
        const address = preview && URL.createObjectURL(preview);
        if (address) previews.current.add(address);
        const outcome = result ? { result: { ...result, capped, madeFor: key } } : { failure: 'tooLarge' as const };
        finish({ from, original, animated, ...outcome, ...(address && { preview: address }) });
      },
      fail,
    );
    return () => stop.abort();
    // The image itself and the settings do not change without one of these two changing.
  }, [pending?.id, key]);

  const lacksDecoder = unfinished.some((item) => item.lacksDecoder);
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
  const downloadAll = async () => {
    setPackingFailed(false);
    if (done.length === 1) return downloadBlob(done[0]!.result!.blob, nameOf(done[0]!));
    setPacking(true);
    try {
      const names = uniqueNames(done.map(nameOf));
      downloadBlob(await zip(done.map((item, index) => ({ name: names[index]!, blob: item.result!.blob }))), 'images.zip', items);
    } catch (error) {
      console.error(error);
      setPackingFailed(true);
    } finally {
      setPacking(false);
    }
  };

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
  const before = done.reduce((sum, item) => sum + item.file.size, 0);
  const after = done.reduce((sum, item) => sum + item.result!.blob.size, 0);
  return (
    <main className={css.tool} data-over={over || undefined}>
      <div className={css.toolbar}>
        <div className={css.options}>
          <div className={css.group} role="group" aria-label={t.format}>
            {TYPES.filter((option) => option !== 'image/webp' || writesWebp).map((option) => (
              <button key={option} type="button" className="btn" aria-pressed={type === option} onClick={() => change({ type: option })}>{FORMATS[option]}</button>
            ))}
          </div>
          <div className={css.field}>
            <label id={`${id}-bytes-label`} htmlFor={`${id}-bytes`}>{t.maxBytes}</label>
            <input
              id={`${id}-bytes`} type="text" inputMode="decimal" autoComplete="off" size={6} placeholder={NO_LIMIT}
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
              id={`${id}-side`} type="text" inputMode="numeric" autoComplete="off" size={6} placeholder={NO_LIMIT}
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
          {done.length > 0 && (
            <p className={css.total} role="status">
              <span>{formatBytes(before, lang)}</span><Icon name="becomes" /><strong>{formatBytes(after, lang)}</strong>
            </p>
          )}
          <button type="button" className={`btn ${css.add}`} title={t.add} aria-label={t.add} onClick={() => input.current!.click()}>
            <Icon name="add" /><span>{t.add}</span>
          </button>
          <Button
            className="btn btn-primary" off={packing || typing || pending !== null || done.length === 0}
            onClick={() => void downloadAll()}
          >
            {packing ? t.packing : items.length === 1 ? t.download : t.downloadAll}
          </Button>
        </div>
      </div>

      {packingFailed && <p className={`error ${css.problem}`} role="alert">{t.failures.packing}</p>}
      {refused && <div className={css.refused}><ReadBackNotice onRetry={() => setRefused(false)} /></div>}

      <ul className={css.list}>
        {items.map((item, index) => {
          const { name } = item.file;
          const kind = FORMAT_NAMES[item.from];
          const made = item.result?.madeFor === key;
          const failure = !made && item.doneFor === key ? item.failure : null;
          // Where nothing came of these settings, what was made with the ones before can still be had.
          const result = made || failure ? item.result : null;
          const growth = result ? result.blob.size / item.file.size - 1 : 0;
          const resized = result && (result.size.width !== item.original?.width || result.size.height !== item.original.height);
          return (
            <li key={item.id} className={css.row} data-number={index + 1}>
              <span className={css.preview}>{item.preview && <img src={item.preview} alt="" />}</span>
              <div className={css.about}>
                <p className={css.name} title={name}><bdi>{name}</bdi></p>
                <p className={css.facts}>
                  {!isFolder(item.file) && <span>{formatBytes(item.file.size, lang)}</span>}
                  {item.original && <span dir="ltr">{item.original.width} × {item.original.height}</span>}
                  {kind && <span>{kind}</span>}
                </p>
                {failure && <p className="error" role="alert">{failures[failure]}</p>}
                {result && (
                  <p className={`${css.facts} ${css.result}`}>
                    <Icon name="becomes" />
                    <strong>{formatBytes(result.blob.size, lang)}</strong>
                    {resized && <span dir="ltr">{result.size.width} × {result.size.height}</span>}
                    <span>{FORMAT_NAMES[result.blob.type]}</span>
                    <span dir="ltr" className={growth > 0 ? css.grew : css.shrank}>{formatChange(growth, lang)}</span>
                  </p>
                )}
                {failure && result && <p className={css.muted}>{t.before}</p>}
                {!failure && !result && <p className={css.muted} role="status">{item === pending ? t.working : t.waiting}</p>}
                {result?.capped && <p className={css.muted}>{t.capped}</p>}
                {item.animated && <p className={css.muted}>{t.still}</p>}
              </div>
              <div className={css.actions}>
                {(items.length > 1 || (failure && result)) && (
                  <Button
                    className="btn" title={t.download} aria-label={`${t.download}: ${name}`} off={typing || !result}
                    onClick={() => downloadBlob(result!.blob, nameOf(item))}
                  >
                    <Icon name="download" /><span>{t.download}</span>
                  </Button>
                )}
                <button type="button" className={css.remove} title={t.remove} aria-label={`${t.remove}: ${name}`} onClick={() => remove(item)}><Icon name="remove" /></button>
              </div>
            </li>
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
    doneFor: null, failure: null, lacksDecoder: false, result: null,
  };
}

/** What people call the formats, rather than what the files are registered as. */
const FORMAT_NAMES: Record<string, string> = {
  ...FORMATS, 'image/gif': 'GIF', 'image/avif': 'AVIF', 'image/bmp': 'BMP', 'image/heic': 'HEIC', 'image/heif': 'HEIF',
};
