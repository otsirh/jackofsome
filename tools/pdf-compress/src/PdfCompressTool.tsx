import { ReadBackNotice } from '@jackofsome/image';
import {
  bringIntoView, DownloadButton, Dropzone, FileIcon, FilesTotal, formatBytes, inItsPlace, keepAsking, kitMessages, MissingNotice, Notices, Outdated,
  parseLimit, splitUnit, Status, STAYS_HERE, toolStorage, unitName, UNITS, useDownloadAll, useKeyboard, useLang, useMessages, usePageFiles,
  useProgress, useSettled, type ToolProps, type Unit, type Way,
} from '@jackofsome/kit';
import { loadPdfjs, PasswordDialog, pdfMessages, useOtherReasons } from '@jackofsome/pdf';
import { useEffect, useId, useRef, useState } from 'react';
import { isLocked, readyFor } from './files.ts';
import { messages } from './messages.ts';
import css from './pdf-compress.module.css';
import { Row } from './Row.tsx';
import { Cautions, Standing } from './Standing.tsx';
import { ACCEPT, useFiles } from './useFiles.ts';

export { messages };

/** The limit as typed. Kept as text, so that a half-typed number is not corrected under the fingers. */
interface Form {
  bytes: string;
  unit: Unit;
}

const storage = toolStorage('pdf-compress');

/** A portal's limit is the same the next time its form is filled in. */
function savedForm(): Form {
  const { bytes, unit } = storage.getFields<Form>('form');
  return { bytes: typeof bytes === 'string' ? bytes : '', unit: unit === 'kb' ? 'kb' : 'mb' };
}

/** No file is asked to be smaller than this: an empty page takes about as much. */
const LEAST_BYTES = 1000;

