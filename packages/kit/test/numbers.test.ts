import { expect, test } from 'vitest';
import { LANGS, type Lang } from '../src/i18n.ts';
import { formatBytes, formatChange, formatPercent, parseLimit, parseNumber, splitUnit, UNITS, unitName, type Unit } from '../src/numbers.ts';

const langs = Object.keys(LANGS) as Lang[];

/** Languages put different kinds of space between a number and its unit. */
const plain = (text: string) => text.replace(/\s/g, ' ');

/** Expects each text to be read as its number, whatever the language. */
function everywhere(readings: Record<string, number | null>, whole = false) {
  for (const [text, value] of Object.entries(readings)) {
    for (const lang of langs) expect(parseNumber(text, lang, whole), `${text} in ${lang}`).toBe(value);
  }
}

/** Up to twelve digits and up to three decimals, with every length as likely. The same numbers on every run. */
function someNumbers(count: number): number[] {
  let seed = 1;
  const dice = (below: number) => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    return (seed >> 16) % below;
  };
  const digits = (length: number) => Array.from({ length }, () => dice(10)).join('');
  return Array.from({ length: count }, () => Number(`${digits(1 + dice(12))}.${digits(dice(4))}`)).filter((value) => value > 0);
}

test('sizes are short, in thousands, and written the way the language writes them', () => {
  expect(formatBytes(478_312, 'en')).toBe('478 kB');
  expect(formatBytes(4_520, 'en')).toBe('4.5 kB');
  expect(formatBytes(5_240_000, 'en')).toBe('5.2 MB');
  expect(plain(formatBytes(5_240_000, 'bg'))).toBe('5,2 MB');
  expect(plain(formatBytes(5_240_000, 'fr'))).toBe('5,2 Mo');
  // Arabic and Hindi have digits of their own, but the rest of the site does not use them.
  expect(formatBytes(5_240_000, 'ar')).toMatch(/5[.,٫]2/);
  expect(formatBytes(5_240_000, 'hi')).toMatch(/5\.2/);
});

test('a size never shows a thousand of the smaller unit', () => {
  expect(formatBytes(999_499, 'en')).toBe('999 kB');
  expect(formatBytes(999_500, 'en')).toBe('1 MB');
  expect(formatBytes(9_949, 'en')).toBe('9.9 kB');
  expect(formatBytes(9_950, 'en')).toBe('10 kB');
});

test('units are named as the language names them', () => {
  expect(unitName('mb', 'en')).toBe('MB');
  expect(unitName('kb', 'fr')).toBe('ko');
  expect(unitName('mb', 'ru')).toBe('МБ');
});

test('the change is a signed share of the original', () => {
  expect(formatChange(-0.31, 'en')).toBe('-31%');
  expect(formatChange(1.47, 'en')).toBe('+147%');
  expect(formatChange(0, 'en')).toBe('0%');
  // A photo of 9 MB that has become one of 36 kB. It is not gone.
  expect(formatChange(-0.996, 'en')).toBe('-99%');
});

test('a part of something is in hundredths, with the sign where the language puts it', () => {
  expect(formatPercent(1.254, 'en')).toBe('125%');
  expect(plain(formatPercent(0.5, 'fr'))).toBe('50 %');
  expect(formatPercent(1.25, 'tr')).toBe('%125');
  expect(formatPercent(1.25, 'ar')).toContain('125');
});

test('a limit can be typed with a comma or a point', () => {
  expect(parseNumber('2', 'bg')).toBe(2);
  expect(parseNumber(' 1,5 ', 'bg')).toBe(1.5);
  expect(parseNumber('1.5', 'bg')).toBe(1.5);
  expect(parseNumber('1,5', 'en')).toBe(1.5);
  expect(parseNumber('.5', 'en')).toBe(0.5);
  expect(parseNumber('300.', 'en')).toBe(300);
});

test('thousands set apart are read as the language reads them', () => {
  expect(parseNumber('1,500', 'en')).toBe(1500);
  expect(parseNumber('1.500', 'en')).toBe(1.5);
  expect(parseNumber('1.500', 'de')).toBe(1500);
  expect(parseNumber('1,500', 'de')).toBe(1.5);
  expect(parseNumber('1,500', 'bg')).toBe(1.5);
  expect(parseNumber('1 500', 'bg')).toBe(1500);
  expect(parseNumber('1\u00a0500', 'ru')).toBe(1500);
  expect(parseNumber('1’500', 'de')).toBe(1500);
  expect(parseNumber('0.500', 'de')).toBe(0.5);
});

