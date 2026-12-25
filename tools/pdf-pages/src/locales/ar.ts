import type { Texts } from './en.ts';
import { plural } from '@jackofsome/kit';

const texts: Texts = {
  dropTitle: 'أفلِت ملفات PDF والصور هنا',
  choose: 'اختيار ملفات',
  local: 'تبقى الملفات في متصفحك ولا تُرفع أبدًا.',
  opening: 'جارٍ الفتح…',
  failures: {
    word: 'هذا ملف Word. يُرجى حفظه بصيغة PDF ثم إضافته مجددًا.',
    xfa: 'لا يفتح هذا النموذج إلا في Adobe Reader. يمكن طباعته من هناك إلى PDF ثم إضافة الملف الجديد.',
    'no-pages': 'لم يُعثر على أي صفحة في ملف PDF هذا. يُرجى إنشاؤه من جديد أو طلب ملف جديد ممن أرسله.',
    invalid: 'يتعذّر فتحه كملف PDF. قد يكون تالفًا أو من نوع آخر. إذا كان يفتح في برنامج آخر، فيمكن طباعته من هناك إلى PDF ثم إضافة الملف الجديد.',
    image: 'لا يستطيع هذا المتصفح فتح الصورة. يُرجى تجربة JPG أو PNG.',
  },
  add: 'إضافة ملفات',
  selectAll: 'تحديد الكل',
  selectNone: 'إلغاء التحديد',
  selected: (count: number) => `المحدد: ${count}`,
  rotate: 'تدوير',
  remove: 'حذف',
  keep: 'إبقاء المحدد فقط',
  undo: 'تراجع',
  redo: 'إعادة',
  download: 'تنزيل PDF',
  saving: 'جارٍ الحفظ…',
  hint: 'اسحب الصفحات لإعادة ترتيبها. على الهاتف، اضغط مطولًا ثم اسحب.',
  empty: 'لم تتبقَّ أي صفحات.',
  page: (number: number) => `الصفحة ${number}`,
  from: (name: string, page: number) => `${name}، ص ${page}`,
  earlier: 'نقل إلى موضع سابق',
  later: 'نقل إلى موضع لاحق',
  dragging: (count: number) => plural('ar', count, { zero: `${count} صفحة`, one: `${count} صفحة`, two: `${count} صفحتان`, few: `${count} صفحات`, many: `${count} صفحة`, other: `${count} صفحة` }),
  digitallySigned: 'يحمل أحد الملفات توقيعًا رقميًا. سيظل ظاهرًا في الملف الجديد لكنه لن يكون صالحًا.',
  unlocked: 'لن يكون للملف المنزَّل كلمة مرور. يُرجى الانتباه لمن ترسله إليه.',
  saveFailed: 'تعذّر حفظ الملف. صفحاتك لا تزال هنا.',
  sourceFailed: (name: string) => `تعذّر تضمين الملف ${name}. يُرجى حذف صفحاته والمحاولة مجددًا.`,
  unsaved: 'لم تُنزَّل صفحاتك بعد. هل تريد تجاهلها؟',
};

export default texts;
