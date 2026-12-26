import { PDFDocument } from '@cantoo/pdf-lib';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test } from 'vitest';
import type { FontId } from '../src/engine/scripts.ts';
import { TextWriter } from '../src/engine/writer.ts';

/*
 * A text that cannot be laid out cannot be written into the file. Here it is seen that whatever people write can be. That
 * the shapes are also in the right places is in `reading.test.ts`.
 */

const require = createRequire(import.meta.url);
const FONT_FILES: Record<FontId, string> = {
  base: 'arimo/400Regular/Arimo_400Regular.ttf',
  arabic: 'noto-sans-arabic/400Regular/NotoSansArabic_400Regular.ttf',
  devanagari: 'noto-sans-devanagari/400Regular/NotoSansDevanagari_400Regular.ttf',
  sc: 'noto-sans-sc/400Regular/NotoSansSC_400Regular.ttf',
  jp: 'noto-sans-jp/400Regular/NotoSansJP_400Regular.ttf',
  kr: 'noto-sans-kr/400Regular/NotoSansKR_400Regular.ttf',
};
const loadFont = async (id: FontId) => new Uint8Array(readFileSync(require.resolve(`@expo-google-fonts/${FONT_FILES[id]}`)));
const writer = await TextWriter.create(await PDFDocument.create(), loadFont, 'en');

interface Script {
  /** As people write them, some with every sign that there is. */
  words: string;
  /** What other words are made of here, by chance. Some letters become one shape, and some take two. */
  letters: string;
  /** What can be on a letter, or beside it. */
  signs: string;
}
const between = (first: string, last: string) =>
  String.fromCodePoint(...Array.from({ length: last.codePointAt(0)! - first.codePointAt(0)! + 1 }, (_, index) => first.codePointAt(0)! + index));

