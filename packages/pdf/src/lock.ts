import { PDFDict, PDFName, type PDFObject } from '@cantoo/pdf-lib';
import { follow, integerIn, type Around, type Key } from './objects.ts';

const name = PDFName.of;
const TYPE = name('Type');
const EMBEDDED_FILE = name('EmbeddedFile');
const FILTERS = name('CF');
export const METHOD = name('CFM');

/** The file is locked, and there is no key yet. The first name of the file is a part of the key. */
export class Locked extends Error {
  constructor(readonly lock: PDFDict, readonly id: PDFObject) {
    super('The file is locked');
  }
}

/**
 * A lock as pdf-lib can read it. Any part of it may be an object of its own, and pdf-lib does not look for each of those.
 * And in the newest version there is only one way to lock something, so to pdf.js it does not matter what the file calls it.
 */
export function lockIn(written: PDFDict, around: Around): PDFDict {
  const lock = inOnePiece(written, around);
  const filters = lock.get(FILTERS);
  if (integerIn(lock.get(name('V'))) !== 5 || !(filters instanceof PDFDict)) return lock;
  for (const filter of filters.values()) {
    if (filter instanceof PDFDict && filter.has(METHOD) && filter.get(METHOD) !== name('None')) filter.set(METHOD, name('AESV3'));
  }
  return lock;
}

/** Whether nothing is locked but the files that are attached. Everybody can open the pages then, and needs a password only for one of those. */
export function isForFilesOnly(lock: PDFDict): boolean {
  const isOpen = (key: string) => [undefined, name('Identity')].includes(lock.get(name(key)) as PDFName | undefined);
  return lock.get(name('Filter')) === name('Standard') && [4, 5].includes(integerIn(lock.get(name('V')))!) && isOpen('StmF') && isOpen('StrF');
}

/** There are the ways to lock something in it, and what each of them needs. Nothing goes deeper than that. */
function inOnePiece(dict: PDFDict, around: Around, depth = 2): PDFDict {
  const whole = PDFDict.withContext(around.context);
  for (const [key, value] of dict.entries()) {
    const part = follow(value, around);
    if (part instanceof PDFDict && depth > 0) whole.set(key, inOnePiece(part, around, depth - 1));
    else if (part && !(part instanceof PDFDict)) whole.set(key, part);
  }
  return whole;
}

/** What pdf-lib makes out of a lock and the password. */
export interface Keys {
  algorithm: number;
  encryptionKey: Uint8Array;
  encryptMetadata: boolean;
  /** The names of the ways in which the file locks its texts, its streams, and the files that are attached to it. */
  strf: PDFName;
  stmf: PDFName;
  eff: PDFName;
  createCipherTransform(number: number, generation: number): { decryptBytes(locked: Uint8Array): Uint8Array };
}

/** Gives the key for an object, which may be what the file says about itself. */
export type KeyFor = (number: number, generation: number, isDescription: boolean) => Key;

/** Gives the keys that pdf.js has. */
export function keysFrom(keys: Keys): KeyFor {
  const { algorithm, encryptionKey, encryptMetadata, strf, stmf, eff } = keys;
  // pdf.js fills a key up with zeros if it is shorter than this way of locking needs it.
  if (algorithm === 4 && encryptionKey.length < 16) {
    keys.encryptionKey = new Uint8Array(16);
    keys.encryptionKey.set(encryptionKey);
  }
  return (number, generation, isDescription) => {
    // pdf-lib unlocks everything in the way that is meant for the texts. A file may lock its streams in another way, or
    // leave one of the two open, and its pages would come out blank. So it is told each time that this is the way.
    const unlock = (locked: Uint8Array, way: PDFName) => {
      keys.strf = way;
      return keys.createCipherTransform(number, generation).decryptBytes(locked);
    };
    return {
      text: (locked) => unlock(locked, strf),
      named: unlock,
      stream(locked, dict) {
        // A file may leave this open, for programs that sort files by it. What is said about a page or a picture is locked all the same.
        if (isDescription && algorithm >= 4 && !encryptMetadata) return locked;
        return unlock(locked, dict.get(TYPE) === EMBEDDED_FILE ? eff : stmf);
      },
    };
  };
}
