import { keepWhole, wholeBlob } from './blobs.ts';
import { breathe } from './breathe.ts';
import { crc32 } from './crc32.ts';
import { orHalf } from './half.ts';
import type { Lang } from './i18n.ts';
import { isInsideApp } from './insideApp.ts';
import { FileError, readBytes } from './reading.ts';
import { closeNoRoom, openSheet, remindOfNotice, sayNoRoom, share } from './shareSheet.ts';

/** Where the person wants a finished file: with the other files of the device, or in the share sheet of the system, to send it on. */
export type Way = 'download' | 'share';

/**
 * The file of these parts, to be handed over by `downloadBlob()`. Null if the browser has no room for one. Then the shell says so,
 * and there is nothing that could be said of a new file.
 */
export async function finishedFile(parts: (Uint8Array | string)[], type: string): Promise<Blob | null> {
  closeNoRoom();
  try {
    return await wholeBlob(parts as (Uint8Array<ArrayBuffer> | string)[], type);
  } catch (error) {
    console.error(error);
    sayNoRoom();
    return null;
  }
}

/**
 * Whether nothing has come of a file because the browser has no room for one, be it the file itself or a picture on the way to it.
 * Then the shell says so, and a tool has nothing better to say.
 */
export function saysNoRoom(error: unknown): boolean {
  const isFull = error instanceof FileError && error.reason === 'noRoom';
  if (isFull) sayNoRoom();
  return isFull;
}

/**
 * Hands a finished file over to the browser, which saves it, or to the share sheet (`way`). In the end it says whether the
 * person has got it: what is saved at once, and what is shared only after a while, or never. Until then the work is in no file.
 *
 * Many people press every button twice, and then wonder which of the two files is the right one. So a file is handed over
 * once, until the person asks for it anew. What has changed is another file, however fast it is asked for.
 *
 * A file with the time in it, as a new PDF or a ZIP has, is never the same twice, and two blobs cannot be compared on the
 * spot. For these `madeFrom` says what the file was made from: an object that stays the same one for as long as the file
 * would be the same, or a text that does.
 *
 * A file that takes a while to be made may have to wait for another press, see `share()`. For such a one `isUpToDate` tells
 * whether the work is still the same by then, see `useUpToDate()`.
 */
export function downloadBlob(
  blob: Blob, fileName: string, madeFrom: unknown = blob, isUpToDate?: () => boolean, way: Way = 'download',
): Promise<boolean> {
  closeNoRoom();
  return once(fileName, way, madeFrom, () => handOver(blob, fileName, way, isUpToDate));
}

/**
 * The same for several files that are shared together, each of them as it is: from an archive nobody gets the pictures to the
 * others on their phone. It throws if the system refuses that, because there are very many of them, or very large ones.
 */
export function shareFiles(files: { name: string; blob: Blob }[], name: string, madeFrom: unknown): Promise<boolean> {
  return once(name, 'share', madeFrom, () => untilTaken(openSheet(files.map(({ name, blob }) => asFile(blob, name)))));
}

const asFile = (blob: Blob, name: string) => new File([blob], name, { type: blob.type });

function once(name: string, way: Way, madeFrom: unknown, give: () => Promise<boolean>): Promise<boolean> {
  if (last?.name === name && last.way === way && isSame(last.madeFrom, madeFrom)) {
    last.at = last.pressed;
    return last.taken;
  }
  const taken = give();
  const now = performance.now();
  const current = (last = { name, way, madeFrom, taken, at: now, pressed: now });
  // Heard here before the tool hears of them. Adding them once more changes nothing.
  for (const type of ['click', 'keydown']) window.addEventListener(type, onPress, true);
  for (const type of ['drop', 'paste', 'change']) window.addEventListener(type, forget, true);
  setTimeout(() => {
    // It may hold on to a whole file.
    if (last === current) forget();
  }, 60_000);
  return taken;
}

/** Whoever has closed the share sheet again may ask for the same anew at once. */
function untilTaken(taken: Promise<boolean>): Promise<boolean> {
  taken.then((isTaken) => isTaken || forget(), forget);
  return taken;
}

