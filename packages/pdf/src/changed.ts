import { openPlainly, type OpenDocument } from './open.ts';
import { shownIn, TOLD_APART, type Look } from './shown.ts';
import { withSwatches } from './swatches.ts';
import { load } from './write.ts';

type Readable = Pick<OpenDocument, 'bytes' | 'password'>;

/** Of a file with more bytes than this, a browser may have no room for two copies more at the same time. */
const LARGE = 32 * 1024 * 1024;

/**
 * Which of these pages (zero-based) show something else in a new file than in the one that it was made of, where each of them
 * has the same place. Nothing that this goes by comes from the making of the file: both are read once more, as pdf.js
 * shows them. All is given up with the signal. `look` sees the commands that the new file draws each of them with.
 */
export async function changedPages(original: Readable, made: Uint8Array, pages: number[], givenUp?: AbortSignal, look?: Look): Promise<number[]> {
  const copy = { bytes: made, password: null };
  let changed = pages;
  // With swatches first, because that takes far less time. In a damaged file they may differ where the pictures do not.
  for (const areSwatches of [true, false]) {
    if (changed.length === 0) break;
    // At the same time both take little more than half as long.
    const first = shownOn(original, changed, areSwatches, givenUp);
    if (!areSwatches || original.bytes.length > LARGE) await first;
    const [before, after] = await Promise.all([first, shownOn(copy, changed, areSwatches, givenUp, look)]);
    changed = changed.filter((page) => before.get(page) !== after.get(page));
  }
  return changed;
}

/** What each of these pages shows, with swatches in place of the large pictures or with the pictures themselves. */
async function shownOn({ bytes, password }: Readable, pages: number[], areSwatches: boolean, givenUp?: AbortSignal, look?: Look): Promise<Map<number, string | null>> {
  const { doc, close } = await openPlainly(areSwatches ? withSwatches(bytes, await load(bytes, password, { givenUp })) : bytes.slice(), password, TOLD_APART, givenUp);
  try {
    const shownOnPage = await shownIn(doc, look);
    const shown = new Map<number, string | null>();
    for (const page of pages) {
      givenUp?.throwIfAborted();
      shown.set(page, await shownOnPage(page));
    }
    return shown;
  } finally {
    close();
  }
}
