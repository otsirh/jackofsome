import type { Texts } from './en.ts';

const texts: Texts = {
  copy: 'نسخ',
  copied: 'تم النسخ',
  copyFailed: 'لم يُنسخ',
  openFile: 'فتح ملف',
  opening: 'جارٍ الفتح…',
  clear: 'مسح',
  earlier: 'نصك السابق لم يُفقد.',
  bringBack: 'استعادة النص',
  show: 'عرض',
  close: 'إغلاق',
  notText: 'هذا ليس ملفًا نصيًا.',
  notOpened: 'تعذّر على هذا المتصفح فتح الملف. يُرجى إعادة تحميل الصفحة والمحاولة مجددًا. إذا لم ينفع ذلك، فيُرجى تحديث المتصفح أو استخدام متصفح آخر.',
  saveFirst: 'إذا كنت تعمل على شيء ما، فيُرجى حفظه قبل إعادة التحميل.',
  outdated: 'أُنشئ الملف من دون تغييراتك الأخيرة. نزِّله من جديد.',
  onlyTaken: (names: string, count: number) => `يمكن هنا فتح ${count > 1 ? 'ملفين فقط' : 'ملف واحد فقط'} في كل مرة. تُرك كل ما عدا ${names} جانبًا.`,
  others: (count: number) => `${count} أخرى`,
  fileFailures: {
    folder: 'هذا مجلد. يُرجى فتحه وإفلات الملف المطلوب منه.',
    nothing: 'لا يوجد في هذا المجلد ما يمكن فتحه هنا.',
    tooMany: 'في هذا المجلد والمجلدات التي بداخله ملفات كثيرة جدًا. يُرجى إفلات مجلد أصغر، أو الملفات المطلوبة فقط.',
    unreadable: 'تعذّرت قراءة الملف. ربما نُقل أو حُذف أو تغيّر بعد اختياره. يُرجى اختياره من جديد.',
  },
  fileList: {
    download: 'تنزيل',
    downloadAll: 'تنزيل الكل',
    packing: 'جارٍ التحضير…',
    packingFailed: 'تعذّر جمع الملفات معًا. يُرجى تنزيلها واحدًا تلو الآخر.',
    remove: 'إزالة',
    waiting: 'في الانتظار…',
    before: 'هذا الملف بالإعدادات السابقة.',
  },
  characters: {
    tab: 'مسافة جدولة',
    noBreak: (code: string) => `مسافة غير منقسمة (${code})`,
    space: (code: string) => `مسافة خاصة (${code})`,
    unseen: (code: string) => `رمز غير مرئي (${code})`,
    other: (code: string) => `رمز خاص (${code})`,
    wide: 'شكل عريض',
    narrow: 'شكل ضيق',
  },
};

export default texts;