test('only 1,500 and 1.500 can be read in two ways, and there the language decides', () => {
  const reads = (text: string, value: number) => langs.filter((lang) => parseNumber(text, lang) === value).join(' ');
  expect(reads('1,500', 1500)).toBe('en ar hi zh ja ko');
  expect(reads('1,500', 1.5)).toBe('bg de es fr it pl pt ro tr el ru uk');
  expect(reads('1.500', 1500)).toBe('de es it pt ro tr el');
  expect(reads('1.500', 1.5)).toBe('bg en fr pl ru uk ar hi zh ja ko');
});

test('of two different marks the last one stands before the decimals, whatever the language', () => {
  everywhere({
    '1,234.5': 1234.5, '1.234,5': 1234.5, '1 234,5': 1234.5, '1 234.5': 1234.5, "1'234.5": 1234.5, '1’234,5': 1234.5,
    '1,234,567.89': 1234567.89, '1.234.567,89': 1234567.89, '1 234 567,89': 1234567.89, '1’234’567.89': 1234567.89,
    '1,234.567': 1234.567, '1.234,567': 1234.567, '1 234,567': 1234.567,
    '1,234.': 1234,
  });
});

test('a mark that comes more than once sets thousands apart, whatever the language', () => {
  everywhere({ '1,234,567': 1234567, '1.234.567': 1234567, '1 234 567': 1234567, '12,345,678,901': 12345678901 });
});

test('a mark that cannot set thousands apart stands before the decimals, whatever the language', () => {
  everywhere({
    '1,5': 1.5, '12,34': 12.34, '1,2345': 1.2345, '1234,567': 1234.567, '0,500': 0.5,
    '1.5': 1.5, '12.34': 12.34, '1.2345': 1.2345, '1234.567': 1234.567, '0.500': 0.5,
  });
});

test('thousands can be set apart as in India', () => {
  everywhere({ '1,00,000': 100000, '12,34,567': 1234567, '1,23,45,678.9': 12345678.9, '१२,३४,५६७.८९': 1234567.89 });
});

test('a count of pixels has no fraction to confuse with thousands', () => {
  expect(parseNumber('1600', 'bg', true)).toBe(1600);
  expect(parseNumber('1,600', 'bg', true)).toBe(1600);
  expect(parseNumber('1.600', 'en', true)).toBe(1600);
  expect(parseNumber('12 000', 'fr', true)).toBe(12000);
  everywhere({ '1,600': 1600, '1.600': 1600, '١٫٦٠٠': 1600, '١،٦٠٠': 1600, '1,00,000': 100000, '1,234.5': 1234.5, '12,5': 12.5 }, true);
});

test('digits of other scripts are understood', () => {
  expect(parseNumber('٢٫٥', 'ar')).toBe(2.5);
  expect(parseNumber('١٬٥٠٠', 'ar')).toBe(1500);
  expect(parseNumber('۱۲', 'ar')).toBe(12);
  expect(parseNumber('१६००', 'hi', true)).toBe(1600);
  expect(parseNumber('１２００', 'ja', true)).toBe(1200);
  expect(parseNumber('１．５', 'ja')).toBe(1.5);
});

test('the comma and the point of other keyboards are a comma and a point', () => {
  everywhere({ '٢،٥': 2.5, '١٬٢٣٤،٥': 1234.5, '１，２３４．５': 1234.5, '１、２３４。５': 1234.5, '１’２３４．５': 1234.5, '१ २३४,५': 1234.5 });
  expect(parseNumber('١،٥٠٠', 'ar')).toBe(1500);
  expect(parseNumber('1，500', 'zh')).toBe(1500);
  expect(parseNumber('1、500', 'ja')).toBe(1500);
  expect(parseNumber('1،500', 'fr')).toBe(1.5);
});

test('Arabic has a mark for thousands and one for decimals, and neither is taken for the other', () => {
  everywhere({ '١٬٥٠٠': 1500, '١٫٥٠٠': 1.5, '١٬٢٣٤٫٥': 1234.5, '۱٬۲۳۴٬۵۶۷٫۸۹': 1234567.89 });
});

