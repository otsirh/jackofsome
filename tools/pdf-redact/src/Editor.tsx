import { ReadBackError, ReadBackNotice } from '@jackofsome/image';
import {
  belongsToField, bringIntoView, Button, DownloadButton, downloadBlob, finishedFile, formatPercent, hasUnsavedWork, HintPlace, historyShortcut,
  leadToStart, MissingNotice, newFileName, Notices, say, saysNoRoom, Status, untilHere, useHistory, useKeyboard, useLang, useMessages,
  usePageNumbers, useUnsavedGuard, useUpToDate, type History, type Way,
} from '@jackofsome/kit';
import { ACTUAL_SIZE, PageCanvas, pdfMessages, PrintInstead, useZoom, visibleCenter } from '@jackofsome/pdf';
import { useEffect, useId, useRef, useState } from 'react';
import { moveWithin, type Box, type Rect } from './boxes.ts';
import { Icon } from './Icon.tsx';
import { messages } from './messages.ts';
import type { OpenedPdf } from './open.ts';
import { Outcome } from './Outcome.tsx';
import { PageLayer } from './PageLayer.tsx';
import css from './pdf-redact.module.css';
import type { PageOf, Progress, Saved } from './save.ts';

/**
 * Writing the file takes a library that looking at it does not, so it is fetched apart. Still, it is
 * fetched ahead of time: a new version of the site takes the old files away, and the work here with them.
 */
const loadSave = () => import('./save.ts');

/** What the button puts on the page, in CSS pixels: at any zoom, large enough for a finger to take hold of. */
const NEW_BOX = { width: 170, height: 36 };

