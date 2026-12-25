import type { Texts } from './en.ts';
import { plural } from '@jackofsome/kit';

const texts: Texts = {
  left: 'Старая версия',
  right: 'Новая версия',
  placeholder: 'Вставьте текст или перетащите сюда файл',
  swap: 'Поменять местами',
  ignoreCase: 'Не учитывать регистр',
  ignoreSpaces: 'Не учитывать пробелы',
  split: 'Рядом',
  unified: 'В одну колонку',
  empty: 'Добавьте текст с обеих сторон, чтобы увидеть различия.',
  identical: 'Тексты полностью совпадают.',
  equivalent: 'Различий для показа нет. Тексты отличаются только переносами строк или тем, что вы решили не учитывать.',
  tooDifferent: 'Тексты слишком большие и разные, чтобы сравнить их здесь. Попробуйте сравнить их часть.',
  summary: (changed: number, added: number, removed: number) =>
    [
      changed && plural('ru', changed, { one: `${changed} строка изменена`, few: `${changed} строки изменены`, many: `${changed} строк изменено`, other: `${changed} строки изменено` }),
      added && `добавлено: ${added}`,
      removed && `удалено: ${removed}`,
    ].filter(Boolean).join(', '),
  folded: (count: number) => plural('ru', count, { one: `Показать ещё ${count} строку без изменений`, few: `Показать ещё ${count} строки без изменений`, many: `Показать ещё ${count} строк без изменений`, other: `Показать ещё ${count} строки без изменений` }),
  more: (count: number) => plural('ru', count, { one: `Показать ещё ${count} строку`, few: `Показать ещё ${count} строки`, many: `Показать ещё ${count} строк`, other: `Показать ещё ${count} строки` }),
  kinds: { changed: 'Изменено', added: 'Добавлено', removed: 'Удалено' },
};

export default texts;