/**
 * Inside another app it depends on that app what becomes of a link to a file. In the web view of macOS 27, which has the
 * engine of Safari, nothing comes of it, or the file takes the place of the page, and with it all the work: whatever the
 * link says, and also from inside a frame. So there no link is followed if the browser can share the file.
 */
function handOver(blob: Blob, fileName: string, way: Way, isUpToDate?: () => boolean): Promise<boolean> {
  const isInside = isInsideApp();
  if (isInside || way === 'share') {
    const file = asFile(blob, fileName);
    // On Android a page in an app has nothing to share with.
    if (navigator.canShare?.({ files: [file] })) {
      return untilTaken(share(file, isUpToDate, () => {
        if (isInside) remindOfNotice();
        // A browser saves what it does not share, so nobody is left with nothing.
        else save(blob, fileName);
        return !isInside;
      }));
    }
  }
  save(blob, fileName);
  if (isInside) remindOfNotice();
  return Promise.resolve(!isInside);
}

function save(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(toSave(blob));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  // Not before: Safari reads the blob after click() returns.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  keepWhole(blob, 60_000);
}

/**
 * An iPhone does not save a PDF, whatever the link says, but shows it in place of the page, without the name of the file. A
 * file of no particular type it saves, and asks before it, as it does with pictures and archives. Its name says what it is.
 */
function toSave(blob: Blob): Blob {
  // A Mac with Safari has no touch screen, and saves a PDF like anything else.
  const isPhone = 'GestureEvent' in window && navigator.maxTouchPoints > 0;
  return isPhone && blob.type === 'application/pdf' ? blob.slice(0, blob.size, 'application/octet-stream') : blob;
}

/** The file that was handed over last. Null once it may be asked for anew. */
let last: {
  name: string;
  way: Way;
  madeFrom: unknown;
  /** Whether the person has got it. */
  taken: Promise<boolean>;
  /** When it was handed over, or when it was asked for the last time in a row. */
  at: number;
  /** When the person last pressed anything. */
  pressed: number;
} | null = null;

/**
 * For how many milliseconds a press still belongs to the one before. A mouse has its clicks counted by the browser, which
 * goes by the speed of a double click that the person has set. Keys and fingers nobody counts.
 */
const IN_A_ROW = 1000;

function onPress(event: Event): void {
  if (!last) return;
  const { detail = 0, key, repeat } = event as Partial<MouseEvent & KeyboardEvent>;
  const now = performance.now();
  // Held down, Enter clicks on and on, and nothing about those clicks says so.
  if (repeat && key === 'Enter') last.at = now;
  // The second click of a double click is not a press of its own.
  if (detail < 2 && now - last.at > IN_A_ROW) forget();
  else last.pressed = now;
}

/** What is dropped, pasted or chosen is never a second press, so whatever is asked for after it is asked for anew. */
function forget(): void {
  last = null;
}

/** One and the same thing, or the same bytes written out twice. */
function isSame(one: unknown, other: unknown): boolean {
  if (one === other) return true;
  if (!(one instanceof Uint8Array && other instanceof Uint8Array) || one.length !== other.length) return false;
  // Not with `every()`: in a file of 50 MB that takes a second, and the page stands still meanwhile.
  for (let at = 0; at < one.length; at++) if (one[at] !== other[at]) return false;
  return true;
}

/**
 * Linux and Android take 255 bytes for a name, and a Cyrillic letter is two of them. The rest is for what a browser adds
 * while it saves: ".crdownload", or " (1)" when there is such a file already.
 */
const LONGEST_NAME = 230;

/**
 * Windows keeps these for devices, whatever follows the first dot: a file called "aux.png" can neither be saved there nor
 * be taken out of a ZIP. On Windows Chromium puts the same sign in front of it.
 */
const DEVICE = /^(con|prn|aux|nul|conin\$|conout\$|(com|lpt)[1-9¹²³]) *(\.|$)/i;
/** Direction marks, which can pass "fdp.exe" off as "exe.pdf", and what is no character, such as half an emoji. */
const NOT_IN_NAMES = new RegExp(orHalf(String.raw`\p{Bidi_Control}\p{Noncharacter_Code_Point}`), 'gu');

