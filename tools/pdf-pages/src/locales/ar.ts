import type { Texts } from './en.ts';
import { plural } from '@jackofsome/kit';

/** The pages of a list. Two of them have a form of their own. */
const pagesOf = (count: number) => (count > 2 ? 'الصفحات' : count === 2 ? 'الصفحتين' : 'الصفحة');

const texts: Texts = {
  dropTitle: 'أفلِت ملفات PDF والصور هنا',
  choose: 'اختيار ملفات',
  local: 'تبقى الملفات في متصفحك ولا تُرفع أبدًا.',
  opening: 'جارٍ الفتح…',
  goOnWithout: (count: number) => (count > 1 ? 'المتابعة بدونها' : 'المتابعة بدونه'),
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
  turned: 'تم التدوير إلى اليمين.',
  remove: 'حذف',
  removed: 'تم الحذف.',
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
  dragging: (count: number) => plural('ar', count, { zero: `${count} صفحة`, one: `${count} صفحة`, two: 'صفحتان', few: `${count} صفحات`, many: `${count} صفحة`, other: `${count} صفحة` }),
  digitallySigned: 'يحمل أحد الملفات توقيعًا رقميًا. لن يكون صالحًا في الملف الجديد حتى لو ظل ظاهرًا فيه.',
  unlocked: 'لن يكون للملف المنزَّل كلمة مرور. يُرجى الانتباه لمن ترسله إليه.',
  attached: (names: string, count: number) => (count === 1
    ? `يوجد ملف مرفق لا يظهر في أي صفحة: ${names}. لن يُضاف إلى الملف الجديد إلا إذا اخترت تضمينه، لأنه قد يكشف ما كان في صفحة محذوفة.`
    : `توجد ملفات مرفقة لا تظهر في أي صفحة: ${names}. لن تُضاف إلى الملف الجديد إلا إذا اخترت تضمينها، لأنها قد تكشف ما كان في صفحة محذوفة.`),
  include: 'التضمين في الملف الجديد',
  saveFailed: 'تعذّر حفظ الملف. صفحاتك لا تزال هنا.',
  sourceFailed: (name: string) => `تعذّر تضمين الملف ${name}. يُرجى حذف صفحاته والمحاولة مجددًا.`,
  stillThere: (pages: string, count: number) => `لا يزال في ${pagesOf(count)} ${pages} جزء من صفحة محذوفة. لا يظهر هذا الجزء، لكن من يحصل على الملف يمكنه استخراجه.`,
  asPicture: 'إذا حُفظت الصفحة كصورة فإنها تبدو كما هي ولا تحمل شيئًا آخر. لكن لن يمكن بعد ذلك تحديد نصها، ولن تعمل روابطها.',
  savePicture: 'الحفظ كصورة',
  downloadAnyway: 'التنزيل كما هو',
  shareAnyway: 'المشاركة كما هو',
  unsaved: 'لم تُنزَّل صفحاتك بعد. هل تريد تجاهلها؟',
};

export default texts;
