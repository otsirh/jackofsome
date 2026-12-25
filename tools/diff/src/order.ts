/**
 * Puts the older of two versions first. The names may say which one it is, with a word or a number. If they do not, the
 * dates of change decide, and then the order the files came in. A wrong guess costs one click on "Swap".
 */
export function olderFirst(files: File[]): File[] {
  const [one, other] = files;
  if (!one || !other) return files;
  const age = word(one.name) - word(other.name) || compareNumbers(one.name, other.name) || one.lastModified - other.lastModified;
  return age > 0 ? [other, one] : [one, other];
}

const OLDER = /(^|[^a-z])(old|older|orig|original|before|prev|previous|backup|bak)([^a-z]|$)/i;
const NEWER = /(^|[^a-z])(new|newer|after|updated|final|latest)([^a-z]|$)/i;

/** Below zero for a name that says "old", above zero for one that says "new". */
const word = (name: string) => Number(NEWER.test(name)) - Number(OLDER.test(name));

/** Below zero if the numbers in `one` come before those in `other`, zero if they do not tell. */
function compareNumbers(one: string, other: string): number {
  // They mean something only between names that are otherwise the same.
  const shape = (name: string) => name.toLowerCase().replace(/\d+/g, '0');
  if (shape(one) !== shape(other)) return 0;
  // Of a date such as 05.01.2024 it is not clear which number is the month.
  if (/^\D*\d{1,2}[./-]\d{1,2}[./-]\d{2}/.test(one)) return 0;
  return one.localeCompare(other, 'en', { numeric: true, sensitivity: 'base' });
}
