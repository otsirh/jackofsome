import { IMAGE_PICKER, IMAGE_TYPES, imageMessages, ReadBackError, ReadBackNotice, useLacking } from '@jackofsome/image';
import {
  arrivalOf, belongsToBrowser, belongsToField, bringIntoView, Button, DownloadButton, downloadBlob, Dropzone, FileError, finishedFile, hasCommandKey,
  historyShortcut, inItsPlace, isFolder, keepAsking, kitMessages, LateError, LeftOutContext, MissingNotice, newFileName, nothingPressed, Notices,
  openFolder, Outdated, realType, say, saysNoRoom, Sentence, setApart, shortcutLetter, Status, untilHere, useHistory, useKeyboard, useMessages,
  useMissing, useNames, usePageFiles, usePageNumbers, useProgress, useShowOnce, useUnsavedGuard, useUpToDate, type History, type ToolProps, type Way,
} from '@jackofsome/kit';
import { loadPdfjs, PasswordDialog, pdfMessages, PrintInstead, useOtherReasons, type Reopened } from '@jackofsome/pdf';
import { useContext, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { AttachedNotice } from './AttachedNotice.tsx';
import type { Picture } from './engine/assemble.ts';
import { hasUnsaved, movePages, sameContents, SourceError, StillThereError, turnPages, type Contents, type Page } from './engine/pages.ts';
import { FewOpen } from './fewOpen.ts';
import { Icon } from './Icon.tsx';
import { messages } from './messages.ts';
import css from './pdf-pages.module.css';
import { pictureOf } from './pictureOf.ts';
import { AddError, readSource, type AddFailure, type Source } from './sources.ts';
import { Tile } from './Tile.tsx';
import { useReorder } from './useReorder.ts';

export { messages };

const ACCEPT = ['application/pdf', ...IMAGE_PICKER];
/** What is taken out of a folder. */
const TYPES = ['application/pdf', ...IMAGE_TYPES];
/** Writing the file takes a library that looking at pages does not, so it is fetched apart. */
const loadEngine = () => import('./engine/assemble.ts');
const NONE: ReadonlySet<string> = new Set();
/**
 * So many PDFs are open at a time. Each takes 12 to 17 MB, also one of a single page. If every page near the screen is from
 * another file, all of them are drawn for a window of another size within 0.9 to 1.2 seconds with four, 0.6 to 0.9 with
 * eight, and 0.4 to 0.9 with twelve (on GitHub's computers, 2027-01-02). And a handful of files stay open as they are.
 */
const MOST_OPEN = 8;

/** What a file was made from, and where the history was then. */
interface Made {
  from: Contents;
  at: History<Page[]>;
  /** The pages of it on which a form does not do by itself any more all that it did. */
  stopped: Page[];
}

/** Where some of the pages that a file was made of are in it. */
const placesOf = (some: Page[], { pages }: Contents) => some.map((page) => pages.indexOf(page));

export default function PdfPagesTool({ initialFiles }: ToolProps) {
  const t = useMessages(messages);
  const { pagesMissing, portfolio, wrapper, lockedFiles, formStopped } = useMessages(pdfMessages);
  const { late: notArrived } = useMessages(kitMessages);
  const reasons = { ...t.failures, ...useMessages(imageMessages), ...useOtherReasons() };
  const lacking = useLacking();
  const list = useNames();
  const numbersOf = usePageNumbers();
  const history = useHistory<Page[]>([]);
  const pages = history.present;
  /** Nothing has been opened yet. */
  const blank = pages.length === 0 && !history.canUndo;
  /** Kept even when all their pages are deleted, because undo can bring those back. Each with its number among all that were given. */
  const [sources] = useState(() => new Map<string, Source & { number: number }>());
  /** The PDFs among them, of which only a few are open. */
  const [documents] = useState(() => new FewOpen<Reopened>(MOST_OPEN));
  const [selection, setSelection] = useState(NONE);
  /** The PDFs whose attached files are to go into the new file. */
  const [withAttached, setWithAttached] = useState(NONE);
  /** Where a Shift-click range starts. */
  const anchor = useRef<string | null>(null);

  const [opening, setOpening] = useState(0);
  /** Files that have not arrived yet. Each has its turn once it is here, unless it is given up by then. */
  const [late, setLate] = useState<{ name: string; wait: AbortController }[]>([]);
  const isOpening = opening > 0 || late.length > 0;
  /** A file of the site did not arrive, and opening goes on only when it does. */
  const missing = useMissing();
  const [failures, setFailures] = useState<{ name: string; reason: AddFailure }[]>([]);
  /** Photos to add once the browser lets the page read what it draws. */
  const [refused, setRefused] = useState<File[]>([]);
  const [question, setQuestion] = useState<{ file: File; wrong: boolean; answer: (password: string | null) => void } | null>(null);
  const [saving, setSaving] = useState(false);
  /** Stops the making of the file, once whoever asked for it has left. */
  const making = useRef<AbortController>(null);
  /** Where the history was when the last file was made. */
  const [saved, setSaved] = useState<History<Page[]>>(history);
  /** The last file that the person has got. */
  const [made, setMade] = useState<Made & { key: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** A file that is not handed over yet, because these pages in it carry a part of a deleted one. */
  const [still, setStill] = useState<Made & { carrying: Page[]; bytes: Uint8Array } | null>(null);
  /** Pages to save as pictures once the browser lets the page read what it draws. */
  const [undrawn, setUndrawn] = useState<Page[]>([]);
  const input = useRef<HTMLInputElement>(null);

  useUnsavedGuard(hasUnsaved(history, saved), t.unsaved);

  // ------------------------------------------------------------------ files

  const tellLeftOut = useContext(LeftOutContext);
  /** Gives up the files that are not open yet, once the person has left. */
  const leaving = useRef<AbortController>(null);
  /** Files are opened one after another, so passwords are asked one at a time. */
  const queue = useRef(Promise.resolve());
  /** HEIC photos go on to a line of their own. Their decoder may be long in coming, or never come, and nothing else is to wait for it. */
  const photos = useRef(Promise.resolve());
  /** The number of the last file that had its turn. */
  const given = useRef(0);
  const addFiles = (files: File[]) => {
    // The files the work starts from are not a step to undo. A file added to them is, also one that was chosen in the box at
    // the start, but only after the first had opened. So this asks for what there is now, and not for what was there then.
    const bring = sources.size === 0 ? history.rebase : history.insert;
    setFailures([]);
    setRefused([]);
    // Whoever gives a photo once more expects that it is tried once more.
    missing?.again().catch(() => {});
    const lineUp = (line: RefObject<Promise<void>>, open: () => Promise<void>) => {
      setOpening((count) => count + 1);
      line.current = line.current.then(open).finally(() => setOpening((count) => count - 1));
    };
    const open = async (file: File, number = ++given.current, line = queue): Promise<void> => {
      const { signal } = leaving.current!;
      if (signal.aborted) return;
      try {
        if (isFolder(file)) {
          const { files, leftOut } = await openFolder(file, TYPES);
          tellLeftOut(leftOut);
          for (const file of files) await open(file);
          return;
        }
        if (line === queue) {
          await arrivalOf(file, signal);
          if ((await realType(file)) === 'image/heic') return lineUp(photos, () => open(file, number, photos));
        }
        const source = await readSource(file, (_, wrong) => new Promise((resolve) => {
          const answer = (password: string | null) => {
            setQuestion(null);
            resolve(password);
          };
          setQuestion({ file, wrong, answer });
        }), documents, signal);
        if (!source) return;
        if (signal.aborted) return source.close();
        sources.set(source.id, { ...source, number });
        const added = Array.from({ length: source.pageCount }, (_, index): Page => ({ id: `${source.id}:${index}`, source: source.id, index, turn: 0 }));
        // Behind the last page of what was given before it. While a photo waited, what was given after it may have come in.
        bring((present) => {
          const at = present.findLastIndex((page) => sources.get(page.source)!.number < number) + 1;
          return [...present.slice(0, at), ...added, ...present.slice(at)];
        });
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof LateError) {
          const waiting = { name: file.name, wait: new AbortController() };
          setLate((list) => [...list, waiting]);
          return void error.here.then(() => {
            if (signal.aborted || waiting.wait.signal.aborted) return;
            setLate((list) => list.filter((other) => other !== waiting));
            lineUp(queue, () => open(file, number));
          });
        }
        if (error instanceof ReadBackError) return setRefused((list) => [...list, file]);
        console.error(error);
        const reason = error instanceof AddError || error instanceof FileError ? error.reason : 'browser';
        setFailures((list) => [...list, { name: file.name, reason }]);
      }
    };
    for (const file of files) lineUp(queue, () => open(file));
  };
  const goOnWithoutLate = () => {
    for (const { wait } of late) wait.abort();
    setLate((list) => list.filter(({ wait }) => !wait.signal.aborted));
  };
  const { over, take } = usePageFiles(blank ? null : addFiles);

  // Not for this screen, but for the first file.
  useEffect(() => keepAsking(loadPdfjs), []);
  const started = useRef(false);
  useEffect(() => {
    leaving.current = new AbortController();
    if (!started.current && initialFiles.length > 0) addFiles(initialFiles);
    started.current = true;
    return () => {
      leaving.current?.abort();
      making.current?.abort();
      for (const source of sources.values()) source.close();
      sources.clear();
    };
    // Only the files the tool was opened with; later ones arrive by other ways.
  }, []);

  // ------------------------------------------------------------------ pages

  const selected = pages.filter((page) => selection.has(page.id));
  /** Works on the pages as they are by then: a file may have come in since these were drawn. */
  const change = (apply: (present: Page[]) => Page[]) => {
    if (apply(pages) !== pages) history.set(apply);
  };
  const rotate = (ids: ReadonlySet<string>) => {
    change((present) => turnPages(present, ids));
    say(t.turned);
  };
  const move = (ids: ReadonlySet<string>, before: number) => change((present) => movePages(present, ids, before));
  const remove = (ids: ReadonlySet<string>) => {
    change((present) => present.filter((page) => !ids.has(page.id)));
    say(t.removed);
    setSelection(NONE);
  };
  const downloadButton = useRef<HTMLButtonElement>(null);
  // A question about the download goes away once it is answered, and the button in it too.
  useProgress(saving ? t.saving : null);
  useKeyboard((gone) => inItsPlace(gone) ?? downloadButton.current);

  const select = (id: string, range: boolean) => {
    const from = pages.findIndex((page) => page.id === anchor.current);
    if (range && from >= 0) {
      const to = pages.findIndex((page) => page.id === id);
      const between = pages.slice(Math.min(from, to), Math.max(from, to) + 1).map((page) => page.id);
      return setSelection(new Set([...selection, ...between]));
    }
    anchor.current = id;
    const next = new Set(selection);
    if (!next.delete(id)) next.add(id);
    setSelection(next);
  };

  const { grid, drag, startDrag, justDragged } = useReorder(move);

  // -------------------------------------------------------------- download

  const hasPages = pages.length > 0;
  useEffect(() => {
    // Ahead of time, so that the download does not wait for it. If this fails, the download asks again.
    if (hasPages) loadEngine().catch(() => {});
  }, [hasPages]);

  /** What the new file is made from. With something else it is another file. */
  const contents = useMemo((): Contents => ({ pages, withAttached }), [pages, withAttached]);
  // Without a question nothing is set, because that alone would draw all the pages once more.
  useEffect(() => {
    if (still) setStill(null);
  }, [contents]);

  const isUpToDate = useUpToDate(contents, sameContents);
  /** Whether there is a new file. */
  const handOver = async (bytes: Uint8Array, { at, from, stopped }: Made, way: Way, signal: AbortSignal, madeFrom: unknown = bytes): Promise<boolean> => {
    const file = await finishedFile([bytes], 'application/pdf');
    signal.throwIfAborted();
    if (!file) return false;
    const name = newFileName(sources.get(from.pages[0]!.source)!.name, '-pages.pdf');
    void downloadBlob(file, name, madeFrom, () => isUpToDate(from), way).then((isTaken) => {
      if (!isTaken) return;
      setSaved(at);
      setMade({ at, from, stopped, key: crypto.randomUUID() });
    });
    return true;
  };
  /** How the file was asked for last. Whoever answers a question about it, or has it tried again, still means that. */
  const [asked, setAsked] = useState<Way>('download');
  const download = async (way: Way, asPictures: Page[] = []) => {
    const { signal } = (making.current = new AbortController());
    setAsked(way);
    setSaving(true);
    setProblem(null);
    setUndrawn([]);
    setMade(null);
    // While pictures are made, the question that this is the answer to stays: if there is none, the file can still be had.
    if (asPictures.length === 0) setStill(null);
    const next: Made = { at: history, from: contents, stopped: [] };
    try {
      const { assemble } = await untilHere(loadEngine, signal);
      const pictures = new Map<string, Picture>();
      for (const { id, source, index } of asPictures) {
        const from = sources.get(source)!;
        if (from.kind === 'pdf') pictures.set(id, await from.use(({ doc }) => pictureOf(doc, index), signal));
        signal.throwIfAborted();
      }
      const data = new Map([...sources].map(([id, source]) => [id, source.data]));
      const bytes = await assemble(data, pages, signal, pictures, withAttached, (stopped) => Object.assign(next, { stopped }));
      if (await handOver(bytes, next, way, signal, contents)) setStill(null);
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof StillThereError) return setStill({ ...next, carrying: error.pages, bytes: error.bytes });
      if (error instanceof ReadBackError) return setUndrawn(asPictures);
      console.error(error);
      if (saysNoRoom(error)) return;
      const broken = error instanceof SourceError && sources.get(error.source);
      setProblem(broken ? t.sourceFailed(setApart(broken.name)) : t.saveFailed);
    } finally {
      setSaving(false);
    }
  };
  /** The person knows what is still in it, and wants the file as it is. */
  const downloadAnyway = async ({ bytes, ...made }: Made & { bytes: Uint8Array }) => {
    const { signal } = (making.current = new AbortController());
    setProblem(null);
    try {
      await handOver(bytes, made, asked, signal);
    } catch (error) {
      if (signal.aborted) return;
      console.error(error);
      setProblem(t.saveFailed);
    }
  };

  // -------------------------------------------------------------- keyboard

  const onKey = useRef<(event: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    onKey.current = (event) => {
      if (belongsToField(event) || blank) return;
      const turn = historyShortcut(event);
      if (turn) history[turn]();
      else if (hasCommandKey(event) && shortcutLetter(event) === 'a') setSelection(new Set(pages.map((page) => page.id)));
      else if (belongsToBrowser(event)) return;
      else if (selected.length > 0 && (event.key === 'Delete' || event.key === 'Backspace')) remove(selection);
      else if (selected.length > 0 && event.key === 'Escape') setSelection(NONE);
      else return;
      event.preventDefault();
    };
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKey.current(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  // ---------------------------------------------------------------- render

  const used = [...new Set(pages.map((page) => page.source))].map((id) => sources.get(id)!);
  const notices = [
    used.some((source) => source.kind === 'pdf' && source.cover === 'portfolio') && portfolio,
    used.some((source) => source.kind === 'pdf' && source.cover === 'wrapper') && wrapper,
    used.some((source) => source.kind === 'pdf' && source.hasLockedFiles) && lockedFiles,
    used.some((source) => source.kind === 'pdf' && source.digitallySigned) && t.digitallySigned,
    used.some((source) => source.data.kind === 'pdf' && source.data.password) && t.unlocked,
    ...lacking(...used.map((source) => (source.kind === 'image' ? source.lacks : null))),
  ].filter((notice) => notice !== false);
  const showOnce = useShowOnce();
  const refusal = refused.length > 0 && <ReadBackNotice onRetry={() => addFiles(refused)} />;
  const failureList = failures.length > 0 && (
    <ul className={css.failures} role="alert" ref={bringIntoView}>
      {failures.map(({ name, reason }, index) => <li key={index} className="error"><strong translate="no">{`${name}: `}</strong><span>{reasons[reason]}</span></li>)}
    </ul>
  );
  const lateNotice = late.length > 0 && (
    <div className={`notice ${css.late}`} ref={bringIntoView}>
      <p role="alert"><strong><Sentence>{`${list(late.map(({ name }) => name))}: `}</Sentence></strong><span>{notArrived(late.length)}</span></p>
      <button type="button" className="btn" onClick={goOnWithoutLate}>{t.goOnWithout(late.length)}</button>
    </div>
  );
  const dialog = question && (
    <PasswordDialog key={question.file.name} file={question.file} wrong={question.wrong} onPassword={question.answer} onCancel={() => question.answer(null)} />
  );

  if (blank) {
    return (
      <main className={css.start}>
        <Dropzone accept={ACCEPT} title={isOpening ? t.opening : t.dropTitle} action={t.choose} onFiles={addFiles}>
          <p className={css.muted}>{t.local}</p>
          {lateNotice}
          {refusal}
          {failureList}
        </Dropzone>
        {dialog}
        <MissingNotice />
      </main>
    );
  }

  const none = selected.length === 0;
  // Like the file that is made of the pages, it goes by the name of the first one. That is still here if no page is left.
  const [first] = [...used, ...sources.values()];
  return (
    <main className={css.editor} data-over={over || undefined}>
      <PrintInstead />
      <div className={`toolbar ${css.toolbar}`} role="toolbar" aria-label={first!.name}>
        <button type="button" className={`btn ${css.add}`} title={t.add} aria-label={t.add} onClick={() => input.current!.click()}><Icon name="add" /><span>{t.add}</span></button>
        <div className={css.group}>
          <Button className="btn" aria-label={t.undo} title={t.undo} off={!history.canUndo} onClick={history.undo}><Icon name="undo" /></Button>
          <Button className="btn" aria-label={t.redo} title={t.redo} off={!history.canRedo} onClick={history.redo}><Icon name="redo" /></Button>
        </div>
        <div className={css.group}>
          <Button
            className="btn btn-quiet btn-steady" data-texts={`${t.selectAll}\n${t.selectNone}`} off={pages.length === 0} data-once
            onClick={() => setSelection(none ? new Set(pages.map((page) => page.id)) : NONE)}
          >
            {none ? t.selectAll : t.selectNone}
          </Button>
          {/* Always here, so that selecting does not push the pages down. */}
          <span className={css.count} role="status" data-room={t.selected(pages.length)}>{t.selected(selected.length)}</span>
          <div className={css.group}>
            <Button className="btn" title={t.rotate} aria-label={t.rotate} off={none} onClick={() => rotate(selection)}><Icon name="rotate" /><span>{t.rotate}</span></Button>
            <Button className="btn" title={t.remove} aria-label={t.remove} off={none} onClick={() => remove(selection)}><Icon name="remove" /><span>{t.remove}</span></Button>
          </div>
          <Button
            className={`btn ${css.keep}`} off={none || selected.length === pages.length}
            onClick={() => remove(new Set(pages.filter((page) => !selection.has(page.id)).map((page) => page.id)))}
          >
            {t.keep}
          </Button>
        </div>
        {/* Not with half of the files, unless somebody gives up those that do not arrive. But a lost connection does not keep anybody from what is here. */}
        <div className={css.finish}>
          <DownloadButton
            fileType="application/pdf" ref={downloadButton} className={`btn btn-primary btn-steady ${css.download}`} title={t.download}
            aria-label={t.download} data-texts={`${t.download}\n${t.saving}`} onClick={(way) => void download(way)}
            off={saving || (opening > 0 && !missing) || late.length > 0 || pages.length === 0}
          >
            <Icon name="download" /><span>{saving ? t.saving : t.download}</span>
          </DownloadButton>
        </div>
      </div>

      <Notices className={css.messages}>
        {lateNotice}
        {refusal}
        {failureList}
        {problem && <p className="error" role="alert" ref={bringIntoView}><Sentence>{problem}</Sentence></p>}
        {made && <Outdated key={made.key} isUpToDate={sameContents(contents, made.from)} />}
        {/* Once the pages are other ones, their numbers would not be right any more. */}
        {made && made.stopped.length > 0 && sameContents(contents, made.from) && (
          <Status className="notice" ref={showOnce(made.key)}>{formStopped(...numbersOf(placesOf(made.stopped, made.from)))}</Status>
        )}
        {undrawn.length > 0 && <ReadBackNotice onRetry={() => void download(asked, undrawn)} />}
        {still && (
          <div className="notice" ref={bringIntoView}>
            <div role="alert">
              <p>{t.stillThere(...numbersOf(placesOf(still.carrying, still.from)))}</p>
              <p>{t.asPicture}</p>
            </div>
            <Button className="btn btn-primary" off={saving} onClick={() => void download(asked, still.carrying)}>{t.savePicture}</Button>
            <Button className="btn" off={saving} onClick={() => void downloadAnyway(still)}>
              {asked === 'share' ? t.shareAnyway : t.downloadAnyway}
            </Button>
          </div>
        )}
        {/* Of several files, each has a notice of its own: which one to get again is what matters. */}
        {used.map(({ id, name, ...source }) => source.kind === 'pdf' && source.lacksPages && (
          <Status key={id} className="notice" ref={showOnce(`${id} lacks pages`)}>
            <strong translate="no">{`${name}: `}</strong><span>{pagesMissing}</span>
          </Status>
        ))}
        {notices.map((notice) => <Status key={notice} className="notice" ref={showOnce(notice)}><Sentence>{notice}</Sentence></Status>)}
        <AttachedNotice sources={used} taken={withAttached} onChange={setWithAttached} off={saving} showOnce={showOnce} />
        <p className={css.muted} role="status">{isOpening ? t.opening : pages.length === 0 ? t.empty : t.hint}</p>
      </Notices>

      <ul className={css.grid} ref={grid}>
        {pages.map((page, index) => (
          <Tile
            key={page.id} page={page} source={sources.get(page.source)!} number={index + 1} last={index === pages.length - 1}
            selected={selection.has(page.id)} dragged={drag?.ids.has(page.id) ?? false}
            drop={drag?.over === index ? (drag.after ? 'after' : 'before') : undefined}
            onPointerDown={(event) => startDrag(event, selection.has(page.id) ? new Set(selected.map((item) => item.id)) : new Set([page.id]))}
            onSelect={(range) => (justDragged() ? nothingPressed() : select(page.id, range))}
            onRotate={() => rotate(new Set([page.id]))}
            onRemove={() => remove(new Set([page.id]))}
            onMove={(by) => move(new Set([page.id]), by < 0 ? index - 1 : index + 2)}
          />
        ))}
      </ul>

      {drag && <div className={css.ghost} style={{ left: drag.x, top: drag.y }}>{t.dragging(drag.ids.size)}</div>}
      <input
        ref={input} type="file" hidden multiple accept={ACCEPT.join(',')}
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = '';
          take(files);
        }}
      />
      {dialog}
      <MissingNotice />
    </main>
  );
}
