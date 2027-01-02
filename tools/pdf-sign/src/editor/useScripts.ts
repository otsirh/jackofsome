import { keepAsking, say, useLang, useSlow, type useHistory } from '@jackofsome/kit';
import { useEffect, useEffectEvent, useReducer, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import type { Answer } from '../engine/form-scripts.ts';
import type { OpenedPdf } from '../engine/open.ts';
import { loadEngine, NoAnswerError, startForm, type RunningForm } from '../engine/run-form.ts';
import type { FieldValues } from '../engine/types.ts';
import { few, newTotals, questionOf, withAnswer, type Form } from './answer.ts';
import type { Entry, Work } from './entry.ts';

const BLANK: Work = { items: [], changes: {} };
/** So long after somebody has left a field, in milliseconds, a screen reader has begun with the name of the next one. The form is faster. */
const NAMED = 500;

/** The history and the entry that goes on have to mean the same state by the same object. */
function remember(change: (work: Work) => Work): (work: Work) => Work {
  const known = new Map<Work, Work>();
  return (work) => {
    const next = known.get(work) ?? change(work);
    known.set(work, next);
    return next;
  };
}

/**
 * Has the scripts of a form run. Every step in which something was filled in is a question to them, one after the other, and what
 * comes of it becomes a part of that step: for Undo it is one. `isWanted` says that somebody waits for all of the answers.
 */
export function useScripts(
  pdf: OpenedPdf, form: Form, history: ReturnType<typeof useHistory<Work>>, entry: RefObject<Entry | null>, isWanted: boolean,
) {
  const lang = useLang();
  const [state, setState] = useState<RunningForm | 'none' | 'coming' | 'off'>(pdf.hasScripts ? 'coming' : 'none');
  const [asked, setAsked] = useState<Work | null>(null);
  /** What the form has filled in by itself when it was opened. That is nobody's work. */
  const [begun, setBegun] = useState<FieldValues>({});
  /** The fields that nobody can write into and that are no totals, as soon as a script has put something there. */
  const [written, setWritten] = useState<ReadonlySet<string>>(new Set());
  const [, look] = useReducer((times: number) => times + 1, 0);
  // Something that has begun to arrive can stop on the way, and no browser calls that a failure.
  const isLate = useSlow(state === 'coming');
  const isOff = state === 'off' || isLate;

  const take = (change: (work: Work) => Work, from: Work) => {
    const news = pdf.aside.filter(({ field, isTotal }) => !isTotal && change(from).changes[field] !== undefined);
    if (news.some(({ field }) => !written.has(field))) setWritten(new Set([...written, ...news.map(({ field }) => field)]));
    // What somebody is typing now has begun after that.
    if (entry.current) {
      const { from, now, full } = entry.current;
      entry.current = { ...entry.current, from: change(from), now: change(now), full: change(full) };
    }
  };
  const begin = useEffectEvent((running: RunningForm) => {
    const opened = remember((work) => withAnswer(form, work, BLANK, running.opened));
    // At once, so that nothing can be typed into a state that is no longer there.
    flushSync(() => {
      if (running.opened.said.size > 0) {
        take(opened, BLANK);
        history.rebase(opened);
        setBegun(opened(BLANK).changes);
      }
      setState(running);
    });
  });
  const hear = useEffectEvent((asked: Work, answer: Answer) => {
    const later = remember((work) => withAnswer(form, work, asked, answer));
    const { past, present, future } = history;
    flushSync(() => {
      // Somebody may have taken the step back and done something else.
      if ([...past, present, ...future].includes(asked)) {
        take(later, asked);
        history.amend(asked, later);
      }
      setAsked(null);
    });
    if (![...past, present].includes(asked)) return;
    const totals = few(newTotals(form, present, later(present)));
    // It finishes the name first, and is silent as soon as somebody writes.
    setTimeout(() => say(totals), NAMED);
  });
  const giveUp = (error: unknown) => {
    // What a stranger has written into a form is no mistake of ours.
    if (!(error instanceof NoAnswerError)) console.error(error);
    setState('off');
    setAsked(null);
  };

  useEffect(() => {
    if (!pdf.hasScripts) return;
    let isGone = false;
    let running: RunningForm | undefined;
    const load = () => loadEngine().catch((error: unknown) => {
      if (!isGone) setState('off');
      throw error;
    });
    const stop = keepAsking(load, () => {
      startForm(pdf, lang).then((started) => {
        running = started;
        if (isGone) running.close();
        else begin(running);
      }).catch((error: unknown) => isGone || giveUp(error));
    });
    return () => {
      isGone = true;
      stop();
      running?.close();
    };
  }, [pdf]);

  const due = [...history.past, history.present].filter((work) => work.due);
  // After every change, and whenever a field is left.
  useEffect(() => {
    // Whoever asks for the file is done with the field, also if it is still open.
    if (isWanted) entry.current = null;
    if (typeof state === 'string' || asked) return;
    const next = due.find((work) => work !== entry.current?.now);
    if (!next) return;
    setAsked(next);
    state.ask(questionOf(form, next)).then((answer) => hear(next, answer)).catch(giveUp);
  });

  /** To be called when a field is left. In a large form it takes a while to draw it all, so only if there is something to ask. */
  const check = () => {
    if (due.length > 0) look();
  };
  return { begun, written, isOff, isSettled: state === 'none' || isOff || due.length === 0, check };
}
