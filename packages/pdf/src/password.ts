import { OLD_ENCODINGS } from '@jackofsome/kit';

/**
 * Every way in which a program may have written down the password that somebody typed, the
 * likeliest first. A PDF is locked with bytes, and nothing in it says how they were made of the
 * letters. The standard does, for each revision of the lock, but not every program keeps to it.
 * Only the letters of ASCII are the same bytes for all.
 *
 * Whichever of these opens a file also unlocks it for writing: pdf.js and pdf-lib take it for the
 * same bytes (see `exactly`), while of what was typed each would make its own.
 */
export function spellings(typed: string): string[] {
  if ([...typed].every((char) => char <= '\x7f')) return [typed];
  const whole = typed.normalize('NFC');
  const ways = [
    // The standard for revisions 5 and 6, and what many programs do in the older ones too. A Mac may
    // hand over a letter in two parts, й as и and a breve, and the file may have it in either way.
    ...[prepared(typed), typed, whole, typed.normalize('NFD')].map((text) => new TextEncoder().encode(text)),
    // The standard for revisions 2 to 4. For most Western letters it is the same as Latin-1.
    write(whole, pdfDocEncoding()),
    ...inOldEncodings(whole),
    // Programs that take every character for a byte keep the lower half of it.
    ...[typed, whole].map((text) => Uint8Array.from(text.split(''), (unit) => unit.charCodeAt(0))),
    // And those that know only Western letters put a question mark in place of any other.
    write(whole, lettersOf('windows-1252', 1), [0x3f]),
  ];
  return [...new Set(ways.filter((bytes) => bytes !== null).map(exactly))];
}

/** No revision of the lock looks further into a password than this many bytes. */
const LONGEST = 127;

/**
 * A string that pdf.js and pdf-lib both take for exactly these bytes, whatever the revision. They
 * make the bytes of a password themselves: in the later revisions by writing it in UTF-8, which
 * pdf.js does from the fifth on and pdf-lib from the sixth, and in the others by taking the lower
 * half of every character. A string with a lone surrogate in it cannot be written in UTF-8, and
 * then both take the lower halves there too. So every byte past ASCII becomes a lone surrogate
 * with that byte for its lower half.
 */
function exactly(bytes: ArrayLike<number>): string {
  return String.fromCharCode(...Array.from(bytes, (byte) => (byte < 0x80 ? byte : 0xd800 + byte)).slice(0, LONGEST));
}

/**
 * The preparing that the standard asks for in revision 6 (SASLprep): what is not seen goes out, and
 * what only looks different, like a wide letter or a space that does not break, becomes the plain one.
 */
function prepared(text: string): string {
  return text.replace(/[\u00ad\u034f\u1806\u180b-\u180d\u200b-\u200d\u2060\ufe00-\ufe0f\ufeff]/g, '').normalize('NFKC');
}

/** The bytes of every letter that an encoding has beyond ASCII. */
type Letters = ReadonlyMap<string, readonly number[]>;

/** Null if the encoding does not have all of the letters and there is nothing to put in their place. */
function write(text: string, letters: Letters, instead?: readonly number[]): number[] | null {
  const bytes: number[] = [];
  for (const char of text) {
    const own = char <= '\x7f' ? [char.charCodeAt(0)] : letters.get(char) ?? instead;
    if (!own) return null;
    bytes.push(...own);
  }
  return bytes;
}

/**
 * The encodings that the languages of the site had before Unicode. Those of Chinese, Japanese and
 * Korean have the Cyrillic and the Greek letters as well, in two bytes each. But whoever types
 * these had an encoding with a byte for a letter, so two are tried only where one is not enough.
 */
function inOldEncodings(text: string): number[][] {
  for (const width of [1, 2] as const) {
    const found = [...new Set(['windows-1252', ...Object.values(OLD_ENCODINGS)])]
      .map((encoding) => write(text, lettersOf(encoding, width)))
      .filter((bytes) => bytes !== null);
    if (found.length > 0) return found;
  }
  return [];
}

/** A browser only reads the old encodings. So all that is in one is read, and looked up the other way round. */
function lettersOf(encoding: string, width: 1 | 2): Letters {
  const decoder = new TextDecoder(encoding);
  const letters = new Map<string, number[]>();
  const add = (...bytes: number[]) => {
    const char = decoder.decode(Uint8Array.from(bytes));
    const found = char !== '\ufffd' && [...char].length === 1;
    if (found && !letters.has(char)) letters.set(char, bytes);
    return found;
  };
  for (let first = 0x80; first <= 0xff; first++) {
    // What is no letter by itself is the first half of one.
    if (add(first) || width === 1) continue;
    for (let second = 0x40; second <= 0xfe; second++) add(first, second);
  }
  return letters;
}

/** The encoding that PDF has of its own, and no browser reads: Windows-1252, but for the place of these signs. */
function pdfDocEncoding(): Letters {
  const own = [[0x18, '˘ˇˆ˙˝˛˚˜'], [0x80, '•†‡…—–ƒ⁄‹›−‰„“”‘’‚™ﬁﬂŁŒŠŸŽıłœšž'], [0xa0, '€']] as const;
  return new Map([
    ...lettersOf('windows-1252', 1),
    ...own.flatMap(([start, signs]) => [...signs].map((sign, index) => [sign, [start + index]] as const)),
  ]);
}
