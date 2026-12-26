import { describe, expect, test } from 'vitest';
import { compare, type Line } from '../src/compare.ts';

const exact = { ignoreCase: false, ignoreSpaces: false };
const ignoring = { ignoreCase: true, ignoreSpaces: false };
const spacesToo = { ignoreCase: true, ignoreSpaces: true };

/** A line with its marks in square brackets. */
const show = (line: Line | null) => line && line.parts.map(({ text, changed }) => (changed ? `[${text}]` : text)).join('');
const kinds = (left: string, right: string, options = ignoring) => compare(left, right, options)!.rows.map((row) => row.kind);
const isSame = (left: string, right: string, options = ignoring) => kinds(left, right, options).every((kind) => kind === 'same');

/** Expects two lines to be shown as one changed line, marked where the square brackets are, whichever of them is the new one. */
function expectMarks(one: string, other: string, options = ignoring) {
  const bare = (line: string) => line.replace(/[[\]]/g, '');
  for (const [left, right] of [[one, other], [other, one]] as const) {
    const { rows } = compare(bare(left), bare(right), options)!;
    expect(rows.map((row) => [row.kind, show(row.left), show(row.right)])).toEqual([['changed', left, right]]);
  }
}

test.each([
  ['Turkish', 'istanbul ışık kırmızı', 'İSTANBUL IŞIK KIRMIZI'],
  ['Turkish, only the first letters', 'izmir ve ısparta', 'İzmir ve Isparta'],
  ['Turkish, where a program made İ small and left its dot', 'i\u0307stanbul', 'İSTANBUL'],
  ['Turkish, where another made that one a capital again', 'i\u0307stanbul', 'İ\u0307STANBUL'],
  ['German', 'Hauptstraße 5', 'HAUPTSTRASSE 5'],
  ['German, with the newer capital', 'Hauptstraße 5', 'HAUPTSTRAẞE 5'],
  ['Greek, which has no accents on capitals', 'Αθήνα', 'ΑΘΗΝΑ'],
  ['Greek, from a program that leaves them there', 'Αθήνα', 'ΑΘΉΝΑ'],
  ['Greek, from two programs', 'ΑΘΉΝΑ', 'ΑΘΗΝΑ'],
  ['Greek, where two dots take the place of an accent', 'Μάιος, ρολόι', 'ΜΑΪΟΣ, ΡΟΛΟΪ'],
  ['Greek, where they do not', 'Μάιος, ρολόι', 'ΜΑΙΟΣ, ΡΟΛΟΙ'],
  ['Greek, a word of one letter in a heading', 'Πώληση ή μίσθωση', 'ΠΩΛΗΣΗ Η ΜΙΣΘΩΣΗ'],
  ['Greek, a heading with more after it', '5. Πώληση ή μίσθωση: ή το ένα ή το άλλο', '5. ΠΩΛΗΣΗ Η ΜΙΣΘΩΣΗ: ή το ένα ή το άλλο'],
  ['ancient Greek, with a letter below another', 'τῷ ἀνθρώπῳ', 'ΤΩΙ ΑΝΘΡΩΠΩΙ'],
  ['letters drawn as one', 'oﬃce', 'OFFICE'],
  ['letters drawn as one, which begin a sentence', 'ﬁsh and chips', 'Fish and chips'],
  ['Armenian', 'և', 'ԵՒ'],
  ['Armenian, as it is written today', 'նա և ես', 'ՆԱ ԵՎ ԵՍ'],
  ['Armenian, at the start of a sentence', 'և ես', 'Եվ ես'],
])('where case does not count, a text is the same as in capitals: %s', (_, small, capitals) => {
  for (const [left, right] of [[small, capitals], [capitals, small]] as const) {
    const { rows, ...counts } = compare(left, right, ignoring)!;
    expect(rows.map((row) => [row.kind, show(row.left), show(row.right)])).toEqual([['same', left, right]]);
    expect(counts).toEqual({ changed: 0, added: 0, removed: 0, inPieces: null });
    expect(isSame(left, right, exact)).toBe(false);
  }
});

