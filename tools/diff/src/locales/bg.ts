import type { Texts } from './en.ts';

const texts: Texts = {
  left: 'Стара версия',
  right: 'Нова версия',
  placeholder: 'Постави текст или пусни файл тук',
  swap: 'Размени ги',
  ignoreCase: 'Без разлика в главни и малки букви',
  ignoreSpaces: 'Без разлика в интервалите',
  split: 'Един до друг',
  unified: 'Един под друг',
  empty: 'Сложи текст и от двете страни, за да видиш разликите.',
  identical: 'Текстовете са напълно еднакви.',
  equivalent: 'Няма разлики за показване. Текстовете се различават само по края на редовете или по нещата, които си избрал да пропуснеш.',
  none: 'Няма разлики за показване.',
  inPieces: (letter: string, lines: string) => `Някои букви, например „${letter}“, са записани различно в двете версии (редове в новата версия: ${lines}). За читателя са еднакви, но една програма може да ги различи.`,
  besides: 'Иначе текстовете се различават само по края на редовете или по нещата, които си избрал да пропуснеш.',
  tooDifferent: 'Текстовете са твърде големи и различни, за да се сравнят тук. Опитай с по-малка част от тях.',
  summary: (changed: number, added: number, removed: number) =>
    [
      changed && `${changed} ${changed === 1 ? 'променен ред' : 'променени реда'}`,
      added && `${added} ${added === 1 ? 'добавен' : 'добавени'}`,
      removed && `${removed} ${removed === 1 ? 'премахнат' : 'премахнати'}`,
    ].filter(Boolean).join(', '),
  folded: (count: number) => (count === 1 ? `Покажи още ${count} еднакъв ред` : `Покажи още ${count} еднакви реда`),
  more: (count: number) => (count === 1 ? `Покажи още ${count} ред` : `Покажи още ${count} реда`),
  unchanged: (count: number) => (count === 1 ? `${count} еднакъв ред` : `${count} еднакви реда`),
  missing: (count: number) => (count === 1 ? `Още ${count} ред не е отпечатан` : `Още ${count} реда не са отпечатани`),
  kinds: { changed: 'Променен', added: 'Добавен', removed: 'Премахнат' },
};

export default texts;
