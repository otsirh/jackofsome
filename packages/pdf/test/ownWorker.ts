import { readFileSync } from 'node:fs';
import { BEHIND } from '../src/behind.ts';

// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself. Here it is the very file
// that the site has, and with the same behind it: only the same script can reach what that changes.
const PDFJS = `${process.cwd()}/node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs`;
const { addEventListener } = globalThis as Partial<typeof globalThis>;
type Hear = (message: { data: unknown }) => void;
const hearing: Hear[] = [];
globalThis.addEventListener = ((_: string, hear: Hear) => void hearing.push(hear)) as typeof globalThis.addEventListener;
// The last line is the name that an error in it has. It would have all of the script otherwise.
const script = `${readFileSync(PDFJS, 'utf8')}\n${BEHIND}\n//# sourceURL=worker.js`;
await import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(script).toString('base64')}`);
if (addEventListener) globalThis.addEventListener = addEventListener;
else Reflect.deleteProperty(globalThis, 'addEventListener');
// See `onlyOwnWorker.ts`.
(globalThis as unknown as { pdfjsWorker: { isOwn?: boolean } }).pdfjsWorker.isOwn = true;

/** What the page says to its worker: in which language the site is. */
export const tell = (data: { lang: string }): void => hearing.forEach((hear) => hear({ data }));