test.each([
  ['German, two spellings', 'Ich weiß, da[ss] es regnet', 'Ich weiß, da[ß] es regnet'],
  ['German, two words', 'Ma[ss]e', 'Ma[ß]e'],
  ['Turkish, two letters', 's[ı]k[ı]ld[ı]m', 's[i]k[i]ld[i]m'],
  ['Turkish, two capitals', '[IRMAK] KENARI', '[İRMAK] KENARI'],
  ['Turkish, a capital and the small one of the other letter', '[İRMAK] KENARI', '[ırmak] kenarı'],
  ['Greek, "that" and "where"', 'ξέρω [που] είναι', 'ξέρω [πού] είναι'],
  ['Greek, "the" and "or"', 'αγορά, [η] μίσθωση', 'αγορά, [ή] μίσθωση'],
  ['Greek, "the" at the start of a sentence, and "or"', '[Η] καταβολή του τιμήματος', '[ή] καταβολή του τιμήματος'],
  ['Greek, "but" and "others", which keeps its accent where only the first letter is a capital', '[Αλλα] και αυτό', '[άλλα] και αυτό'],
  ['Greek, an accent on a capital, and none on the small letter', 'ΞΕΡΩ [ΠΟΎ] ΕΙΝΑΙ', 'ξέρω [που] είναι'],
  ['Greek, "chops" and "children", where the two dots are for no accent', '[ΠΑΪΔΑΚΙΑ] ΓΙΑ ΔΥΟ', '[παιδάκια] για δύο'],
  ['letters drawn as one', 'o[ffi]ce', 'o[ﬃ]ce'],
  ['Armenian, where one letter has the capitals ԵՎ and these two have others', 'նա [եւ] ես', 'ՆԱ [ԵՎ] ԵՍ'],
])('where case does not count, another letter still does: %s', (_, one, other) => expectMarks(one, other));

test.each([
  ['German', 'HAUPTSTRASSE [5]', 'Hauptstraße [6]'],
  ['German, with a letter that is in small ones another', 'GROSSE Ma[ss]e', 'große Ma[ß]e'],
  ['Turkish', 'İSTANBUL, [5] IŞIK', 'istanbul, [6] ışık'],
  ['Greek', 'ΑΘΗΝΑ, [5] ΜΑΪΟΥ', 'Αθήνα, [6] Μαΐου'],
])('beside a real change, what is only in capitals is not marked: %s', (_, one, other) => expectMarks(one, other));

test.each([
  ['German', 'HAUPT STRASSE [5], 10115 BERLIN', 'Hauptstraße [6], 10115 Berlin'],
  ['Turkish', 'İ Z M İ R, [5]. BÖLGE', 'İzmir, [6]. bölge'],
  ['Greek', 'Α Θ Η Ν Α, [5] ΜΑΪΟΥ 2026', 'Αθήνα, [6] Μαΐου 2026'],
])('nor where spaces do not count either: %s', (_, one, other) => {
  expectMarks(one, other, spacesToo);
  expect(isSame(one.replace('[5]', '5'), other.replace('[6]', '5'), spacesToo)).toBe(true);
});

test('a letter is not the same as one with its accent behind a space, whether case counts or not', () => {
  for (const options of [spacesToo, { ...spacesToo, ignoreCase: false }]) expectMarks('[бей], 5 юни', '[беи]\u00a0[\u0306], 5 юни', options);
});

test('a line in which nothing is marked is not called changed', () => {
  // Without the space, the two dots would go to the first ι and not to the second one.
  const { rows, changed } = compare('ά ίι', 'Α ΙΪ', spacesToo)!;
  expect([changed, rows.map((row) => [row.kind, show(row.left), show(row.right)])]).toEqual([0, [['same', 'ά ίι', 'Α ΙΪ']]]);
});

test('of two lines or words with the same capitals the right one is found', () => {
  expect(kinds('kır\nkir', 'kir')).toEqual(['removed', 'same']);
  expect(kinds('kır\nkir\nKIR', 'kir\nkır')).toEqual(['removed', 'same', 'same']);
  expectMarks('[η εταιρεία ]ή ο πελάτης', 'ή ο πελάτης');
});

test('a text in capitals is matched line by line, also around what was put in', () => {
  const lines = Array.from({ length: 200 }, (_, index) => (index % 2 === 1 ? '' : `Άρθρο ${index}. Η Straße της Αθήνας`));
  const capitals = lines.map((line) => line.toLocaleUpperCase('el'));
  capitals.splice(100, 0, 'ΝΕΟ ΑΡΘΡΟ', '');
  expect(compare(lines.join('\n'), capitals.join('\n'), ignoring)).toMatchObject({ changed: 0, added: 2, removed: 0 });
});

