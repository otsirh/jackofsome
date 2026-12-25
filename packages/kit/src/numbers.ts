import type { Lang } from './i18n.ts';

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
 * What can stand before the decimals: digits with nothing between them, or in groups of three with
 * the same mark between all of them, or as India sets them apart, with commas: only the last group
 * has three digits, and the ones before it two. The first may always be shorter.
 */
const WHOLE_PART = /^(?:\d*|[1-9]\d{0,2}([ ,.\u066b])\d{3}(?:\1\d{3})*|[1-9]\d?,(?:\d\d,)+\d{3})$/;

/**
 * A positive number as people type it or copy it from elsewhere, also in the digits of an Arabic,
 * Persian, Hindi or full-width Japanese keyboard. Null if it is not one, or too large to count with.
 *
 * The marks in it say how to read it, and they say the same in every language:
 * - A space, an apostrophe and the Arabic ٬ only ever set thousands apart.
 * - The last comma, point or Arabic ٫ stands before the decimals, as in 1,234.5 and 1.234,5. If the
 *   same mark comes earlier too, all of them set thousands apart, as in 1,234,567.
 * - Thousands are set apart in groups of three, or as in India, 12,34,567. A mark in any other place
 *   cannot do that: the comma in 12,34 can only stand before decimals, and 1,2,3 is no number.
 *
 * This leaves only the likes of 1,500 to be read in two ways, and there the language decides: it is
 * fifteen hundred where a comma sets thousands apart, as in English, and one and a half where it does
 * not. `whole` is for counts, where nobody types decimals: there it is always fifteen hundred.
 */
export function parseNumber(text: string, lang: Lang, whole = false): number | null {
  const plain = text
    // What cannot be seen comes along when a number is copied, such as the direction mark before an Arabic price.
    .replace(/\p{Default_Ignorable_Code_Point}/gu, '')
    .trim()
    .replace(NATIVE_DIGITS, (digit) => String(digit.charCodeAt(0) - DIGIT_ZEROS.findLast((zero) => zero <= digit.charCodeAt(0))!))
    .replace(/[\s'’\u066c]/g, ' ')
    // The comma and the point that Arabic, Chinese and Japanese keyboards have in their place.
    .replace(/[\u060c\u3001\uff0c]/g, ',')
    .replace(/[\u3002\uff0e]/g, '.');
  const [, before = '', mark = '', after = ''] = /^(.*)([,.\u066b])(\d*)$/.exec(plain) ?? [];
  const asDecimals = mark !== '' && !before.includes(mark) && WHOLE_PART.test(before);
  const asThousands = WHOLE_PART.test(plain) && (!asDecimals || whole || mark === thousandsMark(lang));
  if (!asDecimals && !asThousands) return null;
  const [integer, decimals] = asThousands ? [plain, ''] : [before, after];
  const value = Number(`${integer.replace(/\D/g, '')}.${decimals}`);
  return value > 0 && value < Infinity ? value : null;
}

/** How much heavier or lighter the new file is, for example −74%. */
export const formatChange = (part: number, lang: Lang): string =>
  new Intl.NumberFormat(lang, { style: 'percent', signDisplay: 'exceptZero', numberingSystem: 'latn' }).format(part);
