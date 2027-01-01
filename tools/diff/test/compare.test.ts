import { lookOf } from '@jackofsome/kit';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { compare, fold, type Line } from '../src/compare.ts';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const exact = { ignoreCase: false, ignoreSpaces: false };
const text = (line: Line | null) => line?.parts.map((part) => part.text).join('');
const marked = (line: Line | null) => line?.parts.filter((part) => part.changed).map((part) => part.text);
const kinds = (left: string, right: string, options = exact) => compare(left, right, options)!.rows.map((row) => row.kind);

/** Expects two lines to be shown as one changed line, marked where the square brackets are, whichever of them is the new one. */
function expectMarks(one: string, other: string, options = exact, how = compare) {
  const bare = (line: string) => line.replace(/[[\]]/g, '');
  const show = (line: Line | null) => line?.parts.map((part) => (part.changed ? `[${part.text}]` : part.text)).join('');
  for (const [left, right] of [[one, other], [other, one]] as const) {
    const { rows } = how(bare(left), bare(right), options)!;
    expect(rows.map((row) => [row.kind, show(row.left), show(row.right)])).toEqual([['changed', left, right]]);
  }
}

test('only the changed Cyrillic word is marked, not its letters', () => {
  const { rows } = compare('Срокът е 14 дни от подписване', 'Срокът е 30 дни от получаване', exact)!;
  expect(rows).toHaveLength(1);
  expect(marked(rows[0]!.left)).toEqual(['14', 'подписване']);
  expect(marked(rows[0]!.right)).toEqual(['30', 'получаване']);
});

test('an edited line is matched with its old version even when lines are inserted before it', () => {
  const { rows } = compare('a\nцената е 100 лева\nb', 'a\nсъвсем нов ред\nоще нещо друго\nцената е 120 лева\nb', exact)!;
  expect(rows.map((row) => row.kind)).toEqual(['same', 'added', 'added', 'changed', 'same']);
  expect(rows[3]).toMatchObject({ left: { number: 2 }, right: { number: 4 } });
});

test('unrelated lines are a removal and an addition', () => {
  expect(kinds('ябълки и круши', 'x = compute(42)')).toEqual(['removed', 'added']);
});

test('nothing is lost: each side rebuilds its text', () => {
  const left = 'едно\nдве\n\nтри четири\nпет\nшест';
  const right = 'две\nдве и половина\n\nтри пет\nседем\nшест\n\n';
  const { rows } = compare(left, right, exact)!;
  expect(rows.flatMap((row) => (row.left ? [text(row.left)] : [])).join('\n')).toBe(left);
  expect(rows.flatMap((row) => (row.right ? [text(row.right)] : [])).join('\n') + '\n').toBe(right);
  expect(rows.flatMap((row) => row.left?.number ?? [])).toEqual([1, 2, 3, 4, 5, 6]);
});

test('case and spaces can be ignored', () => {
  expect(kinds('Здравей  Свят ', 'здравей свят')).not.toEqual(['same']);
  expect(kinds('Здравей  Свят ', 'здравей свят', { ignoreCase: true, ignoreSpaces: true })).toEqual(['same']);
});

test('line endings do not count as differences', () => {
  expect(kinds('a\r\nb\r\n', 'a\nb')).toEqual(['same', 'same']);
  expect(kinds('', '')).toEqual([]);
  expect(kinds('', 'a')).toEqual(['added']);
});

test('long unchanged stretches fold, with context kept around the change', () => {
  const lines = Array.from({ length: 40 }, (_, index) => `line ${index}`);
  const changed = lines.with(20, 'нещо друго');
  const sections = fold(compare(lines.join('\n'), changed.join('\n'), exact)!.rows);
  expect(sections.map((section) => [section.kind, section.rows.length])).toEqual([
    ['folded', 17], ['rows', 3], ['rows', 2], ['rows', 3], ['folded', 16],
  ]);
});