test.each<[string, Script]>([
  ['Arabic', {
    words: 'بِسْمِ ٱللَّٰهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ عَبْدُ اللّٰهِ وَاللّٰهِ لِلّٰهِ بِاللّٰهِ عبداللّٰه مُحَمَّدٌ فَاطِمَةُ الزَّهْرَاءُ عُثْمَانَ أُمُّ كُلْثُومٍ مَسْؤُولٌ شَيْئًا آمَنَ الإِسْلَامُ',
    letters: 'ا آ أ إ ٱ ب ت ث ج ح خ د ذ ر ز س ش ص ض ط ظ ع غ ف ق ك ل م ن ه و ؤ ي ئ ى ة ء ـ لا لله الله اللّٰه ﷲ ﷺ \u200c \u200d',
    signs: `${between('\u064b', '\u0658')}\u0670${between('\u06d6', '\u06dc')}\u06e1\u06e5\u06e6`,
  }],
  ['Persian, Urdu and Kazakh', {
    words: 'خانهٔ می\u200cخواهم حتیٰ مؤمناً سیّد اللّٰہِ رحمۃ اُردُو پاکِستان ٹھیک چھوٹا نہیں ٵ ٶ ٷ ٸ',
    letters: 'ا آ پ چ ژ گ ک ی ے ہ ھ ۀ ۂ ۃ ں ٹ ڈ ڑ ٵ ٶ ٷ ٸ اللّٰہ لا \u200c',
    signs: '\u064b\u064e\u064f\u0650\u0651\u0652\u0654\u0656\u0657\u0670',
  }],
  ['Hebrew', {
    words: 'שָׁלוֹם בְּרֵאשִׁית יִשְׂרָאֵל מֹשֶׁה אִשָּׁה חֲנֻכָּה כֹּהֵן יְרוּשָׁלַ\u034fִם יְרוּשָׁלִַם צׇהֳרַיִם אֲדֹנָי מִצְוֺת לָךְ',
    letters: 'א ב ג ד ה ו ז ח ט י כ ך ל מ ם נ ן ס ע פ ף צ ץ ק ר ש ת ײ ﬠ שׁ',
    signs: `${between('\u0591', '\u05bd')}\u05bf\u05c1\u05c2\u05c4\u05c5\u05c7`,
  }],
  ['Hindi and Marathi', {
    words: 'हिन्दी क्षत्रिय विद्यार्थीं ज्ञानेश्वर र्\u200dय ऱ्हास लॅपटॉप काॅलेज दुःख हूँ श्रृंगार क़ाज़ी ॐ',
    letters: 'क ख ग घ ङ च छ ज झ ञ ट ठ ड ढ ण त थ द ध न प फ ब भ म य र ल ळ व श ष स ह अ आ इ ई उ ऊ ऋ ए ऐ ओ औ ऍ ऑ क्ष ज्ञ त्र श्र र् \u200c \u200d',
    signs: `${between('\u0900', '\u0903')}\u093c${between('\u093e', '\u094d')}\u0951\u0952`,
  }],
  ['Latin letters', {
    words: 'Ångström Nguyễn Thị Ánh Dvořák Łukasz Şükrü İstanbul naïve Zürich J\u0301 x\u0302 ĳ',
    letters: 'a b c d e f g h i j k l m n o p q r s t u v w x y z A E I J O U ı ȷ ø ł đ ß æ ơ ư ff fi ffl',
    signs: between('\u0300', '\u0345'),
  }],
  ['Greek and Cyrillic', {
    words: 'Ἀθῆναι ᾠδή Ἑλλάς Ελλάδα Йордан Ѝ Ґалаґан Їжак пра\u0301во',
    letters: 'α β γ ε η ι κ ο ρ σ ς υ ω Α Ε Η Ι Ο Υ Ω а е и о у ъ ю я ы э й ї ћ ј А Е И О У Я',
    signs: '\u0300\u0301\u0302\u0304\u0306\u0308\u0311\u0313\u0314\u0342\u0345\u0483\u0487',
  }],
  ['Japanese', {
    words: '山田太郎 がぎぐ か\u3099き\u3099 ハ\u309aン 葛\u{e0100}城 か\u309a ㇷ\u309a ー 々',
    letters: 'あ い う え お か き く け こ さ た は ひ ふ へ ほ ア ウ カ ケ ツ ト ハ ホ ㇷ ワ ヽ ゝ 葛 辻 ー',
    signs: '\u3099\u309a\ufe00\u{e0100}\u{e0101}\u0300\u0301',
  }],
  ['Korean', {
    words: `홍길동 김민수 ${'홍길동'.normalize('NFD')} 뷁 ㄱㄴ \u1112\u119e\u11ab`,
    letters: `가 힣 뷁 ${[...between('\u1100', '\u1112'), ...between('\u1161', '\u1175'), ...between('\u11a8', '\u11c2')].join(' ')} \u115f \u1160 \u119e`,
    signs: '\u11a8\u11ab\u11af\u11bc\u11f0\u1161\u302e\u302f',
  }],
  ['Chinese', {
    words: '王小明 陳大文 张伟 ㄅㄆˇ ㄓㄨˋ 〇 𠮷野家 﨑',
    letters: '王 陳 张 葛 骨 直 𠮷 﨑 ㄅ ㄓ ㄨ ㄞ 〇 、 「',
    signs: '\ufe00\u{e0100}\u0301\u0307\u302a\u302b\u302c\u302d',
  }],
])('%s: every word can be laid out, with signs in any number and order', async (_, { words, letters, signs }) => {
  let seed = 1;
  const random = (below: number) => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    return (seed >> 16) % below;
  };
  const oneOf = (list: string[]) => list[random(list.length)]!;
  const several = (most: number, of: () => string) => Array.from({ length: random(most + 1) }, of).join('');
  const made = Array.from({ length: 400 }, () => several(3, () => oneOf(letters.split(' ')) + several(3, () => oneOf([...signs]))));

  const faults: string[] = [];
  for (const text of [...words.split(' '), ...made]) {
    const codes = [...text].map((char) => char.codePointAt(0)!.toString(16)).join(' ');
    expect(await writer.prepare([text]), codes).toEqual([]);
    try {
      for (const { font, glyphs, places, width } of writer.layout(text).runs) {
        const em = 1000 / font.unit;
        for (const { id, x, y } of glyphs.flatMap(({ parts }, index) => parts.map((part) => ({ ...part, x: places[index]! + part.x })))) {
          if (id === 0) faults.push(`${codes}: a shape is missing`);
          if (!(x > -em && x < width + em && Math.abs(y) < 2 * em)) faults.push(`${codes}: a shape is at ${x}, ${y}`);
        }
      }
    } catch (error) {
      faults.push(`${codes}: ${error}`);
    }
  }
  expect(faults).toEqual([]);
});
