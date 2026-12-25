import type { OutputType } from '@jackofsome/image';
import { newFileName } from '@jackofsome/kit';

const EXTENSIONS: Record<OutputType, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

export const outputName = (name: string, type: OutputType) => newFileName(name, `.${EXTENSIONS[type]}`);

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
