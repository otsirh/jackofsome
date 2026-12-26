import type { Texts } from './en.ts';
import { plural } from '@jackofsome/kit';

const texts: Texts = {
  input: 'JSON',
  placeholder: 'Вставьте JSON или перетащите сюда файл',
  tree: 'Дерево',
  formatted: 'С отступами',
  minified: 'В одну строку',
  download: 'Скачать',
  hint: 'Нажмите на строку, чтобы скопировать её путь или значение.',
  copyPath: 'Копировать путь',
  copyValue: 'Копировать значение',
  empty: 'Здесь появится отформатированный JSON.',
  valid: 'Корректный JSON',
  duplicates: (keys: string) => `Повторяющиеся ключи в одном объекте: ${keys}. Большинство программ сохраняют только последнее значение.`,
  where: (line: number, column: number) => `Строка ${line}, столбец ${column}`,
  show: 'Показать в тексте',
  more: (count: number) => `Показать ещё ${count}`,
  missing: (count: number) => `Ещё ${count} не напечатано`,
  count: {
    object: (n: number) => plural('ru', n, { one: `${n} ключ`, few: `${n} ключа`, many: `${n} ключей`, other: `${n} ключа` }),
    array: (n: number) => plural('ru', n, { one: `${n} элемент`, few: `${n} элемента`, many: `${n} элементов`, other: `${n} элемента` }),
  },
  expand: 'Развернуть',
  collapse: 'Свернуть',
  root: 'всё',
  problems: {
    empty: () => '',
    'unexpected-end': () => 'Текст заканчивается раньше, чем JSON. Не хватает закрывающей скобки или значения.',
    unexpected: (found: string) => `Здесь не может быть «${found}».`,
    'trailing-comma': () => 'Лишняя запятая после последнего элемента.',
    'missing-comma': () => 'Перед этим местом не хватает запятой.',
    'missing-colon': () => 'Между ключом и значением не хватает двоеточия.',
    'single-quotes': (found: string) => `Кавычка ${found} не подходит для JSON. Нужна прямая двойная кавычка: "`,
    'unquoted-key': () => 'Ключ должен быть в двойных кавычках.',
    comment: () => 'В JSON не может быть комментариев.',
    'unclosed-string': () => 'У этого текста нет закрывающей кавычки в той же строке.',
    'control-character': () => 'В тексте есть табуляция или другой невидимый символ. Запишите его как \\t или подобным образом.',
    'bad-escape': () => 'Недопустимое сочетание после \\. Сама обратная косая черта пишется как \\\\.',
    'bad-number': () => 'Это число записано неправильно.',
    'extra-content': () => 'После конца JSON есть ещё текст.',
    'too-deep': () => 'Слишком глубокая вложенность, чтобы показать здесь.',
  },
};

export default texts;
