import type { Lang } from '@handy/kit';

export const UNITS = { kb: 1e3, mb: 1e6 } as const;
export type Unit = keyof typeof UNITS;
const INTL_UNITS = { kb: 'kilobyte', mb: 'megabyte' } as const;

/** The same digits as everywhere else on the site, also where the language has its own. */
const format = (lang: Lang, unit: Unit, fractionDigits: number) =>
  new Intl.NumberFormat(lang, { style: 'unit', unit: INTL_UNITS[unit], maximumFractionDigits: fractionDigits, numberingSystem: 'latn' });

/**
 * A file size the way the language writes it. In thousands, not in 1024s: read either way,
 * a file shown as under 2 MB then fits where 2 MB is allowed.
 */
export function formatBytes(bytes: number, lang: Lang): string {
  if (bytes >= 999_500) return format(lang, 'mb', 1).format(bytes / UNITS.mb);
  return format(lang, 'kb', bytes < 9_950 ? 1 : 0).format(bytes / UNITS.kb);
}

/** What the language calls the unit, for example Mo in French. */
export const unitName = (unit: Unit, lang: Lang): string =>
  format(lang, unit, 0).formatToParts(1).find((part) => part.type === 'unit')?.value ?? unit.toUpperCase();

const NATIVE_DIGITS = /[\u0660-\u0669\u06f0-\u06f9\u0966-\u096f\uff10-\uff19]/g;
const DIGIT_ZEROS = [0x660, 0x6f0, 0x966, 0xff10];

/** The comma or point that the language puts between thousands, if it uses one of the two. */
function thousandsMark(lang: Lang): string {
  const mark = new Intl.NumberFormat(lang, { numberingSystem: 'latn' }).formatToParts(12345).find((part) => part.type === 'group')?.value;
  return mark === ',' || mark === '.' ? mark : '';
}

/**
 * A positive number as people type it: with a comma or a point, with thousands set apart,
 * and in the digits of their own keyboard, be it Arabic, Persian, Hindi or full-width
 * Japanese. Null if it is not one. `whole` is for counts, where a comma or a point before
 * three digits can only be setting thousands apart.
 */
export function parseNumber(text: string, lang: Lang, whole = false): number | null {
  let plain = text.trim()
    .replace(NATIVE_DIGITS, (digit) => String(digit.charCodeAt(0) - DIGIT_ZEROS.findLast((zero) => zero <= digit.charCodeAt(0))!))
    .replace(/(?<=\d)[\s'’\u066c](?=\d{3})/g, '')
    .replace(/[\u066b\uff0e]/g, '.')
    .replace(/\uff0c/g, ',');
  // "1,500" is fifteen hundred where a comma sets thousands apart, as in English, and one and a half where it does not.
  const marks = whole ? ',.' : thousandsMark(lang);
  if (marks && new RegExp(`^[1-9]\\d{0,2}([${marks}]\\d{3})+$`).test(plain)) plain = plain.replace(/[,.]/g, '');
  plain = plain.replace(',', '.');
  if (!/^(\d+\.?\d*|\.\d+)$/.test(plain)) return null;
  const value = Number(plain);
  return value > 0 ? value : null;
}

/** How much heavier or lighter the new file is, for example −74%. */
export const formatChange = (part: number, lang: Lang): string =>
  new Intl.NumberFormat(lang, { style: 'percent', signDisplay: 'exceptZero', numberingSystem: 'latn' }).format(part);