export function Editor({ pdf, onClose }: { pdf: OpenedPdf; onClose: () => void }) {
  const lang = useLang();
  const t = useMessages(messages);
  const numbersOf = usePageNumbers();
  const pdfTexts = useMessages(pdfMessages);
  const boxes = useHistory<Box[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const chosen = boxes.present.find((box) => box.id === selected);
  /** With what the first corner of a box was set, as long as the opposite one is awaited. */
  const [waiting, setWaiting] = useState<string | null>(null);

  const [progress, setProgress] = useState<Progress | null>(null);
  const [covering, setCovering] = useState<PageOf | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** The browser does not let the page read what it draws. */
  const [refused, setRefused] = useState(false);
  /** The file that was made last, the boxes it was made with, and which ones were then added over what was found in it. */
  const [result, setResult] = useState<(Saved & { key: string; boxes: Box[]; added?: Set<string> }) | null>(null);
  /** Where the history was when the file that was downloaded last was asked for. */
  const [downloaded, setDownloaded] = useState<History<Box[]>>(boxes);
  const upToDate = result?.boxes === boxes.present;
  const isTaken = result?.boxes === downloaded.present;

  const dirty = hasUnsavedWork(boxes, downloaded, (present) => present.length === 0);
  useUnsavedGuard(dirty, t.unsaved);

  const viewer = useRef<HTMLDivElement>(null);
  const pageElements = useRef<(HTMLDivElement | null)[]>([]);
  const { scale, zoomBy, zoomFit } = useZoom({
    viewer, pages: pageElements, widest: Math.max(...pdf.pages.map((page) => page.width)),
    selected: () => viewer.current!.querySelector('[data-selected]'),
  });

  const boxButton = useRef<HTMLButtonElement>(null);
  const downloadButton = useRef<HTMLButtonElement>(null);
  // From a box the keyboard goes back to the button for the next one. From what the check has found it goes on to the next download.
  const keyboard = useKeyboard((last) => (last.matches('[data-box], [data-corner]') ? boxButton : downloadButton).current, boxes.present);
  const onBox = Boolean(keyboard.on?.closest('[data-box]'));

  // ------------------------------------------------------------------ boxes

  /** A new box takes the keyboard, so that the arrows and Delete are for it. */
  const toFocus = useRef<string | null>(null);
  useEffect(() => {
    if (!toFocus.current) return;
    viewer.current!.querySelector<HTMLElement>(`[data-box="${toFocus.current}"]`)?.focus({ preventScroll: true });
    toFocus.current = null;
  }, [boxes.present]);

  const add = (page: number, rect: Rect) => {
    const id = crypto.randomUUID();
    boxes.set((present) => [...present, { ...rect, id, page }]);
    setSelected(id);
    toFocus.current = id;
  };
  const change = (id: string, rect: Rect, live: boolean) => {
    // Once it is moved, what it goes over is for the check to read again.
    const apply = (present: Box[]) => present.map((box) => (box.id === id ? { ...box, ...rect, says: undefined } : box));
    if (live) boxes.replace(apply);
    else boxes.set(apply);
  };
  const remove = (id: string) => {
    boxes.set((present) => present.filter((box) => box.id !== id));
    setSelected(null);
    say(t.removed);
  };
  /** For a finger or a keyboard, which cannot drag one out as a mouse does. */
  const addInView = () => {
    const { page, x, y } = visibleCenter(viewer.current!, pageElements.current, scale);
    const size = pdf.pages[page]!;
    const width = Math.min(NEW_BOX.width / scale, size.width);
    const height = Math.min(NEW_BOX.height / scale, size.height);
    add(page, moveWithin({ x: x - width / 2, y: y - height / 2, width, height }, 0, 0, size));
  };

  // ------------------------------------------------------------------- file

  /** The pages of which not everything could be shown when they were drawn last. */
  const notWhole = useRef(new Set<number>());

  useEffect(() => {
    // If this fails, the download asks again.
    loadSave().catch(() => {});
  }, []);

  /** Aborted when the document is left. A file of the site that is still missing is not waited for any longer. */
  const leaving = useRef<AbortController>(null);
  useEffect(() => {
    leaving.current = new AbortController();
    return () => leaving.current?.abort();
  }, []);

  const isUpToDate = useUpToDate(boxes.present);
  /** Whether there is a new file. */
  const deliver = async (saved: Saved, made: History<Box[]>, way: Way): Promise<boolean> => {
    const { signal } = leaving.current!;
    const file = await finishedFile([saved.bytes], 'application/pdf');
    if (!file || signal.aborted) return false;
    const name = saved.named ? 'redacted.pdf' : newFileName(pdf.fileName, '-redacted.pdf');
    void downloadBlob(file, name, made.present, isUpToDate, way).then((isTaken) => isTaken && setDownloaded(made));
    return true;
  };
  /** How the file was asked for last. Whoever answers a question about it, or has it tried again, still means that. */
  const [asked, setAsked] = useState<Way>('download');
  const download = async (way: Way) => {
    const { signal } = leaving.current!;
    const current = boxes.present;
    setAsked(way);
    setProblem(null);
    setRefused(false);
    setResult(null);
    setProgress({ page: 1, pages: new Set(current.map((box) => box.page)).size });
    try {
      const { save, CanvasLimitError, UndrawnError, UnreadablePagesError } = await untilHere(loadSave, signal);
      try {
        const saved = await save(pdf, current, notWhole.current, setProgress, signal);
        if (signal.aborted) return;
        // With something still to be seen beside the boxes or to be read elsewhere, or that nobody has seen, the person decides first.
        const isClean = saved.exposed.length + saved.leftovers.length + saved.unseenOn.length === 0;
        // Before the result: that speaks of the new file, and if there was no room for one, there is none.
        if (isClean && !(await deliver(saved, boxes, way))) return;
        setResult({ ...saved, key: crypto.randomUUID(), boxes: current });
      } catch (error) {
        if (error instanceof UnreadablePagesError) setProblem(t.unreadable(...numbersOf(error.pages)));
        else if (error instanceof UndrawnError) setProblem(t.undrawn(error.page));
        else if (error instanceof CanvasLimitError) setProblem(t.noRoom);
        else if (error instanceof ReadBackError) setRefused(true);
        else throw error;
      }
    } catch (error) {
      if (signal.aborted) return;
      console.error(error);
      if (!saysNoRoom(error)) setProblem(t.saveFailed);
    } finally {
      setProgress(null);
    }
  };

  /** The person has seen what was found, and wants the file as it is. */
  const downloadAnyway = async (saved: Saved) => {
    setProblem(null);
    try {
      await deliver(saved, boxes, asked);
    } catch (error) {
      console.error(error);
      setProblem(t.saveFailed);
    }
  };

  /** The boxes as they are by now, for what takes a while. */
  const latest = useRef(boxes.present);
  useEffect(() => {
    latest.current = boxes.present;
  });
  /** Boxes over all that the check found, which one undo takes away. */
  const coverFound = async ({ leftovers, exposed, boxes: made }: NonNullable<typeof result>) => {
    setProblem(null);
    try {
      const { coverLeftovers } = await loadSave();
      const { all, missingFrom } = await coverLeftovers(pdf, leftovers, made, setCovering, exposed.flatMap(({ boxes }) => boxes));
      if (missingFrom(latest.current).length === 0) return setProblem(t.noneAdded);
      // A box may have been undone meanwhile. What redo leads to gets the new ones as well, and each state only those it lacks.
      boxes.insert((present) => [...present, ...missingFrom(present)]);
      // With those of an earlier time, which redo may bring back.
      setResult((current) => current && { ...current, added: new Set([...(current.added ?? []), ...all.map(({ id }) => id)]) });
    } catch (error) {
      console.error(error);
      setProblem(t.noneAdded);
    } finally {
      setCovering(null);
    }
  };

  // -------------------------------------------------------------- shortcuts

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (belongsToField(event)) return;
      const step = historyShortcut(event);
      if (step) {
        event.preventDefault();
        if (step === 'undo') boxes.undo();
        else boxes.redo();
      } else if (event.key === 'Escape') {
        setSelected(null);
        if (onBox) keyboard.takeFocus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [boxes.redo, boxes.undo, onBox]);

  // ----------------------------------------------------------------- render

  const zoom = formatPercent(scale / ACTUAL_SIZE, lang);
  const keysId = useId();
  const busy = progress === 'checking' ? t.checking : progress && t.redacting(progress.page, progress.pages);

  return (
    <main className={css.editor}>
      <PrintInstead />
      <div className={`toolbar ${css.toolbar}`} role="toolbar" aria-label={pdf.fileName}>
        <div className={css.group}>
          <button type="button" className="btn" data-once title={t.box} ref={boxButton} onClick={addInView}><Icon name="box" /><span>{t.box}</span></button>
          <Button className="btn" aria-label={t.remove} title={t.remove} off={!chosen} onClick={() => chosen && remove(chosen.id)}><Icon name="remove" /></Button>
        </div>
        <div className={css.group}>
          <Button className="btn" aria-label={t.undo} title={t.undo} off={!boxes.canUndo && !waiting} onClick={() => waiting || boxes.undo()}><Icon name="undo" /></Button>
          <Button className="btn" aria-label={t.redo} title={t.redo} off={!boxes.canRedo} onClick={boxes.redo}><Icon name="redo" /></Button>
        </div>
        <div className={css.group} data-zoom>
          <button type="button" className="btn" aria-label={t.zoomOut} title={t.zoomOut} onClick={() => zoomBy(1 / 1.2)}><Icon name="minus" /></button>
          <button type="button" className={css.zoom} title={`${t.zoomFit}: ${zoom}`} aria-label={`${t.zoomFit}: ${zoom}`} onClick={zoomFit}>{zoom}</button>
          <button type="button" className="btn" aria-label={t.zoomIn} title={t.zoomIn} onClick={() => zoomBy(1.2)}><Icon name="plus" /></button>
        </div>
        <div className={`${css.group} ${css.finish}`}>
          <button type="button" className={css.link} onClick={() => (!dirty || window.confirm(t.unsaved)) && onClose()}>{t.otherFile}</button>
          <DownloadButton
            fileType="application/pdf" ref={downloadButton} className="btn btn-primary" busy={busy}
            off={boxes.present.length === 0 || progress !== null || covering !== null} onClick={(way) => void download(way)}
          >
            <Icon name="download" /><span>{t.download}</span>
          </DownloadButton>
        </div>
      </div>

      <Notices className={css.messages}>
        {problem && <p className="error" role="alert" ref={bringIntoView}>{problem}</p>}
        {refused && <ReadBackNotice onRetry={() => void download(asked)} />}
        {result && (
          <Outcome
            key={result.key}
            result={result}
            upToDate={upToDate}
            isTaken={isTaken}
            way={asked}
            onCover={() => void coverFound(result)}
            covering={covering && t.redacting(covering.page, covering.pages)}
            added={boxes.present.filter(({ id }) => result.added?.has(id)).length}
            onDownload={upToDate && !isTaken ? () => void downloadAnyway(result) : null}
            onShow={(page) => leadToStart(pageElements.current[page]!)}
          />
        )}
        {pdf.lacksPages && <Status className="notice">{pdfTexts.pagesMissing}</Status>}
        {pdf.cover && <Status className="notice">{pdfTexts[pdf.cover]}</Status>}
        {pdf.hasLockedFiles && <Status className="notice">{pdfTexts.lockedFiles}</Status>}
        {pdf.digitallySigned && <Status className="notice">{t.digitallySigned}</Status>}
        {pdf.password && <Status className="notice">{t.unlocked}</Status>}
        <p>{t.pictures}</p>
        <HintPlace next={waiting && (waiting === 'mouse' ? t.opposite.click : t.opposite.tap)}><p>{t.hint}</p></HintPlace>
      </Notices>
      <span id={`${keysId}-box`} hidden>{t.keys.box}</span>
      <span id={`${keysId}-corner`} hidden>{t.keys.corner}</span>

      <div className={css.viewer} ref={viewer}>
        {pdf.pages.map((size, page) => {
          const own = boxes.present.filter((box) => box.page === page);
          return (
            <div
              key={page}
              ref={(element) => void (pageElements.current[page] = element)}
              className={`paper ${css.page}`}
              role="region"
              aria-label={t.page(page + 1)}
              style={{ width: size.width * scale, height: size.height * scale }}
            >
              {own.length > 0 && <span className={css.badge}>{t.becomesPicture}</span>}
              <PageCanvas
                doc={pdf.doc}
                page={page}
                scale={scale}
                className={css.canvas}
                onShown={(shown) => void (shown === 'whole' ? notWhole.current.delete(page) : notWhole.current.add(page))}
              />
              <PageLayer
                keysId={keysId}
                size={size}
                scale={scale}
                boxes={own}
                selected={chosen?.id ?? null}
                onSelect={setSelected}
                onAdd={(rect) => add(page, rect)}
                onChange={change}
                onRemove={remove}
                waiting={waiting}
                onWait={setWaiting}
              />
            </div>
          );
        })}
      </div>
      <MissingNotice />
    </main>
  );
}
