import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { lyingOn, tellValues } from './lying.ts';
import type { OpenDocument } from './open.ts';
import { AnnotationMode, OPS } from './pdfjs.ts';

/**
 * What pdf.js writes to the console of its worker when it leaves something out of a page. It draws the rest as if that had
 * never been there, and tells nobody else. Not among these is what it puts right, or draws in some other way: it says that
 * of many a sound file too. If a new version of pdf.js has other words for one of them, `whole.test.ts` fails.
 */
export const WORDS = [
  // A stream that cannot be unpacked, or only up to where it is damaged.
  'Invalid stream: ', 'in flate stream', '" is not supported', 'is missing a cipher transform',
  // A command that makes no sense, up to all that come after it.
  'Unknown command ', 'Skipping command ', 'ignoring operator: ', 'ignoring errors during ', 'Unterminated string', 'Unterminated hex string',
  'getHexString - ignoring ',
  // A part of the page, a picture or another drawing in it, a pattern, a colour.
  'getContentStream - ignoring ', 'getOperatorList - ignoring XObject: ', 'getTextContent - ignoring XObject: ', 'Image dimensions are missing',
  'Unable to decode image ', 'Unable to decode inline image: ', 'without finding a valid EI marker', 'ignoring the rest of the image data',
  'handleTilingType - ignoring ', 'getOperatorList - ignoring Shading: ', 'parseShading - ignoring ', '_handleColorSpace - ignoring ',
  // Fields and notes.
  'ignoring annotation data ', 'getAnnotationsData - ignoring ', 'createGlobals: ', '_parsedAnnotations: ',
  // A font, or letters of it. If its file cannot be read, another font stands in for it, and the text may come out as nonsense.
  // If there is nothing in that file, the PDF leaves the font to the reader, as one without a file does.
  'font file: "(?!FormatError: FontFile )', 'loadFont - ', 'ensureStateFont: ', 'Type3 font resource ', 'Failed to parse font ',
  'Failed to compile font ', 'Unable to recover "Length1"', 'buildFontPaths - ignoring ', 'Charstring exceeds ', 'Missing subrsIndex ',
  'Out of bounds subrIndex ', 'Not enough parameters for ', 'Glyph index is not in fd select', 'Invalid fd index ',
];

/** Or an error, with nothing said about where it comes from: the file of a font, or colours that run into one another. */
export const LOST = new RegExp(`^Warning: [A-Za-z]*(?:Error|Exception): |${WORDS.join('|')}`);

/** What is heard from a worker: that something was left out, and that it begins with what a page draws. */
type Heard = 'loss' | 'beginning';

/** Goes on writing that down. The worker says the first itself only of what it gives up altogether, and `{ lost: true }` of the rest. */
export function listen(port: Pick<Worker, 'addEventListener'>, signal?: AbortSignal): Heard[] {
  const heard: Heard[] = [];
  port.addEventListener('message', ({ data }: MessageEvent<object>) => {
    if ('lost' in data || 'reason' in data) heard.push('loss');
    if ('action' in data && data.action === 'StartRenderPage') heard.push('beginning');
  }, { signal });
  return heard;
}

type Copy = Pick<OpenDocument, 'doc' | 'heard' | 'close'>;

/** For every open document, by what each of its pages knows it by, how to find out whether a page of it is read whole. */
const files = new WeakMap<object, (page: number, annotationMode: number) => Promise<boolean>>();

/** Whether pdf.js leaves nothing out of a page. To be asked once it has read the page. */
export async function isReadWhole(page: PDFPageProxy, annotationMode: number = AnnotationMode.ENABLE): Promise<boolean> {
  return (await files.get(page._transport.loadingTask)?.(page.pageNumber, annotationMode)) ?? true;
}

/**
 * Makes ready what `isReadWhole` goes by. `reopen` opens the same document once more, and gives that up with the signal. What
 * is returned is to be called when the document is closed.
 *
 * Nearly always nothing is left out, and then this takes no time. If something is, pdf.js does not say of which page: it reads
 * several at the same time. So from then on each page that is asked about is read again, on its own, in another copy. And as
 * it says only once that it cannot read a font, for example, a copy serves up to the first page that is not whole.
 */
export function watch({ doc, heard }: Pick<OpenDocument, 'doc' | 'heard'>, reopen: (givenUp: AbortSignal) => Promise<Copy>): () => void {
  const answers = new Map<string, Promise<boolean>>();
  let last: Promise<unknown> = Promise.resolve();
  let fresh: Promise<Copy> | null = null;
  const closing = new AbortController();
  const letGo = () => {
    fresh?.then(({ close }) => close(), () => {});
    fresh = null;
  };

  const readAlone = async (number: number, annotationMode: number): Promise<boolean> => {
    if (closing.signal.aborted) return false;
    let isWhole = false;
    try {
      const { doc, heard } = await (fresh ??= reopen(closing.signal));
      isWhole = await readsAll(await doc.getPage(number), annotationMode, heard);
    } catch {
      // It cannot be read at all. Whoever wanted to draw it has the reason.
    }
    if (!isWhole) letGo();
    return isWhole;
  };

  files.set(doc.loadingTask, async (number, annotationMode) => {
    if (!heard.includes('loss')) return true;
    const key = `${number} ${annotationMode}`;
    if (!answers.has(key)) {
      const answer = last.then(() => readAlone(number, annotationMode));
      answers.set(key, answer);
      last = answer;
    }
    return answers.get(key)!;
  });
  return () => {
    closing.abort();
    letGo();
  };
}

/** Has pdf.js read all that a page is drawn from, while nothing else is read. Whether nothing of that was left out. */
async function readsAll(page: PDFPageProxy, annotationMode: number, heard: Heard[]): Promise<boolean> {
  const from = heard.length;
  const notes = await lyingOn(page);
  await page.getTextContent();
  // What stands ready for a page may be meant for others, and pdf.js looks through all of it before it begins. So what it says
  // up to there counts only here, where it goes through what the page itself draws.
  const isTextWhole = !heard.includes('loss', from);
  const { fnArray, argsArray } = await page.getOperatorList({ annotationMode: tellValues(page, notes, annotationMode) });
  // Pictures can still be on their way when all else is here.
  const awaited = new Set(fnArray.flatMap((step, index) => (step === OPS.dependency ? (argsArray[index] as string[]) : [])));
  await Promise.all([...awaited].map((id) => new Promise((resolve) => void placeOf(page, id).get(id, resolve))));
  page.cleanup();
  return isTextWhole && !heard.includes('loss', heard.lastIndexOf('beginning'));
}

/** Where a page has the pictures and the fonts that it is drawn with. Some it shares with the other pages. */
export const placeOf = (page: PDFPageProxy, id: string) => (id.startsWith('g_') ? page.commonObjs : page.objs);