/**
 * The name for a finished file: that of the file it was made from, with a new ending in place of its extension, such as
 * "-signed.pdf". A browser cuts a name that is too long from its end, which leaves a signed contract called like the one
 * that is not, or it saves nothing and does not say so. So the cut is made here, before the ending, and characters that
 * some system does not take go out.
 */
export function newFileName(oldName: string, ending: string): string {
  const clean = oldName
    // Line breaks, more than anything else. The words around them stay apart.
    .replace(/[\p{Cc}\u2028\u2029]+/gu, ' ')
    .replace(NOT_IN_NAMES, '')
    // Windows takes none of these. Chromium and Firefox put the same sign in their place.
    .replace(/[/\\:*?"<>|]/g, '_');
  // A file whose name starts with a dot is hidden from the person who looks for it.
  const seen = baseName(clean).replace(/^[\s.]*\./, '');
  const name = beginning(DEVICE.test(seen + ending) ? `_${seen}` : seen, LONGEST_NAME - bytesIn(ending));
  const visible = /[^\s\p{Default_Ignorable_Code_Point}\p{Cs}]/u.test(name);
  return `${visible ? name : 'file'}${ending}`;
}

/** As much of the text as fits. An accent is never taken from its letter, nor an emoji apart. */
function beginning(text: string, bytes: number): string {
  if (bytesIn(text) <= bytes) return text;
  // Firefox before version 125 has no Segmenter. An emoji may lose a part there, but no letter its accent.
  const letters = Intl.Segmenter ? Array.from(new Intl.Segmenter().segment(text), ({ segment }) => segment) : text.match(/[^\p{M}\p{Cs}]\p{M}*/gu) ?? [];
  let kept = '';
  let room = bytes;
  for (const letter of letters) {
    room -= bytesIn(letter);
    if (room < 0) break;
    kept += letter;
  }
  return kept.trimEnd();
}

const bytesIn = (text: string) => new TextEncoder().encode(text).length;

/** Names for files that go into one folder: a repeated one gets a number, as a browser's downloads do. */
export function uniqueNames(names: string[]): string[] {
  /** The names given so far, as they are compared, with the last number that went to each. */
  const given = new Map<string, number>();
  return names.map((name) => {
    const extension = /\.[^.]+$/.exec(name)?.[0] ?? '';
    let count = given.get(compared(name)) ?? 1;
    let unique = name;
    while (given.has(compared(unique))) unique = newFileName(name, ` (${++count})${extension}`);
    given.set(compared(name), count).set(compared(unique), 1);
    return unique;
  });
}

/**
 * The same for names that macOS or Windows takes for one: in another case, or with an accent apart from its letter.
 * Small letters first and then capitals, because "ß" and "ẞ" share only the small one, and "ς" and "σ" only the capital.
 */
const compared = (name: string) => name.normalize('NFC').toLowerCase().toUpperCase();

export class NotTextError extends Error {}

/**
 * Reads a text file in UTF-8 or UTF-16, or in the encoding older files of the
 * reader's language come in, such as Windows-1251 for Bulgarian.
 *
 * Every line end comes out as \n, because that is what a text box turns them
 * into: a place in the text is then the same place in the box.
 */
export async function readText(file: File, lang: Lang, { keepLineEnds = false } = {}): Promise<string> {
  const bytes = await readBytes(file).catch(async (error: unknown) => {
    // A film of some gigabytes has no room here either, but what is wrong with it is that it is no text.
    if (error instanceof FileError && error.reason === 'noRoom' && isNoText(await readBytes(file, 2 ** 16))) throw new NotTextError('', { cause: error });
    throw error;
  });
  if (isNoText(bytes)) throw new NotTextError();
  // To read it takes a while if it is large, and before that the page has to have its turn to say so.
  if (bytes.length > SOME) await breathe();
  let decoded;
  try {
    decoded = decode(bytes, lang);
  } catch (error) {
    throw new FileError('noRoom', { cause: error });
  }
  const { text, encoding } = decoded;
  const hasMark = utf16Of(bytes) !== undefined || (encoding === 'UTF-8' && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf);
  const isPlain = encoding === 'UTF-8' && !hasMark && !/[^\0-\x7f]/.test(text);
  let checksum = 0;
  for (let start = 0; start < bytes.length; start += SOME) {
    // All this takes a second with 100 MB, and meanwhile the page can go on.
    if (start > 0) await breathe();
    checksum = crc32(bytes.subarray(start, start + SOME), checksum);
  }
  writings.set(file, { encoding, hasMark, isPlain, checksum });
  return keepLineEnds || !text.includes('\r') ? text : text.replace(/\r\n?/g, '\n');
}

/** Bytes that are summed up at a time. */
const SOME = 10_000_000;

/** How a text is written in its file. The text itself does not show any of this, and yet a program can fail because of it. */
export interface Writing {
  /** What it was read as, by the name that people know. In a file in an old encoding nothing says which one it is, and this is a guess. */
  encoding: string;
  /** Whether the file starts with a byte order mark, which tells programs that it is in Unicode and is no part of the text. */
  hasMark: boolean;
  /** Whether it has nothing but the characters that are the same in all encodings except UTF-16. Then it could be in any of them. */
  isPlain: boolean;
  /** Of all that is in the file. Two that are not the same can still have the same text, such as where a letter is broken. */
  checksum: number;
}

const writings = new WeakMap<Blob, Writing>();
/** Known as soon as `readText()` has read the file. */
export const writingOf = (file: Blob): Writing | undefined => writings.get(file);

/** Which UTF-16 a text is in, by the mark that it starts with. Undefined for one in any other encoding. */
export function utf16Of([first, second]: Uint8Array): 'utf-16le' | 'utf-16be' | undefined {
  if (first === 0xff && second === 0xfe) return 'utf-16le';
  return first === 0xfe && second === 0xff ? 'utf-16be' : undefined;
}

/** Told by all of it, or by its beginning. Only in UTF-16 are there zeros in a text. */
const isNoText = (bytes: Uint8Array) => !utf16Of(bytes) && bytes.includes(0);

/** Fails if the text would be longer than one may be: half a billion characters in Chrome, and twice as many in Firefox. */
function decode(bytes: Uint8Array, lang: Lang): Pick<Writing, 'encoding'> & { text: string } {
  const readAs = (encoding: string, options?: TextDecoderOptions) => {
    const text = new TextDecoder(encoding, options).decode(bytes);
    // Chrome gives back an empty one then, and says nothing of it. Only the mark at the beginning is no part of a text.
    if (text === '' && bytes.length > 3) throw new RangeError('This text is too long');
    return { encoding, text };
  };
  const utf16 = utf16Of(bytes);
  if (utf16) return readAs(utf16.toUpperCase());
  try {
    return readAs('UTF-8', { fatal: true });
  } catch {
    // A file cut off in the middle of a letter, or with a few bad bytes in it, is UTF-8 all the same.
    // Read as UTF-8, text in an old encoding has hardly a letter that comes out whole.
    const inUtf8 = readAs('UTF-8');
    let whole = 0;
    let broken = 0;
    for (const character of inUtf8.text) {
      if (character === '\ufffd') broken++;
      else if (character > '\x7f') whole++;
    }
    return whole > broken ? inUtf8 : readAs(oldEncoding(bytes, lang));
  }
}

/** The encoding that text files had in each language before Unicode, by the name that people know. A browser takes it in capitals too. */
export const OLD_ENCODINGS: Partial<Record<Lang, string>> = {
  bg: 'Windows-1251', ru: 'Windows-1251', uk: 'Windows-1251',
  pl: 'Windows-1250', ro: 'Windows-1250',
  el: 'Windows-1253', tr: 'Windows-1254', ar: 'Windows-1256',
  zh: 'GB18030', ja: 'Shift_JIS', ko: 'EUC-KR',
};

/**
 * Nothing in a file says which old encoding it is in, so the reader's language
 * decides. The languages of Western Europe share one, and their readers get
 * files from elsewhere too. Those are told apart by their letters: accented
 * Latin letters stand alone or in twos among plain ones, while another
 * alphabet, most often Cyrillic, fills whole words.
 */
function oldEncoding(bytes: Uint8Array, lang: Lang): string {
  const own = OLD_ENCODINGS[lang];
  if (own) return own;
  let letters = 0;
  let inWords = 0;
  let run = 0;
  for (let index = 0; index <= bytes.length; index++) {
    if ((bytes[index] ?? 0) >= 0x80) {
      run++;
      continue;
    }
    letters += run;
    if (run >= 3) inWords += run;
    run = 0;
  }
  return inWords * 2 > letters ? 'Windows-1251' : 'Windows-1252';
}

/** An extension has a Latin letter and no spaces: "Contract 12.03.2026" and "Contract No. 5" come without one. */
export function baseName(fileName: string): string {
  return fileName.replace(/\.[^.\s]*[a-z][^.\s]*\s*$/i, '');
}

/** The type of a file by the end of its name. */
export const EXTENSION_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  json: 'application/json',
  // A JSON on each line, which makes no JSON of the whole.
  jsonl: 'text/plain',
  ndjson: 'text/plain',
  txt: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
  bmp: 'image/bmp',
  heic: 'image/heic',
  heif: 'image/heif',
  svg: 'image/svg+xml',
  svgz: 'image/svg+xml',
  eps: 'image/x-eps',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  jxl: 'image/jxl',
};

/** Documents of office programs. No tool opens them, but every one of these programs can save as PDF. */
const OFFICE_TYPES = {
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
  rtf: 'application/rtf',
  pages: 'application/vnd.apple.pages',
  numbers: 'application/vnd.apple.numbers',
  key: 'application/vnd.apple.keynote',
};
/** What Word, Excel and PowerPoint wrote until 2007. They begin alike, so only the name tells them apart. */
const OLD_OFFICE = 'application/x-ole-storage';

const KNOWN_TYPES: Record<string, string> = { ...EXTENSION_TYPES, ...OFFICE_TYPES };

export const isWordType = (type: string) => type === OFFICE_TYPES.doc || type === OFFICE_TYPES.docx;
export const isOfficeType = (type: string) => type === OLD_OFFICE || Object.values(OFFICE_TYPES).includes(type);

/**
 * The file's MIME type, by its name. An extension we know says more than the system does:
 * some systems report no type, and Windows calls a .csv file an Excel one.
 */
export function fileType(file: Pick<File, 'name' | 'type'>): string {
  const extension = file.name.toLowerCase().match(/\.([^.]+)$/)?.[1] ?? '';
  return Object.hasOwn(KNOWN_TYPES, extension) ? KNOWN_TYPES[extension]! : file.type;
}

/** A tool may go by the name and the type alone. Where the name says nothing, it learns from the type what was found inside. */
export function withType(file: File, type: string): File {
  const named = { name: file.name, type };
  return fileType(named) === fileType(file) ? file : new File([file], file.name, { type, lastModified: file.lastModified });
}

/** How files begin. Each character stands for one byte. */
const STARTS: [start: RegExp, type: string][] = [
  [/^(\xef\xbb\xbf)?\s*%PDF-/, 'application/pdf'],
  [/^\x89PNG\r\n/, 'image/png'],
  [/^\xff\xd8\xff/, 'image/jpeg'],
  [/^GIF8[79]a/, 'image/gif'],
  [/^RIFF.{4}WEBP/s, 'image/webp'],
  [/^BM.{4}\0{4}/s, 'image/bmp'],
  // Its own name may come only after the general ones, `mif1` or `msf1`, that a HEIC file can begin with too.
  [/^.{4}ftyp(m[is]f1(.{4}){1,9})?avi[fs]/s, 'image/avif'],
  [/^.{4}ftyp(hei[cmsx]|hev[cmsx]|mif1|msf1)/s, 'image/heic'],
  [/^(II\*\0|MM\0\*)/, 'image/tiff'],
  [/^\{\\rtf/, OFFICE_TYPES.rtf],
  [/^\xd0\xcf\x11\xe0/, OLD_OFFICE],
  [/^PK\x03\x04.{26}mimetypeapplication\/vnd\.oasis/s, OFFICE_TYPES.odt],
  // A ZIP file with the folder of one of these programs in it.
  [/PK\x03\x04.{26}word\//s, OFFICE_TYPES.docx],
  [/PK\x03\x04.{26}xl\//s, OFFICE_TYPES.xlsx],
  [/PK\x03\x04.{26}ppt\//s, OFFICE_TYPES.pptx],
];
/** How many bytes are read for that. In a file from Word its folder comes up after some two thousand. */
const HEAD = 4096;
/** Either the mark of UTF-16 at the start, or no control bytes but those that some texts have: tabs, line ends, colours in a log. */
const TEXT = /^(\xff\xfe|\xfe\xff)|^[^\0-\x08\x0e-\x1a\x1c-\x1f]+$/;

/**
 * The first tag of a drawing, or the doctype that names it, behind the declaration and the remarks that may come first. Each
 * of those ends where it first can: a file could be made of so many ends that nobody would ever get through them.
 */
const DRAWING = /^\s*(<\?((?!\?>)[^])*\?>\s*|<!--((?!-->)[^])*-->\s*)*<(!DOCTYPE\s+|[\w.-]+:)?svg[\s/>[]/;

/** Whether a text begins as a drawing (SVG) does. */
export const isSvg = (text: string) => DRAWING.test(text);

/**
 * What a file really is. Names say nothing (`scan`, `document.bin`) or something wrong (a PDF called .txt), so the
 * way the file begins comes first. Text alone proves little: if the name or the system says something we know, that
 * stands. A web page saved as .pdf goes to a PDF tool, which can say what is wrong with it. Of a file that cannot be read
 * any more this says so, with a `FileError`: whatever its name is, nothing can come of it.
 */
export async function realType(file: File): Promise<string> {
  const claimed = fileType(file);
  const bytes = await readBytes(file, HEAD).catch((error: unknown) => {
    if (error instanceof FileError) throw error;
    // A document that is a folder on the disk. Its name is all there is then.
    return new Uint8Array();
  });
  const head = String.fromCharCode(...bytes);
  const found = STARTS.find(([start]) => start.test(head))?.[1];
  if (found) return tellsMore(claimed, found) ? claimed : found;
  // What Apple's programs write is a ZIP file or a folder, never a text: `server.key` is no presentation.
  const stands = Object.values(KNOWN_TYPES).includes(claimed) && !claimed.startsWith('application/vnd.apple.');
  // A drawing says what it is as clearly as a photo does, but it is a text too, and one called .txt is meant to be read as that.
  if (isSvg(new TextDecoder(utf16Of(bytes)).decode(bytes)) && !(stands && claimed.startsWith('text/'))) return 'image/svg+xml';
  if (stands || !TEXT.test(head)) return claimed;
  return isJson(head) ? 'application/json' : 'text/plain';
}

/**
 * Office documents begin alike, and so do TIFF files and the raw photos of many cameras. Among those the name tells
 * more. A TIFF called .jpg is left to the tools too: Safari opens it.
 */
const tellsMore = (claimed: string, found: string) =>
  (isOfficeType(found) && isOfficeType(claimed)) || (found === 'image/tiff' && claimed.startsWith('image/'));

/** Whether a text begins as JSON does. It may be broken further on: where, is for a tool to say. */
function isJson(head: string): boolean {
  const text = head.replace(/^\xef\xbb\xbf/, '').trim();
  if (!/^(\[\s*)*(\{\s*["}]|\[\s*["\]])/.test(text)) return false;
  const end = text.indexOf('\n');
  if (end < 0) return true;
  try {
    // A whole JSON on the first line, and more after it: there is one on each line, as in many logs.
    JSON.parse(text.slice(0, end));
    return false;
  } catch {
    return true;
  }
}
