import { PDFDict, PDFName } from '@cantoo/pdf-lib';
import { Locked, METHOD } from './lock.ts';
import { integerIn } from './objects.ts';
import { load } from './write.ts';

const name = PDFName.of;

/** The ways to lock a file with a password that pdf.js knows, by the numbers that the standard gives them. */
const KNOWN = [1, 2, 4, 5];
/** And the ciphers that one of them, the fourth, leaves to choose from. */
const CIPHERS = ['None', 'V2', 'AESV2', 'AESV3'].map(name);

/**
 * Whether the file is locked in a way that no password opens here: for the owners of certain certificates, by the rights
 * management of a company or by a shop, or with a password in a way that is not known here. To pdf.js any of that is just a
 * file with something wrong in it. So this goes by what the file itself says of its lock.
 */
export async function isLockedOtherwise(bytes: Uint8Array): Promise<boolean> {
  const lock = await load(bytes, null).then(() => null, (error: unknown) => (error instanceof Locked ? error.lock : null));
  return lock !== null && !isKnown(lock);
}

function isKnown(lock: PDFDict): boolean {
  if (lock.get(name('Filter')) !== name('Standard') || !KNOWN.includes(integerIn(lock.get(name('V')))!)) return false;
  const filters = lock.get(name('CF'));
  const ways = filters instanceof PDFDict ? filters.values() : [];
  return ways.every((way) => !(way instanceof PDFDict) || !way.has(METHOD) || CIPHERS.includes(way.get(METHOD) as PDFName));
}
