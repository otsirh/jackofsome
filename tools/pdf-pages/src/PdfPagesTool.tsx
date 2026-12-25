import { IMAGE_PICKER, imageMessages, ReadBackError, ReadBackNotice } from '@jackofsome/image';
import {
  downloadBytes, Dropzone, hasCommandKey, historyShortcut, newFileName, shortcutLetter, useHistory, useMessages, usePastedFile,
  useUnsavedGuard,
  type History, type ToolProps,
} from '@jackofsome/kit';
import { PasswordDialog } from '@jackofsome/pdf';
import { useEffect, useRef, useState } from 'react';
import { hasUnsaved, movePages, SourceError, turnPages, type Page } from './engine/pages.ts';
import { Icon } from './Icon.tsx';
import { messages } from './messages.ts';
import css from './pdf-pages.module.css';
import { AddError, readSource, type AddFailure, type Source } from './sources.ts';
import { Tile } from './Tile.tsx';
import { useReorder } from './useReorder.ts';

const ACCEPT = ['application/pdf', ...IMAGE_PICKER];
/** Writing the file takes a library that looking at pages does not, so it is fetched apart. */
const loadEngine = () => import('./engine/assemble.ts');
const NONE: ReadonlySet<string> = new Set();

export default function PdfPagesTool({ initialFiles }: ToolProps) {
  const t = useMessages(messages);
  const { cutOff } = useMessages(imageMessages);
  const history = useHistory<Page[]>([]);
  const pages = history.present;
  /** Nothing has been opened yet. */
  const blank = pages.length === 0 && !history.canUndo;
  /** Kept even when all their pages are deleted, because undo can bring those back. */
  const [sources] = useState(() => new Map<string, Source>());
  const [selection, setSelection] = useState(NONE);
  /** Where a Shift-click range starts. */
  const anchor = useRef<string | null>(null);

  const [opening, setOpening] = useState(0);
  const [failures, setFailures] = useState<{ name: string; reason: AddFailure }[]>([]);
  /** Photos to add once the browser lets the page read what it draws. */
  const [refused, setRefused] = useState<File[]>([]);
  const [question, setQuestion] = useState<{ file: File; wrong: boolean; answer: (password: string | null) => void } | null>(null);
  const [saving, setSaving] = useState(false);
  /** Stops the making of the file, once whoever asked for it has left. */
  const making = useRef<AbortController>(null);
  /** Where the history was when the last file was made. */
  const [saved, setSaved] = useState<History<Page[]>>(history);
  const [problem, setProblem] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useUnsavedGuard(hasUnsaved(history, saved), t.unsaved);

  // ------------------------------------------------------------------ files

  const alive = useRef(false);
  /** Files are opened one after another, so they stay in order and passwords are asked one at a time. */
  const queue = useRef(Promise.resolve());
  const addFiles = (files: File[]) => {
    // The files the work starts from are not a step to undo. A file added to them is.
    const bring = blank ? history.rebase : history.insert;
    setFailures([]);
    setRefused([]);
    setOpening((count) => count + files.length);
    for (const file of files) {
      queue.current = queue.current.then(async () => {
        if (!alive.current) return;
        try {
          const source = await readSource(file, (_, wrong) => new Promise((resolve) => {
            const answer = (password: string | null) => {
              setQuestion(null);
              resolve(password);
            };
            setQuestion({ file, wrong, answer });
          }));
          if (!source) return;
          if (!alive.current) return source.close();
          sources.set(source.id, source);
          const added = Array.from({ length: source.pageCount }, (_, index): Page => ({ id: `${source.id}:${index}`, source: source.id, index, turn: 0 }));
          bring((present) => [...present, ...added]);
        } catch (error) {
          if (error instanceof ReadBackError) return setRefused((list) => [...list, file]);
          console.error(error);
          const reason = error instanceof AddError ? error.reason : 'invalid';
          setFailures((list) => [...list, { name: file.name, reason }]);
        } finally {
          setOpening((count) => count - 1);
        }
      });
    }
  };
  usePastedFile((file) => addFiles([file]));

  const started = useRef(false);
  useEffect(() => {
    alive.current = true;
    if (!started.current && initialFiles.length > 0) addFiles(initialFiles);
    started.current = true;
    return () => {
      alive.current = false;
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
  const rotate = (ids: ReadonlySet<string>) => change((present) => turnPages(present, ids));
  const move = (ids: ReadonlySet<string>, before: number) => change((present) => movePages(present, ids, before));
  const remove = (ids: ReadonlySet<string>) => {
    change((present) => present.filter((page) => !ids.has(page.id)));
    setSelection(NONE);
  };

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

  const download = async () => {
    const { signal } = (making.current = new AbortController());
    setSaving(true);
    setProblem(null);
    try {
      const { assemble } = await loadEngine();
      const data = new Map([...sources].map(([id, source]) => [id, source.data]));
      const bytes = await assemble(data, pages, signal);
      downloadBytes(bytes, newFileName(sources.get(pages[0]!.source)!.name, '-pages.pdf'), 'application/pdf');
      setSaved(history);
    } catch (error) {
      if (signal.aborted) return;
      console.error(error);
      const broken = error instanceof SourceError && sources.get(error.source);
      setProblem(broken ? t.sourceFailed(broken.name) : t.saveFailed);
    } finally {
      setSaving(false);
    }
  };

  // -------------------------------------------------------------- keyboard

  const onKey = useRef<(event: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    onKey.current = (event) => {
      if ((event.target as HTMLElement).closest('input, dialog') || blank) return;
      const turn = historyShortcut(event);
      if (turn) history[turn]();
      else if (hasCommandKey(event) && shortcutLetter(event) === 'a') setSelection(new Set(pages.map((page) => page.id)));
      else if (event.metaKey || event.ctrlKey || event.altKey) return;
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
    used.some((source) => source.kind === 'pdf' && source.digitallySigned) && t.digitallySigned,
    used.some((source) => source.data.kind === 'pdf' && source.data.password) && t.unlocked,
  ].filter((notice) => notice !== false);
  const refusal = refused.length > 0 && <ReadBackNotice onRetry={() => addFiles(refused)} />;
  const failureList = failures.length > 0 && (
    <ul className={css.failures} role="alert">
      {failures.map(({ name, reason }, index) => <li key={index} className="error"><strong>{name}:</strong> {reason === 'cutOff' ? cutOff : t.failures[reason]}</li>)}
    </ul>
  );
  const dialog = question && (
    <PasswordDialog key={question.file.name} file={question.file} wrong={question.wrong} onPassword={question.answer} onCancel={() => question.answer(null)} />
  );

  if (blank) {
    return (
      <main className={css.start}>
        <Dropzone accept={ACCEPT} title={opening > 0 ? t.opening : t.dropTitle} action={t.choose} onFiles={addFiles}>
          <p className={css.muted}>{t.local}</p>
          {refusal}
          {failureList}
        </Dropzone>
        {dialog}
      </main>
    );
  }

  const none = selected.length === 0;
  return (
    <main
      className={css.editor} data-over={over || undefined}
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
        const files = [...event.dataTransfer.files];
        if (files.length > 0) addFiles(files);
      }}
    >
      <div className={css.toolbar} role="toolbar">
        <button type="button" className="btn" onClick={() => input.current!.click()}><Icon name="add" />{t.add}</button>
        <div className={css.group}>
          <button type="button" className="btn" aria-label={t.undo} title={t.undo} disabled={!history.canUndo} onClick={history.undo}><Icon name="undo" /></button>
          <button type="button" className="btn" aria-label={t.redo} title={t.redo} disabled={!history.canRedo} onClick={history.redo}><Icon name="redo" /></button>
        </div>
        <div className={css.group}>
          <button
            type="button" className="btn btn-quiet" disabled={pages.length === 0}
            onClick={() => setSelection(none ? new Set(pages.map((page) => page.id)) : NONE)}
          >
            {none ? t.selectAll : t.selectNone}
          </button>
          {/* Always here, so that selecting does not push the pages down. */}
          <span className={css.count} role="status">{t.selected(selected.length)}</span>
          <button type="button" className="btn" title={t.rotate} aria-label={t.rotate} disabled={none} onClick={() => rotate(selection)}><Icon name="rotate" /><span>{t.rotate}</span></button>
          <button type="button" className="btn" title={t.remove} aria-label={t.remove} disabled={none} onClick={() => remove(selection)}><Icon name="remove" /><span>{t.remove}</span></button>
          <button
            type="button" className={`btn ${css.keep}`} disabled={none || selected.length === pages.length}
            onClick={() => remove(new Set(pages.filter((page) => !selection.has(page.id)).map((page) => page.id)))}
          >
            {t.keep}
          </button>
        </div>
        <button type="button" className={`btn btn-primary ${css.download}`} disabled={saving || opening > 0 || pages.length === 0} onClick={() => void download()}>
          {saving ? t.saving : t.download}
        </button>
      </div>

      <div className={css.messages}>
        {refusal}
        {failureList}
        {problem && <p className="error" role="alert">{problem}</p>}
        {notices.map((notice) => <p key={notice} className="notice">{notice}</p>)}
        <p className={css.muted} role="status">{opening > 0 ? t.opening : pages.length === 0 ? t.empty : t.hint}</p>
      </div>

      <ul className={css.grid} ref={grid}>
        {pages.map((page, index) => (
          <Tile
            key={page.id} page={page} source={sources.get(page.source)!} number={index + 1} last={index === pages.length - 1}
            selected={selection.has(page.id)} dragged={drag?.ids.has(page.id) ?? false}
            drop={drag?.over === index ? (drag.after ? 'after' : 'before') : undefined}
            onPointerDown={(event) => startDrag(event, selection.has(page.id) ? new Set(selected.map((item) => item.id)) : new Set([page.id]))}
            onSelect={(range) => !justDragged() && select(page.id, range)}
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
          if (files.length > 0) addFiles(files);
        }}
      />
      {dialog}
    </main>
  );
}
