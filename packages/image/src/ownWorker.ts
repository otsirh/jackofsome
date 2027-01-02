import { wholeBlob } from '@jackofsome/kit';

/** How long pictures wait for a worker to start. In some browsers an extension puts one in its place that never answers. */
const PATIENCE = 2000;

/** Tells the worker something about one picture, and gives what it says to that. Null if it has broken down. */
export type Tell<Answer> = (order: object, transfer?: Transferable[]) => Promise<Answer | null>;

/**
 * A worker for what would hold the page up. `run` goes there as text, so it can use nothing from outside. It starts with the
 * first picture, and gets none before `works` has found that it does what it should. Every call is for another picture, and
 * gives null if there is no such worker, or not yet.
 */
export function ownWorker<Answer>(run: () => void, works: (tell: Tell<Answer>) => Promise<boolean>): () => Promise<Tell<Answer> | null> {
  /** The worker, once it has shown that it works. */
  let proven: Worker | null = null;
  let isBroken = false;
  /** Over when it has shown that, or cannot, or has taken too long. */
  let started: Promise<unknown> | undefined;
  let lastId = 0;
  const waiting = new Map<number, (answer: Answer | null) => void>();

  /** Every answer says by its number which picture it is about. */
  const about = (worker: Worker, id = ++lastId): Tell<Answer> => async (order, transfer = []) => {
    if (isBroken) return null;
    const answer = new Promise<Answer | null>((resolve) => waiting.set(id, resolve));
    try {
      worker.postMessage({ id, ...order }, transfer);
      return await answer;
    } finally {
      waiting.delete(id);
    }
  };

  async function start(): Promise<void> {
    // From a script made in the page, so it is under the page's policy, and there is no file that might not arrive.
    const script = await wholeBlob([`(${run})()`], 'text/javascript');
    const worker = new Worker(URL.createObjectURL(script), { type: 'module' });
    const end = () => {
      isBroken = true;
      proven = null;
      worker.terminate();
      for (const answer of waiting.values()) answer(null);
    };
    worker.onmessage = ({ data }: MessageEvent<Answer & { id: number }>) => waiting.get(data.id)?.(data);
    worker.onerror = end;
    // If this takes too long, the pictures after that still find the worker there.
    const proof = works(about(worker)).then((isWorking) => {
      if (!isWorking) end();
      else if (!isBroken) proven = worker;
    });
    await Promise.race([proof, new Promise((resolve) => setTimeout(resolve, PATIENCE))]);
  }

  return async () => {
    await (started ??= start().catch(() => {}));
    return proven && about(proven);
  };
}
