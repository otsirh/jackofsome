import { PDFDocument } from '@cantoo/pdf-lib';
import { expect, test } from 'vitest';
import { TextWriter } from '../src/engine/writer.ts';
import { loadFont } from './font-files.ts';

/*
 * A text that cannot be laid out cannot be written into the file. Here it is seen that whatever people write can be. That
 * the shapes are also in the right places is in `reading.test.ts`.
 */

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
  ['Bengali and Assamese', {
    words: 'রবীন্দ্রনাথ ঠাকুর আগে কিজিলর্ডা স্ক্রিন র\u200d্যাব এন্\u200dক উৎস দুঃখ চাঁদ কৌতূহল ৰাতি ঐক্য হৃদয় ক্ষুধা জ্ঞান',
    letters: 'ক খ গ ঘ ঙ চ ছ জ ঝ ঞ ট ঠ ড ঢ ণ ত থ দ ধ ন প ফ ব ভ ম য র ল শ ষ স হ ড় ঢ় য় ৰ ৱ অ আ ই এ ঐ ও ঔ ৎ ক্ষ ত্র র্ ্য \u200c \u200d',
    signs: `${between('\u0981', '\u0983')}\u09bc${between('\u09be', '\u09c4')}\u09c7\u09c8\u09cb\u09cc\u09cd\u09d7`,
  }],
  ['Punjabi', {
    words: 'ਗੁਰਪ੍ਰੀਤ ਸਿੰਘ ਅੰਮ੍ਰਿਤਸਰ ਪੱਗ ਚੜ੍ਹਦੀ ਖ਼ਾਲਸਾ ਫ਼ੌਜ ਸ੍ਵੈ ਉੱਚਾ ਇੰਦਰ ੴ',
    letters: 'ਕ ਖ ਗ ਘ ਙ ਚ ਛ ਜ ਝ ਞ ਟ ਠ ਡ ਢ ਣ ਤ ਥ ਦ ਧ ਨ ਪ ਫ ਬ ਭ ਮ ਯ ਰ ਲ ਵ ੜ ਸ ਹ ਸ਼ ਜ਼ ੳ ਅ ੲ ਆ ਉ ਊ ਏ ਓ ਕ੍ਰ ੍ਹ \u200c \u200d',
    signs: `${between('\u0a01', '\u0a03')}\u0a3c${between('\u0a3e', '\u0a42')}\u0a47\u0a48\u0a4b\u0a4c\u0a4d\u0a51\u0a70\u0a71\u0a75`,
  }],
  ['Gujarati', {
    words: 'રમેશ ક્ષત્રિય જ્ઞાન શ્રી વિદ્યાર્થી અઙ્ગુલિ હૃદય ઑફિસ કૅમેરા દુઃખ ર્\u200dક ૐ',
    letters: 'ક ખ ગ ઘ ઙ ચ છ જ ઝ ઞ ટ ઠ ડ ઢ ણ ત થ દ ધ ન પ ફ બ ભ મ ય ર લ ળ વ શ ષ સ હ અ આ ઇ ઈ ઍ એ ઑ ઓ ક્ષ ત્ર ર્ \u200c \u200d',
    signs: `${between('\u0a81', '\u0a83')}\u0abc${between('\u0abe', '\u0ac5')}${between('\u0ac7', '\u0ac9')}${between('\u0acb', '\u0acd')}\u0ae2\u0ae3`,
  }],
  ['Tamil', {
    words: 'முருகன் தமிழ்நாடு ஸ்ரீ க்ஷேமம் கொடு கோயில் கௌரி ஃபோன் ஜெயலலிதா நூல் து',
    letters: 'க ங ச ஜ ஞ ட ண த ந ன ப ம ய ர ற ல ள ழ வ ஶ ஷ ஸ ஹ அ ஆ இ ஈ உ எ ஐ ஒ ஔ ஃ க்ஷ ஸ்ர \u200c \u200d',
    signs: `\u0b82${between('\u0bbe', '\u0bc2')}${between('\u0bc6', '\u0bc8')}${between('\u0bca', '\u0bcd')}\u0bd7`,
  }],
  ['Telugu', {
    words: 'రాము క్రీస్తు శ్రీనివాస్ స్త్రీ విజ్ఞానం హైదరాబాద్ కృష్ణ దుఃఖం ఋషి ర్\u200dక',
    letters: 'క ఖ గ ఘ ఙ చ ఛ జ ఝ ఞ ట ఠ డ ఢ ణ త థ ద ధ న ప ఫ బ భ మ య ర ఱ ల ళ వ శ ష స హ అ ఆ ఇ ఈ ఉ ఋ ఎ ఐ ఒ ఔ క్ష ర్ \u200c \u200d',
    signs: `${between('\u0c00', '\u0c03')}${between('\u0c3e', '\u0c44')}${between('\u0c46', '\u0c48')}${between('\u0c4a', '\u0c4d')}\u0c55\u0c56\u0c62\u0c63`,
  }],
  ['Kannada', {
    words: 'ರವಿ ಕರ್ನಾಟಕ ಸ್ವಿಟ್ಜರ್ಲ್ಯಾಂಡ್ ಮಾರ್ಕ್ಯುಸಸ್ ಶ್ರೀ ಕೃಷ್ಣ ಕೊಡಗು ದುಃಖ ರ\u200d್ಯಾಂಕ್ ರ್\u200dಯಾ',
    letters: 'ಕ ಖ ಗ ಘ ಙ ಚ ಛ ಜ ಝ ಞ ಟ ಠ ಡ ಢ ಣ ತ ಥ ದ ಧ ನ ಪ ಫ ಬ ಭ ಮ ಯ ರ ಲ ಳ ವ ಶ ಷ ಸ ಹ ಅ ಆ ಇ ಈ ಉ ಋ ಎ ಐ ಒ ಔ ಕ್ಷ ರ್ \u200c \u200d',
    signs: `${between('\u0c81', '\u0c83')}\u0cbc${between('\u0cbe', '\u0cc4')}${between('\u0cc6', '\u0cc8')}${between('\u0cca', '\u0ccd')}\u0cd5\u0cd6\u0ce2\u0ce3`,
  }],
  ['Malayalam', {
    words: 'രാജൻ കേരളം യ്ര യ്രെ ശ്രീ സ്ത്രീ കൊച്ചി കൗതുകം ക്ഷേത്രം കണ്ണൂർ എന്റെ പാല് ഹൃദയം',
    letters: 'ക ഖ ഗ ഘ ങ ച ഛ ജ ഝ ഞ ട ഠ ഡ ഢ ണ ത ഥ ദ ധ ന പ ഫ ബ ഭ മ യ ര റ ല ള ഴ വ ശ ഷ സ ഹ അ ആ ഇ ഉ എ ഒ ൺ ൻ ർ ൽ ൾ ക്ഷ ്ര ്യ \u200c \u200d',
    signs: `${between('\u0d00', '\u0d03')}\u0d3b\u0d3c${between('\u0d3e', '\u0d44')}${between('\u0d46', '\u0d48')}${between('\u0d4a', '\u0d4d')}\u0d57\u0d62\u0d63`,
  }],
  ['Sinhala', {
    words: 'සුනිල් ශ්\u200dරී ධර්\u200dමය ක්\u200dරමය විද්\u200dයාව කෞතුක දුඃඛ කොළඹ කෝට්ටේ ඥානය',
    letters: 'ක ඛ ග ඝ ඞ ඟ ච ඡ ජ ඣ ඤ ඥ ට ඨ ඩ ඪ ණ ඬ ත ථ ද ධ න ඳ ප ඵ බ භ ම ඹ ය ර ල ව ශ ෂ ස හ ළ ෆ අ ආ ඇ ඉ උ එ ඔ ර්\u200d ්\u200dය ්\u200dර \u200c \u200d',
    signs: `${between('\u0d81', '\u0d83')}\u0dca${between('\u0dcf', '\u0dd4')}\u0dd6${between('\u0dd8', '\u0ddf')}\u0df2\u0df3`,
  }],
  ['Thai', {
    words: 'สมชาย น้ำผึ้ง กรุงเทพฯ ปู่ ฤๅษี ศักดิ์สิทธิ์ เก้าอี้ ญี่ปุ่น ฐานุกรม ผู้ใหญ่ โต๊ะ จ๋า บฺุ',
    letters: 'ก ข ค ฆ ง จ ฉ ช ซ ฌ ญ ฎ ฏ ฐ ฑ ฒ ณ ด ต ถ ท ธ น บ ป ผ ฝ พ ฟ ภ ม ย ร ฤ ล ฦ ว ศ ษ ส ห ฬ อ ฮ ะ า เ แ โ ใ ไ ๅ ๆ ฯ',
    signs: `\u0e31\u0e33${between('\u0e34', '\u0e3a')}${between('\u0e47', '\u0e4e')}`,
  }],
  ['Lao', {
    words: 'ສົມສັກ ນ້ຳ ວຽງຈັນ ປະເທດລາວ ເຂົ້າ ຫຼວງ ໝູ ໜ້າ ໂຮງຮຽນ',
    letters: 'ກ ຂ ຄ ງ ຈ ສ ຊ ຍ ດ ຕ ຖ ທ ນ ບ ປ ຜ ຝ ພ ຟ ມ ຢ ຣ ລ ວ ຫ ອ ຮ ໜ ໝ ະ າ ຽ ເ ແ ໂ ໃ ໄ ໆ ຯ',
    signs: `\u0eb1\u0eb3${between('\u0eb4', '\u0ebc')}${between('\u0ec8', '\u0ecd')}`,
  }],
  ['Khmer', {
    words: 'សុខា ខ្មែរ ភ្នំពេញ កម្ពុជា ស្ត្រី ញ៉ាំ ប៊ិច គ្រូ ចិត្ត ព្រះ គើត បៀ ក្រឡាញ់ អង្គុលី',
    letters: 'ក ខ គ ឃ ង ច ឆ ជ ឈ ញ ដ ឋ ឌ ឍ ណ ត ថ ទ ធ ន ប ផ ព ភ ម យ រ ល វ ស ហ ឡ អ ឥ ឧ ឫ ឯ ឱ ្រ ្យ ្វ ្ញ \u200c \u200d',
    signs: `${between('\u17b6', '\u17d1')}\u17d3\u17dd`,
  }],
  ['Georgian', {
    words: 'გიორგი ნინო თბილისი ᲒᲘᲝᲠᲒᲘ ႢႨႭႰႢႨ ⴂⴈⴍⴐⴂⴈ ჰჲჳჴჵ',
    letters: 'ა ბ გ დ ე ვ ზ თ ი კ ლ მ ნ ო პ ჟ რ ს ტ უ ფ ქ ღ ყ შ ჩ ც ძ წ ჭ ხ ჯ ჰ Ა Ბ Ⴀ ⴀ ჻',
    signs: '\u0301\u0304\u0308',
  }],
  ['Armenian', {
    words: 'Արամ Հայաստան Երևան ՄԵԾԱՏԱՌ և մեծ՞ ո՛չ ոհ՜ ﬓ ﬔ',
    letters: 'ա բ գ դ ե զ է ը թ ժ ի լ խ ծ կ հ ձ ղ ճ մ յ ն շ ո չ պ ջ ռ ս վ տ ր ց ւ փ ք օ ֆ և Ա Բ Հ ﬓ ﬗ',
    signs: '\u0301\u0304\u0308',
  }],
  ['Amharic and Tigrinya', {
    words: 'አበበ በቀለ ኢትዮጵያ ትግርኛ ቋንቋ ኳስ ፳፻፲፰ ዓ.ም። ሰላም፡ልዑል ጐጃም',
    letters: 'ሀ ሁ ሂ ሃ ለ ሐ መ ሠ ረ ሰ ሸ ቀ ቋ በ ቨ ተ ቸ ኀ ነ ኘ አ ከ ኳ ኸ ወ ዐ ዘ ዠ የ ደ ጀ ገ ጐ ጠ ጨ ጰ ጸ ፀ ፈ ፐ ፩ ፲ ፻ ። ፡',
    signs: '\u135d\u135e\u135f',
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
