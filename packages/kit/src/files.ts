import type { Lang } from './i18n.ts';

export function downloadBytes(bytes: Uint8Array, fileName: string, type: string): void {
  downloadBlob(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }), fileName);
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  // Safari reads the blob after click() returns.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Linux and Android take 255 bytes for a name, and a Cyrillic letter is two of them. The rest is for what a browser adds
 * while it saves: ".crdownload", or " (1)" when there is such a file already.
 */
const LONGEST_NAME = 230;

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
    // Direction marks, which can pass "fdp.exe" off as "exe.pdf", and what is no character, such as half an emoji.
    .replace(/[\p{Bidi_Control}\p{Cs}\p{Noncharacter_Code_Point}]/gu, '')
    // Windows takes none of these. Chromium and Firefox put the same sign in their place.
    .replace(/[/\\:*?"<>|]/g, '_');
  // A file whose name starts with a dot is hidden from the person who looks for it.
  const name = beginning(baseName(clean).replace(/^[\s.]*\./, ''), LONGEST_NAME - bytesIn(ending));
  const visible = /[^\s\p{Default_Ignorable_Code_Point}]/u.test(name);
  return `${visible ? name : 'file'}${ending}`;
}

/** As much of the text as fits. An accent is never taken from its letter, nor an emoji apart. */
function beginning(text: string, bytes: number): string {
  if (bytesIn(text) <= bytes) return text;
  // Firefox before version 125 has no Segmenter. An emoji may lose a part there, but no letter its accent.
  const letters = Intl.Segmenter ? Array.from(new Intl.Segmenter().segment(text), ({ segment }) => segment) : text.match(/\P{M}\p{M}*/gu) ?? [];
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

export class NotTextError extends Error {}

/**
 * Reads a text file in UTF-8 or UTF-16, or in the encoding older files of the
 * reader's language come in, such as Windows-1251 for Bulgarian.
 */
export async function readText(file: File, lang: Lang): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  if (bytes.includes(0)) throw new NotTextError();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    // A file cut off in the middle of a letter, or with a few bad bytes in it, is UTF-8 all the same.
    // Read as UTF-8, text in an old encoding has hardly a letter that comes out whole.
    const text = new TextDecoder('utf-8').decode(bytes);
    let whole = 0;
    let broken = 0;
    for (const character of text) {
      if (character === '\ufffd') broken++;
      else if (character > '\x7f') whole++;
    }
    return whole > broken ? text : new TextDecoder(oldEncoding(bytes, lang)).decode(bytes);
  }
}

/** The encoding that text files had in each language before Unicode. */
export const OLD_ENCODINGS: Partial<Record<Lang, string>> = {
  bg: 'windows-1251', ru: 'windows-1251', uk: 'windows-1251',
  pl: 'windows-1250', ro: 'windows-1250',
  el: 'windows-1253', tr: 'windows-1254', ar: 'windows-1256',
  zh: 'gb18030', ja: 'shift_jis', ko: 'euc-kr',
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
  return inWords * 2 > letters ? 'windows-1251' : 'windows-1252';
}

/** An extension has a Latin letter and no spaces: "Contract 12.03.2026" and "Contract No. 5" come without one. */
function baseName(fileName: string): string {
  return fileName.replace(/\.[^.\s]*[a-z][^.\s]*\s*$/i, '');
}

const EXTENSION_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  json: 'application/json',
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
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

/** Many official forms are Word files, so tools that need a PDF can say what to do. */
export function isWordFile(file: File): boolean {
  return [EXTENSION_TYPES.doc, EXTENSION_TYPES.docx].includes(fileType(file));
}

/**
 * What a file picker should offer for these MIME types: the types themselves, and the extensions
 * known for them. A system that has never heard of a type, as Windows often has not of HEIC,
 * would otherwise hide those files.
 */
export function pickerAccept(types: string[]): string[] {
  return [...types, ...Object.entries(EXTENSION_TYPES).filter(([, type]) => types.includes(type)).map(([extension]) => `.${extension}`)];
}

/**
 * The file's MIME type. An extension we know says more than the system does:
 * some systems report no type, and Windows calls a .csv file an Excel one.
 */
export function fileType(file: Pick<File, 'name' | 'type'>): string {
  return EXTENSION_TYPES[file.name.split('.').pop()?.toLowerCase() ?? ''] ?? file.type;
}