test('spaces of every kind and marks that cannot be seen come along when a number is copied', () => {
  for (const space of [' ', '\u00a0', '\u2007', '\u2009', '\u202f', '\u3000']) everywhere({ [`${space}1${space}234${space}567,5${space}`]: 1234567.5 });
  // This is how an Arabic price begins. Others say which way the text runs, or where a line may break.
  everywhere({ '\u200f١٬٥٠٠٫٥٠': 1500.5, '\u202a1,234.5\u202c': 1234.5, '1,\u200b234,\u200b567': 1234567 });
});

test('what is not a positive number is no limit at all', () => {
  for (const text of ['', '  ', 'abc', '0', '0,0', '-3', '1e3', '2 MB', '1,2,3', '1..5', '٫']) expect(parseNumber(text, 'en')).toBeNull();
  const none = [
    '-5', '−5', '-1,234.5', '∞', '1.2.3.4', '0.000', ',', '1_000', '1/2', '10²', '12:30', '12.05.2024',
    // Set apart in the wrong place, or with more than one kind of mark. India has its groups of two only with commas.
    '1,234,56', '1,23,4', '12,34.5', '1234,567.8', '1234,567,890', '0,123,456', '123,45,678', '12.34.567', '12 34 567',
    '1 5', '1 5000', '1’23', '1  500', '1,234 567', '1 234.567,8', '1.234,567.8',
    // There is one place for decimals, and nothing is set apart in them.
    '1,234.5.6', '1.234,5,6', '0.123 456',
    // Larger than a number can be, and too small to be told from nothing.
    '9'.repeat(400), `1${',000'.repeat(200)}`, `0.${'0'.repeat(400)}1`,
  ];
  const readings = Object.fromEntries(none.map((text) => [text, null]));
  everywhere(readings);
  everywhere(readings, true);
});

test('a long text pasted by mistake does not hold up the page', () => {
  for (const text of ['1', '1 ', '1.5 ', ',00', ',000', ' ']) expect(parseNumber(`1${text.repeat(200_000)}x`, 'en')).toBeNull();
});

/** The digits that a language may be written with beside the Latin ones. */
const OWN_DIGITS: Partial<Record<Lang, string[]>> = { ar: ['arab', 'arabext'], hi: ['deva'], zh: ['fullwide'], ja: ['fullwide'], ko: ['fullwide'] };

test.each(langs)('what is written in %s is read back as the same number', (lang) => {
  const numbers = someNumbers(200);
  for (const numberingSystem of ['latn', ...(OWN_DIGITS[lang] ?? [])]) {
    // Some languages set thousands apart only from ten thousand on, and decimals may be written out to the last zero.
    for (const style of [{}, { useGrouping: 'always' }, { useGrouping: false }, { minimumFractionDigits: 3 }] as const) {
      const { format } = new Intl.NumberFormat(lang, { numberingSystem, ...style });
      for (const value of numbers) expect(parseNumber(format(value), lang), format(value)).toBe(value);
    }
  }
});

test('what one language writes is the same number in every other, unless it can be read in two ways', () => {
  const numbers = someNumbers(40);
  // Countries that share a language may write numbers each in its own way.
  for (const locale of [...langs, 'ar-EG', 'ar-MA', 'de-AT', 'de-CH', 'en-IN', 'en-ZA', 'es-MX', 'fr-CH', 'pt-PT', 'fa']) {
    const { format } = new Intl.NumberFormat(locale);
    for (const value of numbers) {
      if (!/^\d{1,3}[,.]\d{3}$/.test(format(value))) everywhere({ [format(value)]: value });
      // A count cannot be read in two ways.
      everywhere({ [format(Math.ceil(value))]: Math.ceil(value) }, true);
    }
  }
});

/** The units as people type them beside what `Intl` writes, small and capital letters mixed. */
const TYPED: Record<Unit, string[]> = {
  kb: [
    'kb', 'KB', 'k', 'K', 'KiB', 'kByte', 'KBytes', 'Ko', 'KO', 'Kio', 'koctets', 'kilo-octets', 'kilos', 'quilos', 'quilobytes', 'kilobaiți', 'kilobajtow',
    'Кб', 'к', 'кб.', 'КиБ', 'КіБ', 'Кбайт', 'Кбайта', 'килобайтов', 'кило', 'кила', 'κιλομπάιτ',
    'ك.ب.', 'كب', 'ك', 'كيلو', 'كيلو بايت', 'केबी', 'कि.बा.', 'किलो', 'キロ', '킬로',
  ],
  mb: [
    'mb', 'Mb', 'm', 'M', 'MiB', 'MByte', 'Mbytes', 'mo', 'MO', 'Mio', 'Moctets', 'méga-octets', 'megaoctets', 'megaocteți', 'mega', 'megas', 'Méga', 'megs',
    'MBs', 'Мб', 'м', 'мб.', 'МиБ', 'Мбайт', 'Мбайтів', 'мегабайтов', 'мегабайти', 'мега', 'мег', 'μεγαμπάιτ', 'μέγα',
    'م.ب.', 'مب', 'م', 'ميجا', 'ميجابايت', 'ميغا بايت', 'एमबी', 'मे.बा.', 'मेगा', '兆', 'メガ', '메가',
  ],
};

