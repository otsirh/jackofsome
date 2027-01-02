import type { Texts } from './en.ts';

const removeBackground = 'إزالة الخلفية البيضاء';
const move = `استخدم مفاتيح الأسهم للتحريك، ومع Shift بخطوات أكبر. ينقلك Tab إلى أزرار الحجم. يحذفه مفتاح Delete، ويعيدك Esc إلى الأدوات.`;
const shorten = 'اختصره، أو اختر «نص» واكتب الباقي خارج الحقل.';

/** The pages of a list. Two of them have a form of their own. */
const pagesOf = (count: number) => (count > 2 ? 'الصفحات' : count === 2 ? 'الصفحتين' : 'الصفحة');
/** The same for fields. */
const fieldsOf = (count: number) => (count > 2 ? 'هذه الحقول' : count === 2 ? 'هذين الحقلين' : 'هذا الحقل');

const texts: Texts = {
  dropTitle: 'أفلِت ملف PDF هنا',
  choose: 'اختيار ملف PDF',
  local: 'يبقى الملف في متصفحك ولا يُرفع أبدًا.',
  opening: 'جارٍ الفتح…',
  openErrors: {
    invalid: 'يتعذّر فتح هذا الملف كملف PDF. قد يكون تالفًا أو من نوع آخر. إذا كان يفتح في برنامج آخر، فيمكن طباعته من هناك إلى PDF ثم تجربة الملف الجديد.',
    word: 'هذا ملف Word. يُرجى فتحه في Word أو Pages أو مستندات Google وحفظه بصيغة PDF ثم إفلاته هنا.',
    xfa: 'هذا نموذج XFA، ولا يفتحه إلا Adobe Reader. يمكن طباعته من هناك إلى PDF ثم تجربة الملف الجديد.',
    'no-pages': 'لم يُعثر على أي صفحة في ملف PDF هذا. يُرجى إنشاؤه من جديد أو طلب ملف جديد ممن أرسله.',
  },
  cancel: 'إلغاء',

  select: 'تحديد',
  text: 'نص',
  check: 'علامة صح',
  cross: 'علامة خطأ',
  date: 'التاريخ',
  sign: 'التوقيع',
  changeSignature: 'تغيير التوقيع',
  undo: 'تراجع',
  redo: 'إعادة',
  zoomIn: 'تكبير',
  zoomOut: 'تصغير',
  zoomFit: 'ملاءمة العرض',
  download: 'تنزيل PDF',
  preparing: 'جارٍ التحضير…',
  loadingFont: 'جارٍ تحميل الخط…',
  otherFile: 'ملف آخر',
  page: (n: number) => `الصفحة ${n}`,
  smaller: 'أصغر',
  larger: 'أكبر',
  remove: 'حذف',
  resize: 'تغيير الحجم',
  signHere: 'التوقيع هنا',
  signatureItem: 'التوقيع',

  hints: {
    fields: 'املأ حقول النموذج. للكتابة خارجها، اختر «نص».',
    text: 'انقر حيث تريد الكتابة.',
    check: 'انقر حيث تريد علامة صح.',
    cross: 'انقر حيث تريد علامة خطأ.',
    date: 'انقر حيث تريد تاريخ اليوم.',
    select: 'انقر على عنصر أضفته لنقله أو تغييره.',
  },
  keys: {
    put: 'بدون فأرة: اضغط Enter ليظهر في الوسط.',
    select: 'بدون فأرة: انتقل إليه بمفتاح Tab.',
    typing: 'اضغط Esc عندما تنتهي.',
    text: `يفتح Enter النص. ${move}`,
    other: move,
  },
  removed: 'تم الحذف.',

  move: 'نقل',
  moveTo: {
    click: 'انقر الآن على المكان الجديد. اضغط Esc للإلغاء.',
    tap: 'انقر الآن على المكان الجديد.',
  },

  digitallySigned: 'يحمل هذا الملف توقيعًا رقميًا بالفعل. تغيير الملف يجعل ذلك التوقيع غير صالح.',
  unlocked: 'لن يكون للملف المنزَّل كلمة مرور. يُرجى الانتباه لمن ترسله إليه.',
  calculations: 'تُحسب بعض حقول هذا النموذج تلقائيًا. أما هنا فيجب ملؤها يدويًا.',
  notCalculated: (fields: string, count: number) => `تعذّر على النموذج حساب ${fieldsOf(count)}: ${fields}. يُرجى ${count > 2 ? 'ملؤها' : count === 2 ? 'ملؤهما' : 'ملؤه'} يدويًا.`,
  refused: (fields: string, count: number) => `لا يقبل النموذج ما أدخلته في ${fieldsOf(count)}: ${fields}. يبقى كما كتبته، لكنه لا يدخل في الحساب.`,
  altered: (fields: string, count: number) => `غيّر النموذج ما أدخلته في ${fieldsOf(count)}: ${fields}. يُرجى التأكد من أنه لا يزال صحيحًا.`,
  asksForPassword: 'يطلب هذا النموذج كلمة مرور. لن تبقى سرّية داخل ملف PDF، ولذلك لا يمكن ملء حقلها هنا.',
  unsupported: (page: number, text: string, chars: string) => `الأحرف التالية في الصفحة ${page}، ضمن «${text}»، لا يمكن كتابتها في ملف PDF: ${chars}. يُرجى حذفها والمحاولة مجددًا.`,
  unknownSymbol: (code: string) => `${code} (رمز غير معروف)`,
  exportFailed: 'تعذّر حفظ الملف. تغييراتك لا تزال هنا. يُرجى المحاولة مجددًا.',
  leftOut: (fields: string, count: number) => `أُنشئ الملف من دون ما أدخلته في ${fieldsOf(count)}: ${fields}. يُرجى ${count > 2 ? 'ملؤها' : count === 2 ? 'ملؤهما' : 'ملؤه'} ببرنامج آخر قبل إرسال الملف.`,
  unseen: (pages: string, count: number) => `قد لا تعرض بعض البرامج ما أضفته في ${pagesOf(count)} ${pages}. يمكن طباعة المستند إلى PDF من برنامج آخر ثم تجربة الملف الجديد.`,
  noRoom: `هذا النص أطول مما يتسع له الحقل، ولن تظهر نهايته في الملف. ${shorten}`,
  cutOff: (fields: string, count: number) => `النص في ${fieldsOf(count)} أطول مما ${count > 2 ? 'تتسع' : count === 2 ? 'يتسعان' : 'يتسع'} له، ولن تظهر نهايته في الملف: ${fields}. ${shorten}`,
  tooLong: (page: number) => `النص في الصفحة ${page} أطول مما تتسع له الصفحة، ولن تكون نهايته في الملف. اختصره، أو اكتب الباقي في صفحة أخرى.`,
  downloadAnyway: 'التنزيل على أي حال',
  shareAnyway: 'المشاركة على أي حال',
  notSaved: 'لم يُحفظ الملف بعد. تغييراتك لا تزال هنا.',
  reloadLoses: 'ستفقد تغييراتك عند إعادة التحميل.',
  unsaved: 'لديك تغييرات لم تُنزَّل. هل تريد تجاهلها؟',

  signatureTitle: 'توقيعك',
  draw: 'رسم',
  type: 'كتابة',
  photo: 'صورة',
  drawHint: 'وقّع هنا بالفأرة أو بإصبعك أو بالقلم',
  onlyDot: 'النقطة أصغر من أن تكون توقيعًا. ارسم توقيعك ثم ضعه.',
  clear: 'مسح',
  yourName: 'الاسم',
  handwriting: (number) => `خط اليد ${number}`,
  unseenName: 'لا يظهر شيء من هذا الاسم. اكتبه مجددًا.',
  choosePhoto: 'اختيار صورة لتوقيعك',
  photoHint: 'وقّع على ورقة بيضاء والتقط لها صورة قريبة.',
  photoFailed: 'تعذّر فتح الصورة. يُرجى تجربة JPG أو PNG.',
  noInk: `لم يُعثر على توقيع في الصورة. وقّع بقلم أغمق، والتقط الصورة من مسافة أقرب وفي إضاءة أفضل. لاستخدام هذه الصورة كما هي، ألغِ تحديد «${removeBackground}».`,
  blankPhoto: 'لا يظهر شيء في هذه الصورة. اختر صورة أخرى.',
  removeBackground,
  blue: 'أزرق',
  black: 'أسود',
  remember: 'تذكُّر توقيعي في هذا المتصفح',
  place: 'وضع التوقيع',
  notDrawn: 'تعذّر على المتصفح رسم التوقيع. ربما لا تكفيه الذاكرة: أغلق علامات تبويب أخرى وحاول مجددًا.',
  signatureForgotten: 'حُذف التوقيع المحفوظ في هذا المتصفح.',
  signatureDamaged: 'التوقيع المحفوظ في هذا المتصفح تالف. يُرجى إنشاء توقيع جديد.',
  signatureNotKept: 'تعذّر حفظ توقيعك في هذا المتصفح. لا يزال بإمكانك وضعه، لكن سيلزم إنشاؤه من جديد في المرة القادمة.',
  signatureFailed: (page: number) => `تعذّر حفظ الملف بسبب التوقيع الموجود في الصفحة ${page}. يُرجى حذف هذا التوقيع وإنشاء توقيع جديد.`,
};

export default texts;
