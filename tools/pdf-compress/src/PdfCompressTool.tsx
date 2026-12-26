import { ReadBackError, ReadBackNotice } from '@jackofsome/image';
import {
  Button, downloadBytes, Dropzone, formatBytes, formatChange, MissingNotice, newFileName, parseLimit, splitUnit, toolStorage, unitName, UNITS,
  untilHere, useLang, useMessages, usePageFiles, useSettled,
  type FileFailure, type ToolProps, type Unit,
} from '@jackofsome/kit';
import { PasswordDialog, useOtherReasons, whyNotOpened } from '@jackofsome/pdf';
import { useEffect, useId, useRef, useState } from 'react';
import { recode } from './codec.ts';
import type { Outcome, Progress } from './engine/compress.ts';
import { Icon } from './Icon.tsx';
import { messages } from './messages.ts';
import { check, confirmPages, type Opened } from './open.ts';
import css from './pdf-compress.module.css';

const ACCEPT = ['application/pdf'];
/** Writing a PDF anew takes a library that the first screen does without, so it is fetched apart. */
const loadEngine = () => import('./engine/compress.ts');

/** The limit as typed. Kept as text, so that a half-typed number is not corrected under the fingers. */
interface Form {
  bytes: string;
  unit: Unit;
}

const storage = toolStorage('pdf-compress');

/** A portal's limit is the same the next time its form is filled in. */
function savedForm(): Form {
  let saved: Partial<Form> = {};
  try {
    saved = JSON.parse(storage.get('form') ?? '{}') as Partial<Form>;
  } catch {
    // Not ours, or damaged: start afresh.
  }
  return { bytes: typeof saved.bytes === 'string' ? saved.bytes : '', unit: saved.unit === 'kb' ? 'kb' : 'mb' };
}

/** No file is asked to be smaller than this: an empty page takes about as much. */
const LEAST_BYTES = 1000;

type State =
  | { step: 'choose'; failure?: 'word' | 'xfa' | 'no-pages' | 'invalid' | 'missing' | 'browser' | FileFailure }
  | { step: 'opening' }
  | { step: 'password'; file: File; wrong: boolean }
  | { step: 'ready'; opened: Opened };

interface Result {
  /** The file and the limit that this is the outcome for. */
  opened: Opened;
  limit: number;
  /** Null if the work failed. */
  outcome: Outcome | null;
  /** It failed because the browser does not let the page read what it draws. */
  refused?: boolean;
}