test('a letter of another alphabet is named as it stands in the text', () => {
  // The first word of the left line has a Greek letter in front.
  const { rows } = compare('\u0391lpha Bank πληρώνει', 'Alpha bank πληρώνει', ignoring)!;
  expect(rows.map(({ kind, left, right }) => [kind, show(left), left?.odd, show(right), right?.odd])).toEqual([
    ['changed', '[\u0391]lpha Bank πληρώνει', [{ character: '\u0391', kind: 'Grek' }], '[A]lpha bank πληρώνει', [{ character: 'A', kind: 'Latn' }]],
  ]);
});

test.each([
  ['French', 'é', 'HAUPTSTRASSE, CAFE\u0301', 'Hauptstraße, Café'],
  ['Turkish', 'ş', 'KIŞ', 'kıs\u0327'],
  ['Vietnamese, as Windows writes it', 'ắ', 'STRASSE 5, NH\u0102\u0301T', 'Straße 5, nhắt'],
  ['Korean', '한', 'STRASSE \u1112\u1161\u11ab', 'Straße 한'],
  ['Greek, where the other version has no accent at all', 'ή', 'ΑΘΗΝΑ', 'Αθη\u0301να'],
])('a letter in several pieces is found beside capitals: %s', (_, letter, one, other) => {
  for (const [left, right] of [[one, other], [other, one]] as const) {
    // A line without such a letter comes first, and is not counted.
    expect(compare(`Αθήνα\n${left}`, `ΑΘΗΝΑ\n${right}`, ignoring)).toMatchObject({ changed: 0, added: 0, removed: 0, inPieces: { letter, lines: [2] } });
  }
});

test('accents still tell which lines belong together, outside of Greek', () => {
  const rows = (options: typeof exact) => compare('papá', 'papa\npapá 5', options)!.rows.map((row) => [row.kind, show(row.left), show(row.right)]);
  expect(rows(ignoring)).toEqual([['added', null, 'papa'], ['changed', 'papá', 'papá[ 5]']]);
  expect(rows(ignoring)).toEqual(rows(exact));
});

