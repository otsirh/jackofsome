import type { Texts } from './en.ts';
import { plural } from '@jackofsome/kit';

const texts: Texts = {
  left: 'النسخة القديمة',
  right: 'النسخة الجديدة',
  placeholder: 'الصق نصًا أو أفلِت ملفًا هنا',
  swap: 'تبديل',
  ignoreCase: 'تجاهل حالة الأحرف',
  ignoreSpaces: 'تجاهل المسافات',
  split: 'جنبًا إلى جنب',
  unified: 'عمود واحد',
  empty: 'أضِف نصًا في الجانبين لعرض الاختلافات.',
  identical: 'النصان متطابقان تمامًا.',
  equivalent: 'لا توجد اختلافات لعرضها. يختلف النصان فقط في نهايات الأسطر أو فيما اخترت تجاهله.',
  none: 'لا توجد اختلافات لعرضها.',
  inPieces: (letter: string, lines: string) => `بعض الحروف، مثل «${letter}»، مكتوبة برمز واحد في إحدى النسختين وبعدة رموز في الأخرى (الأسطر في النسخة الجديدة: ${lines}). لا يرى القارئ فرقًا بينها، لكن البرامج قد تميّز بينها.`,
  besides: 'فيما عدا ذلك، يختلف النصان فقط في نهايات الأسطر أو فيما اخترت تجاهله.',
  tooDifferent: 'النصان كبيران ومختلفان جدًا بحيث تتعذر مقارنتهما هنا. يُرجى تجربة جزء أصغر منهما.',
  summary: (changed: number, added: number, removed: number) =>
    [
      changed && plural('ar', changed, { zero: `${changed} سطر متغيّر`, one: `${changed} سطر متغيّر`, two: `${changed} سطران متغيّران`, few: `${changed} أسطر متغيّرة`, many: `${changed} سطرًا متغيّرًا`, other: `${changed} سطر متغيّر` }),
      added && `المضاف: ${added}`,
      removed && `المحذوف: ${removed}`,
    ].filter(Boolean).join('، '),
  folded: (count: number) => plural('ar', count, { zero: `عرض ${count} سطر آخر دون تغيير`, one: `عرض ${count} سطر آخر دون تغيير`, two: `عرض ${count} سطرين آخرين دون تغيير`, few: `عرض ${count} أسطر أخرى دون تغيير`, many: `عرض ${count} سطرًا آخر دون تغيير`, other: `عرض ${count} سطر آخر دون تغيير` }),
  more: (count: number) => plural('ar', count, { zero: `عرض ${count} سطر آخر`, one: `عرض ${count} سطر آخر`, two: `عرض ${count} سطرين آخرين`, few: `عرض ${count} أسطر أخرى`, many: `عرض ${count} سطرًا آخر`, other: `عرض ${count} سطر آخر` }),
  unchanged: (count: number) => plural('ar', count, { zero: `${count} سطر دون تغيير`, one: `${count} سطر دون تغيير`, two: `${count} سطران دون تغيير`, few: `${count} أسطر دون تغيير`, many: `${count} سطرًا دون تغيير`, other: `${count} سطر دون تغيير` }),
  missing: (count: number) => plural('ar', count, { zero: `لم يُطبع ${count} سطر آخر`, one: `لم يُطبع ${count} سطر آخر`, two: `لم يُطبع ${count} سطران آخران`, few: `لم تُطبع ${count} أسطر أخرى`, many: `لم يُطبع ${count} سطرًا آخر`, other: `لم يُطبع ${count} سطر آخر` }),
  kinds: { changed: 'متغيّر', added: 'مضاف', removed: 'محذوف' },
};

export default texts;
