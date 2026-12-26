import type { Texts } from './en.ts';
import { plural } from '@jackofsome/kit';

const texts: Texts = {
  input: 'JSON',
  placeholder: 'الصق JSON أو أفلِت ملفًا هنا',
  tree: 'شجرة',
  formatted: 'منسّق',
  minified: 'سطر واحد',
  download: 'تنزيل',
  hint: 'انقر على سطر لنسخ مساره أو قيمته.',
  copyPath: 'نسخ المسار',
  copyValue: 'نسخ القيمة',
  empty: 'سيظهر JSON المنسّق هنا.',
  valid: 'JSON صالح',
  duplicates: (keys: string) => `مفاتيح مكررة داخل كائن واحد: ${keys}. تحتفظ معظم البرامج بالقيمة الأخيرة فقط.`,
  where: (line: number, column: number) => `السطر ${line}، العمود ${column}`,
  show: 'إظهار في النص',
  more: (count: number) => `عرض ${count} أخرى`,
  missing: (count: number) => `لم تُطبع ${count} أخرى`,
  beginning: 'هذه بداية النص فقط. للحصول عليه كاملًا استخدم «نسخ» أو «تنزيل».',
  moreText: 'عرض المزيد',
  count: {
    object: (n: number) => plural('ar', n, { zero: `${n} مفتاح`, one: `${n} مفتاح`, two: `${n} مفتاحان`, few: `${n} مفاتيح`, many: `${n} مفتاحًا`, other: `${n} مفتاح` }),
    array: (n: number) => plural('ar', n, { zero: `${n} عنصر`, one: `${n} عنصر`, two: `${n} عنصران`, few: `${n} عناصر`, many: `${n} عنصرًا`, other: `${n} عنصر` }),
  },
  expand: 'توسيع',
  collapse: 'طي',
  root: 'الكل',
  problems: {
    empty: () => '',
    'unexpected-end': () => 'ينتهي النص قبل اكتمال JSON. ينقص قوس إغلاق أو قيمة.',
    unexpected: (found: string) => `لا يمكن أن يأتي «${found}» هنا.`,
    'trailing-comma': () => 'توجد فاصلة زائدة بعد العنصر الأخير.',
    'missing-comma': () => 'تنقص فاصلة قبل هذا الموضع.',
    'missing-colon': () => 'تنقص نقطتان بين المفتاح وقيمته.',
    'single-quotes': (found: string) => `علامة الاقتباس ${found} لا تصلح في JSON. المطلوب علامة اقتباس مزدوجة مستقيمة: "`,
    'unquoted-key': () => 'يجب أن يكون المفتاح بين علامتي اقتباس مزدوجتين.',
    comment: () => 'لا يمكن أن يحتوي JSON على تعليقات.',
    'unclosed-string': () => 'ليس لهذا النص علامة اقتباس ختامية في السطر نفسه.',
    'control-character': () => 'يحتوي النص على مسافة جدولة أو رمز آخر غير مرئي. يُكتب على هيئة \\t أو ما شابه.',
    'bad-escape': () => 'تركيبة غير صالحة بعد \\. أما الشرطة المائلة العكسية نفسها فتُكتب \\\\.',
    'bad-number': () => 'هذا الرقم غير مكتوب بشكل صحيح.',
    'extra-content': () => 'يوجد نص إضافي بعد نهاية JSON.',
    'too-deep': () => 'التداخل أعمق من أن يُعرض هنا.',
  },
};

export default texts;