/** The words for pixels in every language, in the forms that stand after a number. */
const PIXELS: Record<Lang, string[]> = {
  bg: ['пиксел', 'пиксела', 'пиксели', 'пкс'], en: ['pixel', 'pixels'], de: ['Pixel'], es: ['píxel', 'píxeles', 'pixeles'], fr: ['pixel', 'pixels'],
  it: ['pixel'], pl: ['piksel', 'piksele', 'pikseli', 'piksela'], pt: ['pixel', 'pixels', 'píxeis'], ro: ['pixel', 'pixeli', 'de pixeli'], tr: ['piksel'],
  el: ['πίξελ', 'εικονοστοιχεία'], ru: ['пиксель', 'пикселя', 'пикселей', 'пкс'], uk: ['піксель', 'пікселя', 'пікселі', 'пікселів', 'пкс'],
  ar: ['بكسل', 'بيكسل'], hi: ['पिक्सेल', 'पिक्सल'], zh: ['像素'], ja: ['ピクセル'], ko: ['픽셀'],
};

test('a size can be typed together with its unit', () => {
  const sizes: Record<string, [number: string, unit: Unit]> = {
    '2 MB': ['2', 'mb'], '500kb': ['500', 'kb'], '500 KB': ['500', 'kb'], '2M': ['2', 'mb'], '1,5 МБ': ['1,5', 'mb'], '500 кБ': ['500', 'kb'],
    '2 Mo': ['2', 'mb'], '500 Ko': ['500', 'kb'], '2 م.ب': ['2', 'mb'], '٢٫٥ م.ب': ['٢٫٥', 'mb'], '２ＭＢ': ['２', 'mb'], '1 500.5 kB': ['1 500.5', 'kb'],
    // What cannot be seen comes along when a size is copied, and so does the end of its sentence.
    ' 2\u00a0MB. ': ['2', 'mb'], '\u200f2\u00a0م.ب\u200f': ['\u200f2', 'mb'],
  };
  for (const [text, [number, unit]] of Object.entries(sizes)) expect(splitUnit(text, 'kb', 'mb'), text).toEqual({ number, unit });
});

test.each(langs)('the units are understood as %s writes them, short and in words, small and in capitals', (lang) => {
  for (const [unit, name] of [['kb', 'kilobyte'], ['mb', 'megabyte']] as const) {
    for (const unitDisplay of ['short', 'narrow', 'long'] as const) {
      const format = new Intl.NumberFormat(lang, { style: 'unit', unit: name, unitDisplay, numberingSystem: 'latn' });
      // In words the unit changes with the number.
      for (const value of [0, 1, 2, 3, 5, 11, 21, 100, 1.5]) {
        const parts = format.formatToParts(value);
        const number = parts.filter((part) => part.type !== 'unit' && part.type !== 'literal').map((part) => part.value).join('');
        const text = parts.map((part) => part.value).join('');
        for (const written of [text, text.toLocaleUpperCase(lang), text.toLocaleLowerCase(lang)]) {
          expect(splitUnit(written, 'kb', 'mb'), written).toEqual({ number, unit });
        }
      }
    }
  }
});

test.each(langs)('a size that the site shows in %s can be typed back', (lang) => {
  for (const bytes of [1_000, 4_520, 9_949, 478_312, 999_500, 1_500_000, 5_240_000, 1_234_567_890]) {
    const shown = formatBytes(bytes, lang);
    const { number, unit } = splitUnit(shown, 'kb', 'mb');
    expect(formatBytes(parseNumber(number, lang)! * UNITS[unit!], lang), shown).toBe(shown);
  }
});

test('the units are also understood as people type them', () => {
  for (const unit of ['kb', 'mb'] as const) {
    for (const name of TYPED[unit]) for (const text of [`2 ${name}`, `2${name}`]) expect(splitUnit(text, 'kb', 'mb'), text).toEqual({ number: '2', unit });
  }
});

