import type { Texts } from './en.ts';
import { plural } from '@jackofsome/kit';

const texts: Texts = {
  left: 'Стара версія',
  right: 'Нова версія',
  placeholder: 'Вставте текст або перетягніть сюди файл',
  swap: 'Поміняти місцями',
  swapped: 'Тексти помінялися місцями.',
  ignoreCase: 'Не враховувати регістр',
  ignoreSpaces: 'Не враховувати пробіли',
  split: 'Поруч',
  unified: 'В одну колонку',
  empty: 'Додайте текст з обох боків, щоб побачити відмінності.',
  identical: 'Тексти повністю однакові.',
  filesDiffer: 'Тексти повністю однакові, а файли ні.',
  equivalent: 'Немає відмінностей для показу. Тексти різняться лише символами кінця рядка або тим, що ви вирішили не враховувати.',
  none: 'Немає відмінностей для показу.',
  inPieces: (letter: string, lines: string) => `Деякі літери, наприклад «${letter}», у двох версіях записано по-різному (рядки в новій версії: ${lines}). Для читача вони однакові, але програма може їх розрізнити.`,
  besides: 'Крім цього, тексти різняться лише символами кінця рядка або тим, що ви вирішили не враховувати.',
  lineEnds: (lines: string) => `Символи кінця рядка теж різні (рядки в новій версії: ${lines}).`,
  mark: (isNew: boolean) => `Лише ${isNew ? 'нова' : 'стара'} версія починається з маркера порядку байтів (BOM). Він підказує програмам, як читати файл, і в тексті його не видно. Одним програмам він потрібен, а в інших спричиняє помилку.`,
  encodings: (older: string, newer: string) => `Файли в різних кодуваннях: стару версію прочитано як ${older}, а нову як ${newer}. Програма, яка сплутає одне з іншим, покаже неправильні літери.`,
  tooDifferent: 'Тексти завеликі й надто різні, щоб порівняти їх тут. Спробуйте порівняти їхню частину.',
  summary: (changed: number, added: number, removed: number) =>
    [
      changed && plural('uk', changed, { one: `${changed} рядок змінено`, few: `${changed} рядки змінено`, many: `${changed} рядків змінено`, other: `${changed} рядка змінено` }),
      added && `додано: ${added}`,
      removed && `вилучено: ${removed}`,
    ].filter(Boolean).join(', '),
  folded: (count: number) => plural('uk', count, { one: `Показати ще ${count} незмінений рядок`, few: `Показати ще ${count} незмінені рядки`, many: `Показати ще ${count} незмінених рядків`, other: `Показати ще ${count} незміненого рядка` }),
  more: (count: number) => plural('uk', count, { one: `Показати ще ${count} рядок`, few: `Показати ще ${count} рядки`, many: `Показати ще ${count} рядків`, other: `Показати ще ${count} рядка` }),
  unchanged: (count: number) => plural('uk', count, { one: `${count} незмінений рядок`, few: `${count} незмінені рядки`, many: `${count} незмінених рядків`, other: `${count} незміненого рядка` }),
  missing: (count: number) => plural('uk', count, { one: `Ще ${count} рядок не надруковано`, few: `Ще ${count} рядки не надруковано`, many: `Ще ${count} рядків не надруковано`, other: `Ще ${count} рядка не надруковано` }),
  kinds: { changed: 'Змінено', added: 'Додано', removed: 'Вилучено' },
};

export default texts;