test('no regular expression looks back: Safari before 16.4 cannot read those, and the tool would not open in it', () => {
  expect(readFileSync(join(import.meta.dirname, '../src/compare.ts'), 'utf8')).not.toMatch(/\(\?<[=!]/);
});

test('large files stay fast, and hopeless ones give up', () => {
  const lines = Array.from({ length: 20_000 }, (_, index) => `ред ${index}`);
  const start = performance.now();
  expect(compare(lines.join('\n'), lines.with(9000, 'x').join('\n'), exact)!.rows.length).toBeGreaterThanOrEqual(20_000);
  expect(performance.now() - start).toBeLessThan(1500);
  const shuffled = lines.map((_, index) => lines[(index * 7919) % lines.length]!);
  expect(compare(lines.join('\n'), shuffled.join('\n'), exact, 50)).toBeNull();
});

test.each([
  ['it is not known yet which of many lines look the same', 'normalize', 20_000, 5, 1],
  ['it is not known yet which of the long lines belong together', 'match', 100, 2000, 100],
  ['their words are compared', 'match', 100, 2000, 8],
] as const)('no more lines are read once the time is up, also if %s', (_, reading, count, length, cost) => {
  // On a busy computer each line takes a while.
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const strings = String.prototype as unknown as Record<string, (how: unknown) => unknown>;
  const read = strings[reading]!;
  vi.spyOn(strings, reading).mockImplementation(function (this: string, how) {
    if (this.length > 20 && how !== 'NFC') now += cost;
    return read.call(this, how);
  });
  const text = (word: string) => Array.from({ length: count }, (_, index) => `${index} ${'дума '.repeat(length)}${word}`).join('\n');
  const { rows } = compare(text('старо'), text('ново'), exact)!;
  expect(now).toBeGreaterThanOrEqual(2000);
  expect(now).toBeLessThan(2000 + 5 * cost);
  // It costs only detail: every line is still there, and marked.
  for (const side of ['left', 'right'] as const) {
    expect(rows.map((row) => row[side]).filter((line) => line !== null).map(({ number }) => number)).toEqual(Array.from({ length: count }, (_, index) => index + 1));
  }
  expect(rows.map(({ kind }) => kind)).not.toContain('same');
});

test('a block of very many lines is taken in whole', () => {
  const lines = Array.from({ length: 300_000 }, (_, index) => `ред ${index}`);
  const result = compare(lines.join('\n'), 'нещо съвсем друго', exact)!;
  expect(result).toMatchObject({ removed: 300_000, added: 1, changed: 0 });
  expect(result.rows).toHaveLength(300_001);
});

test('a long line with its words in another order does not hold up the page', () => {
  const words = Array.from({ length: 12_000 }, (_, index) => `дума${index}`);
  const left = words.join(' ');
  const right = words.map((_, index) => words[(index * 7919) % words.length]!).join(' ');
  const start = performance.now();
  const { rows } = compare(`начало\n${left}\nкрай`, `начало\n${right}\nкрай`, exact, 100)!;
  expect(performance.now() - start).toBeLessThan(1000);
  // Without the detail, but as the edit it is, and with nothing lost.
  expect(rows.map((row) => row.kind)).toEqual(['same', 'changed', 'same']);
  expect(text(rows[1]!.left)).toBe(left);
  expect(text(rows[1]!.right)).toBe(right);
  expect(marked(rows[1]!.right)).toEqual([right]);
});

// The two words begin or end alike, so marks on single letters would look different.
test.each([
  ['Chinese', '我们[明天]在北京开会', '我们[后天]在北京开会'],
  ['Japanese', '駅で[電話]を待っています', '駅で[電車]を待っています'],
  ['Japanese, with a long vowel mark', '朝はいつも[コーヒー]を飲みます', '朝はいつも[ビール]を飲みます'],
  ['Japanese, after a word that the dictionary cuts in two only in one of the lines', 'クライアント[アプリ]の設定を開く', 'クライアント[証明書]の設定を開く'],
  ['Thai', 'ฉันชอบกิน[มะม่วง]มาก', 'ฉันชอบกิน[มะนาว]มาก'],
  ['Lao', 'ຂ້ອຍໄປ[ໂຮງຮຽນ]ທຸກມື້', 'ຂ້ອຍໄປ[ໂຮງແຮມ]ທຸກມື້'],
  ['Khmer', 'គាត់ចូលចិត្ត[កាសែត]', 'គាត់ចូលចិត្ត[កាហ្វេ]'],
  ['Burmese', 'အဖေ[မန္တလေး]မှာနေတယ်', 'အဖေ[မကွေး]မှာနေတယ်'],
])('a changed word is marked where no spaces divide the words: %s', (_, left, right) => expectMarks(left, right));

test.each([
  ['Chinese', '请在2024年[5]月1日前提交[PDF]文件。', '请在2024年[6]月1日前提交[Word]文件。'],
  ['Chinese, with one letter on each side', '第[5]章', '第[6]章'],
  ['Chinese, with spaces', '请在 2024 年 [5] 月 1 日前提交 [PDF] 文件。', '请在 2024 年 [6] 月 1 日前提交 [Word] 文件。'],
  ['Japanese', '[Wi-Fi]が切断されたため、[3]回目で中止しました', '[Bluetooth]が切断されたため、[4]回目で中止しました'],
  ['Thai', 'ประชุมวันที่ [5] เวลา 10.30 น. ที่ห้อง [A]', 'ประชุมวันที่ [6] เวลา 10.30 น. ที่ห้อง [B]'],
])('Latin words, digits and punctuation in such text are marked on their own: %s', (_, left, right) => expectMarks(left, right));

test('a line inserted between two changed ones does not upset them, without spaces between words too', () => {
  const { rows } = compare('我们明天在北京开会\n请带上护照和合同', '我们后天在北京开会\n会议室在三楼\n请带上护照和照片', exact)!;
  expect(rows.map((row) => [row.kind, marked(row.left), marked(row.right)])).toEqual([
    ['changed', ['明天'], ['后天']], ['added', undefined, []], ['changed', ['合同'], ['照片']],
  ]);
});

test.each([
  ['Bulgarian, with the same word again and again', 'да, да, да, да, да', 'да, ние бяхме там вчера'],
  ['Chinese', '我们明天在北京开会，请大家准时到会议室', '他的孩子在学校里学会了开车，天天都要出去玩'],
  ['Thai, full of the same vowels', 'ผู้เช่าต้องชำระค่าเช่าภายในวันแรกของเดือน', 'พรุ่งนี้อากาศดีเราจะพาลูกไปเดินเล่นที่สวนสาธารณะ'],
  // An old poem that uses every letter once, and the alphabet.
  ['Japanese, with all the same letters', 'いろはにほへとちりぬるをわかよたれそつねならむうゐのおくやまけふこえてあさきゆめみしゑひもせす',
    'あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわゐゑを'],
])('unrelated lines stay apart: %s', (_, left, right) => expect(kinds(left, right)).toEqual(['removed', 'added']));

test.each([
  ['Bulgarian', 'Наемът се плаща до [първо] число.', 'Наемът се плаща до [пето] число.'],
  ['Ukrainian, with an apostrophe that is a letter', 'У кошику [п\u02BCять] яблук', 'У кошику [п\u02BCятнадцять] яблук'],
  ['Spanish, with accents apart from the letters', 'La [nin\u0303a] lee un libro', 'La [nin\u0303era] lee un libro'],
  ['Vietnamese, with accents apart from the letters', 'Li\u0323ch [ho\u0323p] tuâ\u0300n na\u0300y', 'Li\u0323ch [ho\u0323c] tuâ\u0300n na\u0300y'],
  ['Arabic', 'الاجتماع يوم [الاثنين] في المكتب', 'الاجتماع يوم [الثلاثاء] في المكتب'],
  ['Hindi', 'बैठक [सोमवार] को सुबह होगी', 'बैठक [मंगलवार] को सुबह होगी'],
  ['Korean', '임차인은 매월 [1일에] 임대료를 지불합니다.', '임차인은 매월 [5일에] 임대료를 지불합니다.'],
  ['Korean, with Chinese characters', '[大韓民國은] 民主共和國이다.', '[大韓帝國은] 民主共和國이다.'],
  ['Korean, with Chinese characters on their own', '충무공 이순신([李舜臣])', '충무공 이순신([李純信])'],
  ['Korean, with Korean letters in only one of the lines', '[李舜臣] 1592', '[金舜信] 1592[ 장군]'],
  ['Korean, with a word that is not whole in a Chinese dictionary', '[朝鮮王朝] 1897', '[朝鮮總督府] 1897[ 년]'],
])('words with spaces between them are marked whole: %s', (_, left, right) => expectMarks(left, right));

test.each([
  ['a skin tone', 'Съгласен съм [👍\u{1F3FB}]', 'Съгласен съм [👍\u{1F3FD}]'],
  ['people joined into a family', 'Отиваме на море [👩\u200D👩\u200D👦]', 'Отиваме на море [👩\u200D👩\u200D👧]'],
  ['the two letters of a flag', 'Полет до София [🇧🇬]', 'Полет до София [🇧🇪]'],
  ['the tags of a flag', 'Мачът е в Кардиф, начало в осем [🏴\u{E0067}\u{E0062}\u{E0077}\u{E006C}\u{E0073}\u{E007F}]', 'Мачът е в Кардиф, начало в осем [🏴]'],
  ['the sign that gives a heart its color', 'Обичам [❤\uFE0F] София', 'Обичам [❤] София'],
  ['the frame of a key', 'Натисни [#\uFE0F\u20E3] за край', 'Натисни [*\uFE0F\u20E3] за край'],
  ['a vowel sign shown on its own', 'Гласната се пише така: [◌\u102B]', 'Гласната се пише така: [◌\u102C]'],
  ['letters joined into one', '[ශ්\u200Dරී] ලංකාව', '[ශ්\u200Dරි] ලංකාව'],
])('a mark does not cut a character in two: %s', (_, left, right) => expectMarks(left, right));

test('case and spaces can be ignored without spaces between words too', () => {
  const ignoring = { ignoreCase: true, ignoreSpaces: true };
  expect(kinds('下载 PDF  文件 ', '下载 pdf 文件', ignoring)).toEqual(['same']);
  expectMarks('请打开 PDF  文件并[保存]', '请打开 pdf 文件并[关闭]', ignoring);
  expectMarks('ดาวน์โหลดไฟล์ [PDF]  วัน[แรก]', 'ดาวน์โหลดไฟล์ [pdf]  วัน[สุดท้าย]');
});

const spacesIgnored = { ignoreCase: false, ignoreSpaces: true };

test.each([
  ['after a comma', 'a, b', 'a,b'],
  ['before a percent sign', 'Лихвата е 10 % на година', 'Лихвата е 10% на година'],
  ['inside brackets', '( a )', '(a)'],
  ['in the middle of a number', 'Наемът е 1 000 лв.', 'Наемът е 1000 лв.'],
  ['between any two letters', 'Д О Г О В О Р', 'ДОГОВОР'],
  ['at both ends', '\t а, б  ', 'а, б'],
  ['in Chinese', '甲 方 应 在 2024 年 签 字', '甲方应在2024年签字'],
  ['in Japanese, as wide as a letter', '契\u3000約\u3000書', '契約書'],
  ['in Khmer, with no width', 'គាត់\u200Bចូលចិត្ត\u200Bកាសែត', 'គាត់ចូលចិត្តកាសែត'],
])('where spaces are ignored, one is the same as none: %s', (_, left, right) => {
  const { rows } = compare(left, right, spacesIgnored)!;
  // Each side is shown with the spaces that it has.
  expect(rows.map((row) => [row.kind, text(row.left), text(row.right)])).toEqual([['same', left, right]]);
});

test.each([
  ['some words away', 'Наемът е 1 000 лв. [месечно] ( без ДДС )', 'Наемът е 1000 лв.[годишно] (без ДДС)'],
  ['right before it', 'Наемът е 1 000 [лева] на месец', 'Наемът е 1000 [евро] на месец'],
  ['right after it', 'За [април] 1 000 лева наем', 'За [май] 1000 лева наем'],
  ['in a number that is there once more', 'Общо 1 000 [1] [000] лева', 'Общо 1000 лева'],
  ['in Chinese', '请 在 合 同 上，于 5 日前[签字]', '请在合同上，于5日前 [盖章]'],
  ['in a Chinese heading with its letters set apart', '房 屋 租 赁 [合] [同]', '房屋租赁[协议]'],
  ['in Korean, between names in Chinese characters', '[金代表] 朴部長 李課長 (3 명)', '[崔代表] 朴部長 李課長 (3명)'],
  ['in Thai, with no width', 'ผู้\u200Bเช่า\u200Bต้อง\u200Bจ่าย\u200Bค่า\u200B[น้ำ]\u200Bทุก\u200Bเดือน', 'ผู้เช่าต้องจ่ายค่า[ไฟ]ทุกเดือน'],
])('where spaces are ignored, they are not taken for a part of a change: %s', (_, left, right) => expectMarks(left, right, spacesIgnored));

test('a Greek sigma is the same letter at the end of a word where case is ignored', () => {
  expect(kinds('Η εταιρεία ΕΛΤΑΣ.ΑΕ πληρώνει', 'Η εταιρεία ελτας.αε πληρώνει', { ignoreCase: true, ignoreSpaces: false })).toEqual(['same']);
});

const { Segmenter } = Intl;

/** The comparison as it is in a browser that has this for a dictionary. */
async function compareWith(dictionary: unknown): Promise<typeof compare> {
  vi.stubGlobal('Intl', Object.create(Intl, { Segmenter: { value: dictionary } }));
  vi.resetModules();
  return (await import('../src/compare.ts')).compare;
}

test.each([
  ['cannot look words up', undefined],
  ['has no dictionary for the language', class {
    segment = (run: string) => [{ index: 0, segment: run }];
  }],
])('a browser that %s compares letters, with all that belongs to them', async (_, dictionary) => {
  const poorer = await compareWith(dictionary);
  expectMarks('承租人应在每月[一]日以前向出租人支付租金', '承租人应在每月[五]日以前向出租人支付租金', exact, poorer);
  expectMarks('昨日は[𠮷]野家で昼ごはんを食べました', '昨日は[吉]野家で昼ごはんを食べました', exact, poorer);
  expectMarks('วันนี้ฉันกินข้าวผัด[ไก่]ที่บ้านเพื่อน', 'วันนี้ฉันกินข้าวผัด[ไข่]ที่บ้านเพื่อน', exact, poorer);
  expectMarks('ខ្ញុំចូលចិត្តញ៉ាំបាយជាមួយ[ត្រី]រាល់ថ្ងៃ', 'ខ្ញុំចូលចិត្តញ៉ាំបាយជាមួយ[សាច់]រាល់ថ្ងៃ', exact, poorer);
  expectMarks('ကျွန်တော်သည်[ရန်ကုန်]မြို့တွင်နေထိုင်သည်', 'ကျွန်တော်သည်[မန္တလေး]မြို့တွင်နေထိုင်သည်', exact, poorer);
});

test('a slow dictionary leaves time for matching the lines, and letters do for the rest', async () => {
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const slow = await compareWith(class extends Segmenter {
    override segment(run: string) {
      now += 200;
      return super.segment(run);
    }
  });
  const lines = (city: string) => Array.from({ length: 50 }, (_, index) => `${index}号会议在${city}举行`).join('\n');
  const { rows } = slow(lines('北京'), lines('南京'), exact)!;
  expect(rows.map((row) => row.kind)).toEqual(Array(50).fill('changed'));
  expect(rows.map((row) => marked(row.left)!.join())).toEqual(['北京', '北京', ...Array(48).fill('北')]);
});

test('a line so long that finding its words could take all the time is compared by letters', async () => {
  const unasked = await compareWith(class {
    segment = () => expect.unreachable();
  });
  const line = '我们明天在北京开会，请带上护照。'.repeat(1000);
  const { rows } = unasked(line, line.replace('北京', '南京'), exact)!;
  expect(rows.map((row) => [row.kind, marked(row.left), marked(row.right)])).toEqual([['changed', ['北'], ['南']]]);
});

test.each([
  // Some that nobody can see count as spaces. They are told apart from the ones beside them, which can be seen.
  ['\uFEFF', '\uFEFF[ ]', undefined, undefined],
  ['край\fначало на нова страница', 'край\f[  ]начало на нова страница', undefined, undefined],
  ['едно\uFEFFдве три четири', 'едно[ ]\uFEFF[ ]две три четири', undefined, undefined],
  ['\uFEFF', '\uFEFF[\uFEFF]', undefined, [{ character: '\uFEFF', kind: 'unseen' }]],
  // An accent has nothing here to stand on, and the mark on the left would be one that nobody can see.
  ['край [\u00AD]', 'край [\u00AD\u0301]', [{ character: '\u00AD', kind: 'unseen' }], undefined],
])('a mark is on what can be seen, or it says what is there: %j, %j', (left, right, oddLeft, oddRight) => {
  expectMarks(left, right);
  const [row] = compare(left.replace(/[[\]]/g, ''), right.replace(/[[\]]/g, ''), exact)!.rows;
  expect([row!.left!.odd, row!.right!.odd]).toEqual([oddLeft, oddRight]);
});

test.each([
  ['words', Segmenter],
  ['letters', undefined],
])('whatever the texts, compared by %s: nothing is lost, no character is cut in two, only what differs is marked', async (_, dictionary) => {
  const how = await compareWith(dictionary);
  let seed = 1;
  const random = (below: number) => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return (seed >>> 16) % below;
  };
  // Characters as a reader sees them. Those in a row share a part, so a mark could cut them in two. A stroke divides the characters of a word.
  const rows = [
    'а Б б', 'Σ|Α σ|α ς|α', 'e\u0301 e\u0300 p|e|n', '7 _ - .', '한 국', '我|们 北|京 京 。', '𠮷 野', '葛\u{E0100} 葛', 'か\u3099 か', 'カ ー', 'ﾊ\uFF9F ﾊ\uFF9E',
    'ก เ\u0E01 แ\u0E01 ก\u0E32 ก\u0E33 ก\u0E49 แ\u0E23|ก', '◌\u0E35 ◌\u0E34', 'ກ ເ\u0E81 ກ\u0EB0 ເຂົ້າ', 'ត ត្រ ត្ត ប៊\u200Cិ ប៊\u200Dិ ប៊\u200Dី', 'န န္တ န္ဒ ကို ကိ',
    '👍\u{1F3FB} 👍\u{1F3FD} 👍', '👩\u200D👩\u200D👧 👩\u200D👩\u200D👦 👩 👩\u200D', '🇧🇬 🇧🇪', '1\uFE0F\u20E3 2\uFE0F\u20E3 1', '❤\uFE0F ❤ ❤\uFE0F\u200D🔥', 'ශ්\u200Dරී ශ්\u200Dරි', 'र\u200C\u094D|य र',
    // What looks the same and is not, and what is the same in one piece and in several.
    'а a α', 'В в B b', 'k K \u212A k\u200D', '1 １ 1|１', 'ﬁ f|i', '; \u037E', '- \u2011 –', 'カ ｶ 力 ｶﾞ', '神 \uFA19', 'ي ی', '\u200B \u00AD \u200E \uFEFF \u200B|\u00AD', '\u200C \u200D \uFE0F \u034F \u200C|\u200D',
    'é e\u0301 е\u0301', 'й и\u0306', '한 \u1112\u1161\u11AB 하\u11AB 하',
  ].map((row) => row.split(' ').map((word) => word.split('|')));
  rows.push([[' '], [' ', ' '], ['\u3000'], ['\u00A0'], ['\t'], [' ', '\u00A0'], [' ', '\uFEFF']]);
  const any = <T>(list: T[]) => list[random(list.length)]!;
  const line = () => Array.from({ length: random(15) }, () => any(any(rows))).flat();
  const like = (character: string) => any(rows.find((row) => row.some((word) => word.join() === character)) ?? any(rows));
  const edited = (line: string[]) => line.flatMap((character) => [[], like(character), like(character), [character, ...any(any(rows))]][random(15)] ?? [character]);
  const whole = (lines: string[][]) => lines.map((line) => `${line.join('')}\n`).join('');
  /** Where the pieces of a line meet. */
  const seams = (pieces: string[]) => pieces.slice(1).map((_, index) => pieces.slice(0, index + 1).join('').length);

  // Every character turned into every other one that shares a part with it, and then whatever comes.
  const texts = rows.flatMap((row) => row.flatMap((old) => row.map((other) => [old, other].map((end) => [[...'същото преди това ', ...end]]))));
  for (let round = 0; round < 300; round++) {
    const left = Array.from({ length: random(7) }, line);
    texts.push([left, left.flatMap((old) => [[old], [edited(old)], [edited(old)], [line(), old], []][random(5)]!)]);
  }
  for (const [left = [], right = []] of texts) {
    for (const options of [exact, { ignoreCase: true, ignoreSpaces: false }, { ignoreCase: false, ignoreSpaces: true }]) {
      const result = how(whole(left), whole(right), options)!.rows;
      for (const [side, lines] of [['left', left], ['right', right]] as const) {
        const shown = result.flatMap((row) => row[side] ?? []);
        expect(shown.map((line) => [line.number, text(line)])).toEqual(lines.map((line, index) => [index + 1, line.join('')]));
        const cut = shown.filter(({ parts }, index) => {
          const between = new Set(seams(lines[index]!));
          return seams(parts.map((part) => part.text)).some((seam) => !between.has(seam));
        });
        expect(cut).toEqual([]);
      }
      const seen = (text: string) => {
        // Unicode would take the sign of kelvin, the Greek question mark and the Japanese form of a character for the usual ones, too.
        const whole = text.split(/([\u212A\u037E\uFA19])/).map((part, index) => (index % 2 === 1 ? part : part.normalize('NFC'))).join('');
        const counted = options.ignoreSpaces ? whole.replace(/[\s\u200B]+/g, '') : whole;
        return options.ignoreCase ? counted.toLowerCase().replaceAll('ς', 'σ') : counted;
      };
      for (const { kind, left, right } of result) {
        if (!left || !right) continue;
        const equal = seen(text(left)!) === seen(text(right)!);
        expect(kind).toBe(equal ? 'same' : 'changed');
        // What is called a change can be seen.
        expect(marked(left)!.length + marked(right)!.length > 0).toBe(!equal);
        const unmarked = (line: Line) => seen(line.parts.map((part) => (part.changed ? '' : part.text)).join(''));
        expect(unmarked(left)).toBe(unmarked(right));
        // Each mark can be seen as well: if there is nothing in it to see, it says what is there.
        const unseen = [left, right].flatMap((line) => line.parts.filter(({ changed, odd, text }) => changed && !odd && lookOf(text) === ''));
        expect(unseen).toEqual([]);
        for (const line of [left, right]) expect(line.parts.some(({ odd }) => odd)).toBe((line.odd ?? []).length > 0);
      }
    }
  }
});

test.each([
  ['with spaces between the words', ' ', ['ние', 'утре', 'в', 'Варна', 'Русе', 'среща', 'договор', 'подпис', 'срок', 'плащане']],
  ['without them', '', ['我们', '明天', '在', '北京', '上海', '开会', '合同', '签字', '期限', '付款']],
])('a long text %s is compared in time', { timeout: 60_000 }, (_, space, words) => {
  // Every line is another number, written with ten words for digits.
  const line = (index: number) => [...String(index).padStart(12, '3141592')].map((digit) => words[Number(digit)]).join(space);
  const lines = Array.from({ length: 60_000 }, (_, index) => line(index));
  // Every tenth stretch of 50 lines: where many change together, each of them is compared with all the others.
  const changed = lines.map((old, index) => (Math.floor(index / 50) % 10 === 5 ? line(index + 700_000) : old));
  const start = performance.now();
  // More time than there is on the page: on a busy computer it is the work that counts, not where it was broken off.
  expect(compare(lines.join('\n'), changed.join('\n'), exact, 30_000)).toMatchObject({ changed: 6000, added: 0, removed: 0 });
  expect(performance.now() - start).toBeLessThan(8000);
});
