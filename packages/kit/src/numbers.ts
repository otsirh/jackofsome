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

/**
 * How people write the units, in all languages of the site at once: they type the one they are used to, or copy it from
 * the form that sets the limit, whatever language the site is in. Letters that only look the same count as the same,
 * because on the screen nobody can tell them apart: the МВ of a Cyrillic keyboard, the ΜΒ of a Greek one.
 * (İ is what Turkish makes of an i in capitals.)
 */
const KILO = '[kкκك]|k[iİ]los?|quilos?|кил[оа]|кіло|κιλο|كيلو|किलो|कि|के|キロ|킬로|千(?=字节)';
const MEGA = '[mмμم]|m[eé]ga?s?|мега?|μ[εέ]γα|مي[غجق]ا|मेगा|मे|एम|メガ|메가|兆';
/** Many leave it out, as in 2M. A word may have any ending, because in most languages it changes with the number. */
const BYTE = '[iіи]?(?:bs?|[бвβoоο])|ب|बी|बा|(?:by[tțţ]|ba[ijy][tțţ]|octe[tțţ]|байт|μπ[αά][ιϊΐ]τ|بايت|बाइट|字节|バイト|바이트)[\\p{L}\\p{M}]*';
const PIXEL = '[pрρ][xхχ]|(?:p[ií](?:x|ks)|п[иі]?кс|π[ιί]ξ|εικονοστοιχ|بي?كسل|पिक्स|像素|ピクセル|픽셀)[\\p{L}\\p{M}]*';

/** Romanian puts a word between a number from 20 on and what it counts: 500 de kilobyți. */
const named = (name: string) => new RegExp(`^(?:de )?(?:${name})$`, 'iu');
const UNIT_NAMES = {
  kb: named(`(?:${KILO})(?:[ -]?(?:${BYTE}))?`),
  mb: named(`(?:${MEGA})(?:[ -]?(?:${BYTE}))?`),
  px: named(PIXEL),
};

/**
 * Takes the unit off a number typed together with it, such as "2 MB", "500kb" or "1,5 МБ", if it is one of `units`.
 * What is left is for `parseNumber`, which reads numbers only. With any other unit the text stays whole.
 */
export function splitUnit<U extends keyof typeof UNIT_NAMES>(text: string, ...units: U[]): { number: string; unit?: U } {
  const [number] = /^\P{L}*/u.exec(text)!;
  // Full-width letters become plain ones, and the points of "م.ب" and "мб." do not matter.
  const name = text.slice(number.length).normalize('NFKC').replace(/[\p{Default_Ignorable_Code_Point}.]/gu, '').trim();
  const unit = units.find((unit) => UNIT_NAMES[unit].test(name));
  return unit && /\p{Nd}/u.test(number) ? { number: number.trim(), unit } : { number: text };
}

/**
 * The number in a field for a limit. Null if nothing is typed: there is no limit then. That must never be mixed up with
 * a limit that cannot be read, or a file made without any would pass for one that keeps it.
 */
export function parseLimit(text: string, lang: Lang, whole = false): number | null | 'unreadable' {
  // What cannot be seen may stay behind when the rest is deleted.
  if (/^[\s\p{Default_Ignorable_Code_Point}]*$/u.test(text)) return null;
  return parseNumber(text, lang, whole) ?? 'unreadable';
}

/** How much heavier or lighter the new file is, for example −74%. At −100% there would be no file, so what is nearly that is −99%. */
export const formatChange = (part: number, lang: Lang): string =>
  new Intl.NumberFormat(lang, { style: 'percent', signDisplay: 'exceptZero', numberingSystem: 'latn' }).format(Math.max(part, -0.99));

/** A part of something in hundredths. Some languages put a space before the sign, and Turkish puts the sign first. */
export const formatPercent = (part: number, lang: Lang): string =>
  new Intl.NumberFormat(lang, { style: 'percent', numberingSystem: 'latn' }).format(part);
