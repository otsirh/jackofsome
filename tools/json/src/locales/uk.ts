import type { Texts } from './en.ts';
import { plural } from '@jackofsome/kit';

const texts: Texts = {
  input: 'JSON',
  placeholder: 'Вставте JSON або перетягніть сюди файл',
  tree: 'Дерево',
  formatted: 'З відступами',
  minified: 'В один рядок',
  download: 'Завантажити',
  hint: 'Натисніть на рядок, щоб скопіювати його шлях або значення.',
  copyPath: 'Копіювати шлях',
  copyValue: 'Копіювати значення',
  empty: 'Тут з’явиться відформатований JSON.',
  valid: 'Коректний JSON',
  duplicates: (keys: string) => `Ключі, що повторюються в одному об’єкті: ${keys}. Більшість програм зберігають лише останнє значення.`,
  where: (line: number, column: number) => `Рядок ${line}, стовпець ${column}`,
  show: 'Показати в тексті',
  more: (count: number) => `Показати ще ${count}`,
  missing: (count: number) => `Ще ${count} не надруковано`,
  beginning: 'Це лише початок тексту. Увесь текст можна отримати кнопками «Копіювати» та «Завантажити».',
  moreText: 'Показати ще',
  count: {
    object: (n: number) => plural('uk', n, { one: `${n} ключ`, few: `${n} ключі`, many: `${n} ключів`, other: `${n} ключа` }),
    array: (n: number) => plural('uk', n, { one: `${n} елемент`, few: `${n} елементи`, many: `${n} елементів`, other: `${n} елемента` }),
  },
  expand: 'Розгорнути',
  collapse: 'Згорнути',
  root: 'усе',
  problems: {
    empty: () => '',
    'unexpected-end': () => 'Текст закінчується раніше, ніж JSON. Бракує закривної дужки або значення.',
    unexpected: (found: string) => `Тут не може бути «${found}».`,
    'trailing-comma': () => 'Зайва кома після останнього елемента.',
    'missing-comma': () => 'Перед цим місцем бракує коми.',
    'missing-colon': () => 'Між ключем і значенням бракує двокрапки.',
    'single-quotes': (found: string) => `Лапка ${found} не підходить для JSON. Потрібна пряма подвійна лапка: "`,
    'unquoted-key': () => 'Ключ має бути в подвійних лапках.',
    comment: () => 'У JSON не може бути коментарів.',
    'unclosed-string': () => 'Цей текст не має закривної лапки в тому самому рядку.',
    'control-character': () => 'У тексті є табуляція або інший невидимий символ. Запишіть його як \\t або подібно.',
    'bad-escape': () => 'Неприпустима комбінація після \\. Сама зворотна скісна риска пишеться як \\\\.',
    'bad-number': () => 'Це число записано неправильно.',
    'extra-content': () => 'Після кінця JSON є ще текст.',
    'too-deep': () => 'Вкладеність надто глибока, щоб показати тут.',
  },
};

export default texts;
