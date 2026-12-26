import type { Texts } from './en.ts';

const texts: Texts = {
  left: 'पुराना वर्शन',
  right: 'नया वर्शन',
  placeholder: 'यहाँ टेक्स्ट पेस्ट करें या फ़ाइल छोड़ें',
  swap: 'अदला-बदली करें',
  ignoreCase: 'बड़े-छोटे अक्षरों का फ़र्क़ अनदेखा करें',
  ignoreSpaces: 'स्पेस अनदेखा करें',
  split: 'अगल-बगल',
  unified: 'एक कॉलम',
  empty: 'अंतर देखने के लिए दोनों तरफ़ टेक्स्ट डालें।',
  identical: 'दोनों टेक्स्ट बिल्कुल एक जैसे हैं।',
  equivalent: 'दिखाने लायक कोई अंतर नहीं है। टेक्स्ट में सिर्फ़ लाइन के अंत का या आपकी अनदेखी की गई चीज़ों का फ़र्क़ है।',
  none: 'दिखाने लायक कोई अंतर नहीं है।',
  inPieces: (letter: string, lines: string) => `“${letter}” जैसे कुछ अक्षर एक वर्शन में एक ही वर्ण से बने हैं और दूसरे में कई वर्णों से (नए वर्शन की लाइनें: ${lines})। पढ़ने में वे एक जैसे हैं, लेकिन कोई प्रोग्राम उनमें फ़र्क़ कर सकता है।`,
  besides: 'इसके अलावा, टेक्स्ट में सिर्फ़ लाइन के अंत का या आपकी अनदेखी की गई चीज़ों का फ़र्क़ है।',
  tooDifferent: 'ये टेक्स्ट इतने बड़े और अलग हैं कि यहाँ तुलना नहीं हो सकती। इनका कोई छोटा हिस्सा आज़माएँ।',
  summary: (changed: number, added: number, removed: number) =>
    [
      changed && `${changed} ${changed === 1 ? 'लाइन बदली' : 'लाइनें बदलीं'}`,
      added && `${added} ${added === 1 ? 'जोड़ी गई' : 'जोड़ी गईं'}`,
      removed && `${removed} ${removed === 1 ? 'हटाई गई' : 'हटाई गईं'}`,
    ].filter(Boolean).join(', '),
  folded: (count: number) => `${count} और बिना बदलाव वाली ${count === 1 ? 'लाइन' : 'लाइनें'} दिखाएँ`,
  more: (count: number) => `${count} और ${count === 1 ? 'लाइन' : 'लाइनें'} दिखाएँ`,
  unchanged: (count: number) => `बिना बदलाव वाली ${count} ${count === 1 ? 'लाइन' : 'लाइनें'}`,
  missing: (count: number) => `${count} और ${count === 1 ? 'लाइन प्रिंट नहीं हुई' : 'लाइनें प्रिंट नहीं हुईं'}`,
  kinds: { changed: 'बदली गई', added: 'जोड़ी गई', removed: 'हटाई गई' },
};

export default texts;