export default function PdfCompressTool({ initialFiles }: ToolProps) {
  const t = useMessages(messages);
  const { fileList, late } = useMessages(kitMessages);
  const pdfTexts = useMessages(pdfMessages);
  const otherReasons = useOtherReasons();
  const lang = useLang();
  const [form, setForm] = useState(savedForm);
  const input = useRef<HTMLInputElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const id = useId();

  const change = (part: Partial<Form>) => {
    const next = { ...form, ...part };
    setForm(next);
    storage.set('form', JSON.stringify(next));
  };

  // A unit typed with the number is the one that counts, and the list shows it.
  const { number, unit = form.unit } = splitUnit(form.bytes, 'kb', 'mb');
  const bytes = parseLimit(number, lang);
  const typed = typeof bytes === 'number' ? Math.max(LEAST_BYTES, Math.round(bytes * UNITS[unit])) : bytes;
  // Typing 1500 passes through 1, 15 and 150, and none of those should start any work.
  const settled = useSettled(typed, 500);
  /** What to get each file under. Null while there is nothing to go by. */
  const limit = typeof settled === 'number' ? settled : null;
  /** What is ready was made for another limit than the one in the field now, so it is not handed over. */
  const typing = settled !== typed;

  // ------------------------------------------------------------------ files

  // Not for this screen, but for the first file.
  useEffect(() => keepAsking(loadPdfjs), []);
  const { items, listed, next, progress, add, remove, unlock, tryAgain, stillThere } = useFiles(initialFiles, limit);
  /** The file, as long as it is a single one. Several stand in a list. */
  const only = listed ? null : items[0] ?? null;
  /** The file in the list whose password the person wants to type. */
  const [asking, setAsking] = useState<string | null>(null);
  const asked = items.find((item) => isLocked(item.failure) && (item === only || item.id === asking));

  const addFiles = (files: File[]) => {
    // Somebody may be typing a password. With more files it is one of a list, and goes on being asked for.
    if (asked) setAsking(asked.id);
    add(files);
  };
  const { over, take } = usePageFiles(listed || only?.opened ? addFiles : null);
  // Once the password was right, the button for it is gone. The next locked file may be waiting for one too.
  useKeyboard((gone) => inItsPlace(gone) ?? document.querySelector<HTMLElement>('main [data-enter-password]') ?? addButton.current);

  // --------------------------------------------------------------- download

  const ready = readyFor(items, limit);
  const allNew = ready.filter(({ isNew }) => isNew);
  // A file that turns out to be gone changes nothing here. The archive goes without it, and its row says so.
  const contents = JSON.stringify([typed, items.map(({ id, opened, made }) => [id, opened !== null, made?.limit])]);
  const { packing, failed: packingFailed, made, downloadAll } = useDownloadAll('documents.zip', contents);
  useProgress(next && limit !== null ? (progress ? t.progress(progress.attempt, progress.picture, progress.pictures) : t.working) : null);
  const download = (way: Way) => downloadAll(allNew.length === ready.length ? ready : stillThere(ready), way);

  // ----------------------------------------------------------------- render

  // On both screens, so that it stays open when more files come.
  const passwordDialog = asked && (
    <PasswordDialog
      key={asked.id} file={asked.file} wrong={asked.failure === 'wrong-password'}
      onCancel={() => (listed ? setAsking(null) : remove(asked.id))}
      onPassword={(password) => unlock(asked.id, password)}
    />
  );
  if (!listed && !only?.opened) {
    const failure = only?.failure ?? null;
    return (
      <main className={css.start}>
        <Dropzone accept={ACCEPT} title={only && !failure ? t.opening : t.dropTitle} action={t.choose} onFiles={addFiles}>
          <p className={css.muted}>{t.local}</p>
          {only?.isLate && <p role="alert">{late(1)}</p>}
          {failure && !isLocked(failure) && <p className="error" role="alert">{{ ...t.failures, ...otherReasons }[failure]}</p>}
        </Dropzone>
        {passwordDialog}
        <MissingNotice />
      </main>
    );
  }

  // Somebody who has typed "1 5" may be on the way to 1 500. So this is said once the typing stops, and taken back at once.
  const unreadable = settled === 'unreadable' && typed === 'unreadable';
  const refused = items.some(({ failed }) => failed?.reason === 'refused' && failed.limit === limit) && <ReadBackNotice onRetry={tryAgain} />;
  return (
    <main className={css.tool} data-over={over || undefined}>
      <div className={`toolbar ${css.toolbar}`}>
        <div className={css.field}>
          <label id={`${id}-label`} htmlFor={`${id}-limit`}>{t.limit}</label>
          <input
            id={`${id}-limit`} type="text" inputMode="decimal" {...STAYS_HERE} size={6} autoFocus={form.bytes === ''}
            value={form.bytes} aria-invalid={unreadable || undefined} aria-describedby={unreadable ? `${id}-problem` : undefined}
            onChange={(event) => change({ bytes: event.target.value, unit })}
          />
          <select aria-labelledby={`${id}-label`} value={unit} onChange={(event) => change({ bytes: number, unit: event.target.value as Unit })}>
            {(Object.keys(UNITS) as Unit[]).map((option) => <option key={option} value={option}>{unitName(option, lang)}</option>)}
          </select>
          {unreadable && (
            <p id={`${id}-problem`} className={`error ${css.unreadable}`} role="alert">
              {t.unreadable(formatBytes(1_500_000, lang).replace(' ', '\u00a0'))}
            </p>
          )}
        </div>
        <div className={css.finish}>
          {listed && <FilesTotal finished={allNew.length > 0 ? ready : []} isPending={typing || next !== null} />}
          {listed ? (
            <button ref={addButton} type="button" className="btn files-add" title={t.add} aria-label={t.add} onClick={() => input.current!.click()}>
              <FileIcon name="add" /><span>{t.add}</span>
            </button>
          ) : (
            <button ref={addButton} type="button" className="btn" onClick={() => input.current!.click()}>{t.other}</button>
          )}
          <DownloadButton
            fileType="application/pdf" className="btn btn-primary" busy={packing ? fileList.packing : null}
            off={packing || typing || allNew.length === 0 || next !== null}
            onClick={(way) => void download(way)}
          >
            <span>{items.length > 1 ? fileList.downloadAll : fileList.download}</span>
          </DownloadButton>
        </div>
      </div>

      {only ? (
        <>
          <section className={css.card}>
            <p className={css.name} title={only.file.name} translate="no"><bdi>{only.file.name}</bdi></p>
            <p className="file-facts">
              <span>{formatBytes(only.opened!.size, lang)}</span>
              <span>{t.pages(only.opened!.pages)}</span>
            </p>
            {limit === null ? <p className={css.muted}>{t.askLimit}</p>
              : refused || <Standing item={only} limit={limit} isNext={only === next} progress={progress} isAlone />}
          </section>
          <div className={css.messages}>
            {only.opened!.lacksPages && <Status className="notice">{pdfTexts.pagesMissing}</Status>}
            {only.opened!.cover && <Status className="notice">{pdfTexts[only.opened!.cover]}</Status>}
            {only.made && only.made.limit === limit && <Cautions made={only.made} opened={only.opened!} />}
            <p className={css.muted}>{t.kept}</p>
          </div>
        </>
      ) : (
        <>
          <Notices>
            {packingFailed && <p className={`error ${css.above}`} role="alert" ref={bringIntoView}>{fileList.packingFailed}</p>}
            {made && <Outdated key={made.key} className={css.above} isUpToDate={made.isUpToDate} />}
            {limit === null && <p className={`${css.muted} ${css.above}`}>{t.askLimitEach}</p>}
            {refused && <div className={css.above}>{refused}</div>}
          </Notices>
          <ul className="file-list">
            {items.map((item, index) => (
              <Row
                key={item.id} number={index + 1} item={item} limit={limit} isNext={item === next} progress={progress}
                isAlone={items.length === 1} typing={typing} onPassword={() => setAsking(item.id)} onRemove={() => remove(item.id)}
              />
            ))}
          </ul>
          <p className={css.note}>{t.kept}</p>
        </>
      )}

      {passwordDialog}
      <input
        ref={input} type="file" hidden multiple accept={ACCEPT.join(',')}
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = '';
          // "Another file" comes in place of the one that is open. What is dropped or pasted comes beside it.
          if (only && files.length > 0) remove(only.id);
          take(files);
        }}
      />
      <MissingNotice />
    </main>
  );
}