test('a unit in letters that only look the same is the same unit', () => {
  // Latin, Cyrillic and Greek. On the screen nobody can tell which of them were typed.
  for (const b of ['B', 'В', 'Β']) {
    for (const k of ['K', 'К', 'Κ']) expect(splitUnit(`2 ${k}${b}`, 'kb', 'mb').unit).toBe('kb');
    for (const m of ['M', 'М', 'Μ']) expect(splitUnit(`2 ${m}${b}`, 'kb', 'mb').unit).toBe('mb');
  }
  expect(splitUnit('2 Мо', 'kb', 'mb').unit).toBe('mb');
  expect(splitUnit('1200 рх', 'px').unit).toBe('px');
});

test('a unit typed letter by letter is never taken for the other one on the way', () => {
  for (const unit of ['kb', 'mb'] as const) {
    for (const name of [...TYPED[unit], ...langs.map((lang) => unitName(unit, lang))]) {
      const letters = [...name];
      for (let count = 1; count < letters.length; count++) {
        const typed = `2 ${letters.slice(0, count).join('')}`;
        expect([unit, undefined], typed).toContain(splitUnit(typed, 'kb', 'mb').unit);
      }
    }
  }
});

test('a side can be typed together with its pixels', () => {
  for (const name of ['px', 'PX', 'px.', ...langs.flatMap((lang) => PIXELS[lang])]) {
    for (const text of [`1200 ${name}`, `1200${name}`]) expect(splitUnit(text, 'px'), text).toEqual({ number: '1200', unit: 'px' });
  }
});

test('what is no unit of the field stays with the number, which then cannot be read', () => {
  const sizes = [
    // Units that the field does not offer, and those of something else.
    '2 GB', '2 Go', '2 ГБ', '500 B', '500 bytes', '500 o', '500 байта', '2 TB', '2 Mbit', '2 kbit', '2 мегабита', '2 Mbps', '2 MB/s',
    '1200 px', '2 mm', '2 min', '2 ms', '5 km', '5 kg', '5 к.с.', '2 млн', '2 meters', '2 метра',
    // More than one size, or something else than a size.
    '2 MB 500 kB', '2 MB 500', '2 MB+', '2 MB or 3 MB', '2 megabytes or less', '2 K M', '2 x', 'max 2 MB', '1e3', 'abc',
    // A unit of nothing.
    'MB', ' MB', '.MB', '\u200fMB',
  ];
  for (const text of sizes) expect(splitUnit(text, 'kb', 'mb'), text).toEqual({ number: text });
  for (const text of ['1200 MB', '1200 p', '1200 cm', '1200 dpi', '1200 x 800', '1200 px 800', '1200 px/cm', '4K', 'px']) {
    expect(splitUnit(text, 'px'), text).toEqual({ number: text });
  }
  for (const text of [...sizes, '1200 px']) expect(parseNumber(splitUnit(text, 'kb', 'mb').number, 'en'), text).toBeNull();
});

test('a number without a unit stays as it was typed', () => {
  for (const text of ['', '  ', '2', ' 1,5 ', '1 500', '٢٫٥', '-3', '∞']) expect(splitUnit(text, 'kb', 'mb')).toEqual({ number: text });
});

test('nothing typed means no limit, and what cannot be read does not', () => {
  for (const lang of langs) {
    // A mark that cannot be seen may be left behind when the number it came with is deleted.
    for (const text of ['', '  ', '\u00a0', '\u200f', ' \u200e ']) expect(parseLimit(text, lang)).toBeNull();
    for (const text of ['1 5', '2 GB', 'MB', 'abc', '0', '-3', '∞', '9'.repeat(400)]) expect(parseLimit(text, lang), text).toBe('unreadable');
    expect(parseLimit('1.5', lang)).toBe(1.5);
    expect(parseLimit('1,600', lang, true)).toBe(1600);
  }
});

test('a long text pasted into a field for a limit does not hold up the page either', () => {
  for (const text of ['1', '1 ', 'k', 'MB', 'mega', 'pixel', 'é', '. ', '\u200f', ' ']) {
    const long = `1${text.repeat(200_000)}`;
    for (const end of ['', '!']) expect(splitUnit(long + end, 'kb', 'mb').unit).toBeUndefined();
    expect(splitUnit(`${long}!`, 'px').unit).toBeUndefined();
  }
});