export default function PdfCompressTool({ initialFile }: ToolProps) {
  const t = useMessages(messages);
  const otherReasons = useOtherReasons();
  const lang = useLang();
  const [form, setForm] = useState(savedForm);
  const [state, setState] = useState<State>(initialFile ? { step: 'opening' } : { step: 'choose' });
  const [request, setRequest] = useState<{ file: File; password: string } | null>(initialFile && { file: initialFile, password: '' });
  const [result, setResult] = useState<Result | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();

  const change = (part: Partial<Form>) => {
    const next = { ...form, ...part };
    setForm(next);
    storage.set('form', JSON.stringify(next));
  };

  // ------------------------------------------------------------------- file

  useEffect(() => {
    if (!request) return;
    const leaving = new AbortController();
    // The file before it is let go of at once, with what was made of it: this is the one that is wanted now.
    setState({ step: 'opening' });
    setResult(null);
    // Ahead of time, so that the work does not wait for it. If this fails, the work asks again.
    loadEngine().catch(() => {});
    check(request.file, request.password, leaving.signal).then(
      (opened) => leaving.signal.aborted || setState({ step: 'ready', opened }),
      (error: unknown) => {
        if (leaving.signal.aborted) return;
        const reason = whyNotOpened(error);
        if (reason === 'password' || reason === 'wrong-password') {
          setState({ step: 'password', file: request.file, wrong: reason === 'wrong-password' });
        } else {
          console.error(error);
          setState({ step: 'choose', failure: reason });
        }
      },
    );
    return () => leaving.abort();
  }, [request]);

  const reset = () => {
    setRequest(null);
    setState({ step: 'choose' });
  };
  const choose = (file: File) => setRequest({ file, password: '' });

  // ------------------------------------------------------------------- work

  const opened = state.step === 'ready' ? state.opened : null;
  // Another file simply takes the place of this one. What the person has typed is the limit, and that stays.
  const { over, take } = usePageFiles(opened && (([file]) => choose(file!)), { atMost: 1 });
  // A unit typed with the number is the one that counts, and the list shows it.
  const { number, unit = form.unit } = splitUnit(form.bytes, 'kb', 'mb');
  const bytes = parseLimit(number, lang);
  const typed = typeof bytes === 'number' ? Math.max(LEAST_BYTES, Math.round(bytes * UNITS[unit])) : bytes;
  // Typing 1500 passes through 1, 15 and 150, and none of those should start any work.
  const limit = useSettled(typed, 500);
  const size = opened?.file.size ?? 0;
  /** The size to get the file under. Null while there is nothing to do: no limit yet, or a file that is within it as it is. */
  const goal = opened && typeof limit === 'number' && size > limit ? limit : null;
  const done = result && result.opened === opened && result.limit === goal ? result : null;
  // What is made is not made again, however often React sets the effect up anew.
  const due = goal !== null && !done;

  // One run at a time: a run given up halfway holds its memory until it notices, and the next waits for that.
  const queue = useRef(Promise.resolve());
  useEffect(() => {
    if (!opened || goal === null || !due) return;
    // Given up when the limit changes or another file comes before it is ready.
    const stop = new AbortController();
    const { file, password } = opened;
    setProgress(null);
    // What was made for another limit is not kept while this one is worked on.
    setResult(null);
    const work = queue.current.then(async () => {
      stop.signal.throwIfAborted();
      const { compress, load } = await untilHere(loadEngine, stop.signal);
      const doc = await load(new Uint8Array(await file.arrayBuffer()), password);
      return compress(doc, file.size, { limit: goal, recode, signal: stop.signal, onProgress: (now) => stop.signal.aborted || setProgress(now) });
    }).then(async (outcome) => {
      // By now the document is let go of, which leaves the room to open the new one.
      if (outcome.bytes) await confirmPages(outcome.bytes, opened, stop.signal);
      return outcome;
    });
    queue.current = work.then(() => {}, () => {});
    work.then(
      (outcome) => stop.signal.aborted || setResult({ opened, limit: goal, outcome }),
      (error: unknown) => {
        if (stop.signal.aborted) return;
        console.error(error);
        setResult({ opened, limit: goal, outcome: null, refused: error instanceof ReadBackError });
      },
    );
    return () => stop.abort();
  }, [opened, goal, due]);

  // ----------------------------------------------------------------- render

  if (!opened) {
    return (
      <main className={css.start}>
        <Dropzone accept={ACCEPT} title={state.step === 'opening' ? t.opening : t.dropTitle} action={t.choose} onFile={choose}>
          <p className={css.muted}>{t.local}</p>
          {state.step === 'choose' && state.failure && <p className="error" role="alert">{{ ...t.failures, ...otherReasons }[state.failure]}</p>}
        </Dropzone>
        {state.step === 'password' && (
          <PasswordDialog
            file={state.file} wrong={state.wrong} onCancel={reset}
            onPassword={(password) => setRequest({ file: state.file, password })}
          />
        )}
        <MissingNotice />
      </main>
    );
  }

  const made = done?.outcome?.bytes ?? null;
  const { name } = opened.file;
  // Somebody who has typed "1 5" may be on the way to 1 500. So this is said once the typing stops, and taken back at once.
  const unreadable = limit === 'unreadable' && typed === 'unreadable';
  return (
    <main className={css.tool} data-over={over || undefined}>
      <div className={css.toolbar}>
        <div className={css.field}>
          <label id={`${id}-label`} htmlFor={`${id}-limit`}>{t.limit}</label>
          <input
            id={`${id}-limit`} type="text" inputMode="decimal" autoComplete="off" size={6} autoFocus={form.bytes === ''}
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
          <button type="button" className="btn" onClick={() => input.current!.click()}>{t.other}</button>
          <Button
            className="btn btn-primary" off={!made || limit !== typed}
            onClick={() => downloadBytes(made!, newFileName(name, '-small.pdf'), 'application/pdf')}
          >
            {t.download}
          </Button>
        </div>
      </div>

      <section className={css.card}>
        <p className={css.name} title={name}><bdi>{name}</bdi></p>
        <p className={css.facts}>
          <span>{formatBytes(size, lang)}</span>
          <span>{t.pages(opened.pages)}</span>
        </p>
        {typeof limit !== 'number' ? (
          <p className={css.muted}>{t.askLimit}</p>
        ) : goal === null ? (
          <p role="status">{t.already}</p>
        ) : !done ? (
          <div className={css.working} role="status">
            <p className={css.muted}>{progress ? t.progress(progress.attempt, progress.picture, progress.pictures) : t.working}</p>
            <progress max={progress?.pictures ?? 1} value={progress ? progress.picture - 1 : undefined} />
          </div>
        ) : done.refused ? (
          <ReadBackNotice onRetry={() => setResult(null)} />
        ) : !done.outcome ? (
          <p className="error" role="alert">{t.failed}</p>
        ) : (
          <Verdict outcome={done.outcome} size={size} limit={done.limit} />
        )}
      </section>

      <div className={css.messages}>
        {made && done?.outcome?.leftOut && <p className="notice" role="status">{t.privateCopy}</p>}
        {made && opened.digitallySigned && <p className="notice">{t.digitallySigned}</p>}
        {made && opened.password && <p className="notice">{t.unlocked}</p>}
        <p className={css.muted}>{t.kept}</p>
      </div>
      <input
        ref={input} type="file" hidden accept={ACCEPT.join(',')}
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = '';
          take(files);
        }}
      />
      <MissingNotice />
    </main>
  );
}

/** What came of it: how small the file got, and if that is not small enough, why. */
function Verdict({ outcome, size, limit }: { outcome: Outcome; size: number; limit: number }) {
  const t = useMessages(messages);
  const lang = useLang();
  const after = outcome.bytes?.length ?? size;
  // Text, fonts and drawings alone may take more than the limit. Otherwise the pictures have given all they can, or all that
  // the browser managed, or some of them were not whole to begin with.
  const why = outcome.rest > limit ? t.rest(formatBytes(Math.min(outcome.rest, after), lang))
    : outcome.failed > 0 ? t.gaveUp
    : outcome.broken > 0 ? t.broken(outcome.broken)
    : t.floor;
  // A copy that was left out is a loss as well, and is spoken of below.
  const how = outcome.recoded > 0 ? t.recoded(outcome.recoded) : !outcome.leftOut && t.lossless;
  return (
    <>
      {outcome.bytes && (
        <p className={css.result} role="status">
          <Icon name="becomes" />
          <strong>{formatBytes(after, lang)}</strong>
          <span dir="ltr" className={css.shrank}>{formatChange(after / size - 1, lang)}</span>
        </p>
      )}
      {after <= limit ? (
        how && <p className={css.muted}>{how}</p>
      ) : (
        <p className="notice" role="status">{outcome.bytes ? t.short(formatBytes(limit, lang)) : t.cannot} {why}</p>
      )}
    </>
  );
}
