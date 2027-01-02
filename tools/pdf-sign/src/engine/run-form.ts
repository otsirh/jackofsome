import { afterAwake, loadOnce, toolAssetUrl, underPagePolicy } from '@jackofsome/kit';
import { siteFile } from '@jackofsome/pdf';
import type { Answer, Question, ScriptedForm, ScriptField } from './form-scripts.ts';
import type { Order, Reply } from './form-scripts.worker.ts';
import workerUrl from './form-scripts.worker.ts?worker&url';
import type { OpenedPdf } from './open.ts';
import { isApart } from './read.ts';

/** For how many seconds a form may think about one thing. Most need a few thousandths of one. */
const PATIENCE = 5;

/** A form whose scripts run. */
export interface RunningForm {
  /** What they have done by themselves when it was opened. */
  opened: Answer;
  /** Tells what comes of something that was filled in. One thing at a time. If it fails, this form is not to be asked again. */
  ask: (question: Question) => Promise<Answer>;
  close: () => void;
}

/** The form thinks for too long, or for ever. */
export class NoAnswerError extends Error {}

/**
 * All that it takes to run scripts, for when a form has some. The worker and the engine in it fetch their scripts by themselves,
 * and find them in what the browser has kept.
 */
export const loadEngine = loadOnce(async (_: void): Promise<{ programs: string; program: ArrayBuffer }> => {
  const programs = toolAssetUrl('pdf', 'wasm/');
  const files = [`${programs}quickjs-eval.wasm`, `${programs}quickjs-eval.js`, new URL(workerUrl, document.baseURI).href];
  const [program] = await Promise.all(files.map(siteFile));
  return { programs, program: program! };
});

/** Opens the form in a worker of its own. What a stranger has written there can stop nothing else. */
export async function startForm(pdf: OpenedPdf, lang: string): Promise<RunningForm> {
  const [form, { programs, program }] = await Promise.all([describe(pdf, lang), loadEngine()]);
  const worker = new Worker(underPagePolicy(workerUrl), { type: 'module' });
  let stop = () => {};
  const ask = (order: Order) => new Promise<Answer>((resolve, reject) => {
    const fail = (error: Error) => {
      close();
      reject(error);
    };
    stop = afterAwake(PATIENCE, () => fail(new NoAnswerError('The scripts of the form take too long')));
    worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      if ('error' in data) return fail(new Error(data.error));
      stop();
      resolve(data.answer);
    };
    worker.onerror = (event) => fail(new Error(event.message || 'The worker for the scripts of the form broke'));
    worker.postMessage(order);
  });
  const close = () => {
    stop();
    worker.terminate();
  };
  return { opened: await ask({ form, programs, program }), ask: (question) => ask({ question }), close };
}

/**
 * What the scripts have to know of the form. Of two fields with the same name, as in two copies of a form, they know the first:
 * they ask for a field by its name, and would take both for one.
 */
export async function describe({ doc, fileName, widgets, aside }: OpenedPdf, lang: string): Promise<ScriptedForm> {
  const [fields, order, scripts] = await Promise.all([doc.getFieldObjects(), doc.getCalculationOrderIds(), doc.getJSActions()]);
  const others = new Set([...widgets, ...aside].filter(({ field }) => isApart(field)).map(({ id }) => id));
  return {
    fields: new Map([...(fields ?? []) as Map<string, ScriptField[]>].map(([name, places]) => {
      // One place that is marked is enough for all of them, as on the page (`readPage()`). A script could put what it reads anywhere.
      const password = places.some((place) => place.password);
      return [name, places.filter(({ id }) => !others.has(id)).map((place) => ({ ...place, password }))];
    })),
    order: order ?? [], scripts: scripts ?? new Map(), fileName, pageCount: doc.numPages, lang,
  };
}
