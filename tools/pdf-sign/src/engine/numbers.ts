/** The number that somebody has written down, with a point or with a comma. Anything else is NaN, also nothing at all. */
export const numberIn = (text: string): number => (text.trim() === '' ? NaN : Number(text.replace(',', '.')));

/** A number with a sign after every three digits, the way a form writes it by itself. */
const IN_GROUPS = /^[-+]?\d{1,3}(?:([,.' \u00a0\u202f])\d{3})(?:\1\d{3})*(?:([.,])\d*)?$/;

/**
 * A form takes a number in one way only: without what it puts between the thousands by itself, and with a point or with a
 * comma, depending on who has made it. These are other ways to write down the same number. The form says which one it takes.
 */
export function otherReadings(text: string): string[] {
  const written = text.trim();
  const [, between, point] = IN_GROUPS.exec(written) ?? [];
  const plain = between !== undefined && between !== point ? written.replaceAll(between, '') : written;
  const swapped = plain.replace(/[.,]/, (sign) => (sign === '.' ? ',' : '.'));
  return [...new Set([plain, swapped])].filter((reading) => reading !== text && /^[-+]?\d*(?:[.,]\d*)?$/.test(reading));
}