describe('any text in any alphabet', () => {
  let seed = 1;
  const random = (below: number) => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return (seed >>> 16) % below;
  };
  const any = <T>(list: T[]) => list[random(list.length)]!;

  /** Every small letter with a capital. Σ has two small ones, and those are the same where case does not count. */
  const letters = Array.from({ length: 0x20000 }, (_, code) => String.fromCodePoint(code))
    .filter((letter) => /\p{L}/u.test(letter) && letter.toLowerCase() === letter && letter.toUpperCase() !== letter && letter !== 'ς');
  const alphabets = ['Latin', 'Greek', 'Cyrillic', 'Armenian', 'Georgian', 'Cherokee'].map((name) => {
    const own = new RegExp(String.raw`\p{sc=${name}}`, 'u');
    return letters.filter((letter) => own.test(letter));
  });
  // And the ones that are different in capitals, among others from the same words.
  alphabets.push([...'sßtﬆraﬁeiıﬀfnŉ'], [...'αάιίϊΐηήοόυύϋΰσᾳᾴ'], [...'եւվևնս']);
  const line = (least: number) => Array.from({ length: 1 + random(5) }, () => {
    const alphabet = any(alphabets);
    return Array.from({ length: least + random(7) }, () => any(alphabet));
  });
  const whole = (words: string[][]) => words.map((word) => word.join('')).join(' ');

  test.each(['en', 'tr', 'el', 'de'])('is the same as in capitals where case does not count, and another one where it does: %s', (language) => {
    const wrong = Array.from({ length: 500 }, () => whole(line(1))).flatMap((small) => {
      const capitals = small.toLocaleUpperCase(language);
      // A letter with its accents apart is still the same one.
      return [[small, capitals], [capitals, small], [small.normalize('NFD'), capitals], [small, capitals.normalize('NFD')]]
        .filter(([left, right]) => !isSame(left!, right!) || isSame(left!, right!, exact));
    });
    expect(wrong).toEqual([]);
  });

  test.each(['en', 'tr', 'el'])('is the same with some of its words or first letters in capitals: %s', (language) => {
    // Whether a Greek word of one letter is in capitals or only begins with one, nobody can tell. And no word begins with these
    // three signs. Their capitals have another small letter, and beside small letters they are taken for that one.
    const wrong = Array.from({ length: 500 }, () => line(2)).filter((words) => !words.some(([first]) => 'ϵϱ\u1FBE'.includes(first!))).flatMap((words) => {
      const some = words.map(([first = '', ...rest]) => {
        // In front of small letters a Greek capital has its accent.
        const capital = first.toLocaleUpperCase(language === 'el' ? 'en' : language);
        const all = [first, ...rest].join('').toLocaleUpperCase(language);
        return any([[first, ...rest], [all], capital.length === first.length ? [capital, ...rest] : [all]]);
      });
      return [[whole(words), whole(some)], [whole(some), whole(words)]].filter(([left, right]) => !isSame(left!, right!));
    });
    expect(wrong).toEqual([]);
  });

  test('is found among others with the same capitals, line by line and word by word', () => {
    const wrong = Array.from({ length: 500 }, () => Array.from({ length: 1 + random(12) }, () => any(['που', 'πού', 'Maße', 'Masse', 'kır', 'kir']))).filter((words) => {
      const some = words.map((word) => any([word, word.toUpperCase(), word.toLocaleUpperCase('tr'), word.toLocaleUpperCase('el')]));
      const { rows } = compare(`${words.join(' ')} 5`, `${some.join(' ')} 6`, ignoring)!;
      const marks = rows.map((row) => [show(row.left), show(row.right)]);
      return !isSame(words.join('\n'), some.join('\n')) || JSON.stringify(marks) !== JSON.stringify([[`${words.join(' ')} [5]`, `${some.join(' ')} [6]`]]);
    });
    expect(wrong).toEqual([]);
  });

  test('is another one with another small letter in it, though that may have the same capital', () => {
    const plain = (letter: string) => letter.toUpperCase().normalize('NFD').replace(/\p{M}/gu, '');
    // ß and "ss" have the same capitals, and so have ı, i and í if accents are left out.
    const others = new Map<string, string[]>();
    for (const letter of new Set(letters.flatMap((letter) => [letter, letter.toUpperCase().toLowerCase()]))) {
      others.set(plain(letter), [...(others.get(plain(letter)) ?? []), letter]);
    }
    const wrong = Array.from({ length: 2000 }, () => line(1)).flatMap((words) => {
      const at = random(words.length);
      const place = random(words[at]!.length);
      const changed = words.with(at, words[at]!.with(place, any(others.get(plain(words[at]![place]!))!)));
      return isSame(whole(words), whole(changed)) === isSame(whole(words), whole(changed), exact) ? [] : [[whole(words), whole(changed)]];
    });
    expect(wrong).toEqual([]);
  });
});

describe('a long text is compared in time', { timeout: 60_000 }, () => {
  const words = ['εταιρεία', 'αύριο', 'στην', 'Αθήνα', 'Straße', 'Μάιος', 'υπογραφή', 'kırmızı', 'İzmir', 'ή'];
  const line = (index: number) => [...String(index).padStart(12, '3141592')].map((digit) => words[Number(digit)]).join(' ');
  /** More time than there is on the page: on a busy computer it is the work that counts, not where it was broken off. */
  const inTime = (left: string[], right: string[]) => {
    const start = performance.now();
    const result = compare(left.join('\n'), right.join('\n'), ignoring, 30_000);
    expect(performance.now() - start).toBeLessThan(8000);
    return result;
  };

  test('in capitals', () => {
    const lines = Array.from({ length: 60_000 }, (_, index) => line(index));
    const changed = lines.map((old, index) => (Math.floor(index / 50) % 10 === 5 ? line(index + 700_000) : old).toUpperCase());
    expect(inTime(lines, changed)).toMatchObject({ changed: 6000, added: 0, removed: 0 });
  });

  test('typed without accents, so that every line could be the same and none is', () => {
    const lines = Array.from({ length: 20_000 }, (_, index) => line(index));
    const bare = lines.map((old) => old.normalize('NFD').replace(/\p{M}/gu, ''));
    expect(inTime(lines, bare)).toMatchObject({ changed: 20_000, added: 0, removed: 0 });
  });
});
