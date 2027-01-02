import { afterAwake } from '@jackofsome/kit';

/** Opens something once more. `instead` is open, and not needed any more: it is to be closed. Given up with the signal. */
type Again<T> = (givenUp: AbortSignal, instead?: Promise<T>) => Promise<T>;

/** Something that is open only now and then, and always can be. */
export interface Kept<T> {
  /** Has `work` done with it. It is opened again for that if it has to be, and stays open until the work is over. */
  use: <R>(work: (opened: T) => Promise<R>, givenUp: AbortSignal) => Promise<R>;
  /** Closes it for good, together with all the others: whoever still waits for one of them is leaving too. */
  close: () => void;
}

interface Entry<T> {
  again: Again<T>;
  /** Null while it is closed. */
  opening: Promise<T> | null;
  /** Calls off that it is opened. */
  closing: AbortController;
  /** How many are at work with it. */
  users: number;
  /** It has been at work for so long that it does not count any more. */
  isStuck: boolean;
}

/** After so many seconds in which none of those at work was done, the others do not go on waiting for all of them. */
const PATIENCE = 5;

/**
 * Keeps no more than `most` documents open at a time. If another one is needed, the one that nobody has needed for longest is
 * closed for it. One that somebody is at work with is never closed, so whatever has begun is not done twice. While that is so
 * with all of them, whoever needs another one waits for the next to be done.
 */
export class FewOpen<T extends { close: () => void }> {
  /** Those that are open, or about to be, the one that was needed last at the end. */
  private readonly open = new Set<Entry<T>>();
  /** Those who wait for one that is not open, each behind those who came before. */
  private readonly waiting = new Set<{ entry: Entry<T>; begin: () => void }>();
  private stopCounting: (() => void) | null = null;

  constructor(private readonly most: number) {}

  /** Takes in one that has just been opened. */
  add(opened: T, again: Again<T>): Kept<T> {
    const entry: Entry<T> = { again, opening: Promise.resolve(opened), closing: new AbortController(), users: 0, isStuck: false };
    // It stays, also if all the others are at work: its first page is about to be drawn.
    this.makeRoom(1);
    this.open.add(entry);
    return { use: (work, givenUp) => this.use(entry, work, givenUp), close: () => this.close(entry) };
  }

  private async use<R>(entry: Entry<T>, work: (opened: T) => Promise<R>, givenUp: AbortSignal): Promise<R> {
    givenUp.throwIfAborted();
    // At once, or it could be closed for somebody who asks for another one in the same moment.
    if (entry.opening) this.take(entry);
    else await this.turn(entry, givenUp);
    try {
      const opened = await entry.opening;
      givenUp.throwIfAborted();
      return await work(opened!);
    } finally {
      entry.users--;
      entry.isStuck &&= entry.users > 0;
      this.stopCounting?.();
      this.stopCounting = null;
      this.makeRoom(0);
      this.goOn();
    }
  }

  /** One more is at work with it, and nobody has needed another one later. */
  private take(entry: Entry<T>): void {
    entry.users++;
    this.open.delete(entry);
    this.open.add(entry);
  }

  /** Waits for a place for it, and takes it. */
  private turn(entry: Entry<T>, givenUp: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      const leave = () => {
        this.waiting.delete(waiter);
        reject(givenUp.reason as Error);
      };
      const begin = () => {
        this.waiting.delete(waiter);
        givenUp.removeEventListener('abort', leave);
        this.take(entry);
        resolve();
      };
      const waiter = { entry, begin };
      this.waiting.add(waiter);
      givenUp.addEventListener('abort', leave);
      // Many pages come near the screen in the same moment. By then all those that need what is open have taken it.
      queueMicrotask(() => this.goOn());
    });
  }

  /** Has all of those begin for whom there is a place. */
  private goOn(): void {
    for (const { entry, begin } of this.waiting) {
      // The one before may have needed the same.
      if (!entry.opening) {
        const isFull = this.isFull();
        const idle = isFull ? this.idle() : undefined;
        if (isFull && !idle) continue;
        this.reopen(entry, idle);
      }
      begin();
    }
    if (this.waiting.size === 0) return;
    // A page that lacks a file of the site waits until there is a connection, and some take long to draw.
    this.stopCounting ??= afterAwake(PATIENCE, () => {
      this.stopCounting = null;
      const longest = [...this.open].find(({ users, isStuck }) => users > 0 && !isStuck);
      if (longest) longest.isStuck = true;
      this.goOn();
    });
  }

  /** Opens it, in the place of another one if there is no room beside it. */
  private reopen(entry: Entry<T>, instead?: Entry<T>): void {
    entry.closing = new AbortController();
    const opening = (entry.opening = entry.again(entry.closing.signal, instead?.opening ?? undefined));
    if (instead) {
      this.open.delete(instead);
      instead.opening = null;
    }
    this.open.add(entry);
    // Whoever needs it next has it tried once more.
    opening.catch(() => entry.opening === opening && this.close(entry));
  }

  private isFull(more = 1): boolean {
    return [...this.open].filter(({ isStuck }) => !isStuck).length + more > this.most;
  }

  /** The one that nobody has needed for longest. */
  private idle(): Entry<T> | undefined {
    return [...this.open].find(({ users }) => users === 0);
  }

  /** Closes as many as it takes for so many more to be open, as far as nobody is at work with them. */
  private makeRoom(more: number): void {
    for (let idle = this.idle(); idle && this.isFull(more); idle = this.idle()) this.close(idle);
  }

  private close(entry: Entry<T>): void {
    if (!this.open.delete(entry)) return;
    entry.closing.abort();
    entry.opening!.then((opened) => opened.close(), () => {});
    entry.opening = null;
  }
}
