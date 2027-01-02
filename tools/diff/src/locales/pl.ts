import { plural } from '@jackofsome/kit';
import type { Texts } from './en.ts';

const texts: Texts = {
  left: 'Stara wersja',
  right: 'Nowa wersja',
  placeholder: 'Wklej tekst lub upuść tu plik',
  swap: 'Zamień',
  swapped: 'Zamieniono.',
  ignoreCase: 'Ignoruj wielkość liter',
  ignoreSpaces: 'Ignoruj spacje',
  split: 'Obok siebie',
  unified: 'Jedna kolumna',
  empty: 'Wstaw tekst po obu stronach, aby zobaczyć różnice.',
  identical: 'Teksty są identyczne.',
  filesDiffer: 'Teksty są identyczne, ale pliki nie.',
  equivalent: 'Brak różnic do pokazania. Teksty różnią się tylko znakami końca wiersza lub tym, co jest ignorowane.',
  none: 'Brak różnic do pokazania.',
  inPieces: (letter: string, lines: string) => `Niektóre litery, na przykład „${letter}”, są w każdej wersji zapisane inaczej (wiersze w nowej wersji: ${lines}). Dla czytelnika są takie same, ale program może je odróżnić.`,
  besides: 'Poza tym teksty różnią się tylko znakami końca wiersza lub tym, co jest ignorowane.',
  lineEnds: (lines: string) => `Różnią się też znaki końca wiersza (wiersze w nowej wersji: ${lines}).`,
  mark: (isNew: boolean) => `Tylko ${isNew ? 'nowa' : 'stara'} wersja zaczyna się od znacznika kolejności bajtów (BOM). Mówi on programom, jak czytać plik, i nie widać go w tekście. Niektóre programy go potrzebują, a w innych powoduje błędy.`,
  encodings: (older: string, newer: string) => `Pliki mają różne kodowania: starą wersję odczytano jako ${older}, a nową jako ${newer}. Program, który weźmie jedno za drugie, pokaże złe litery.`,
  tooDifferent: 'Teksty są zbyt duże i zbyt różne, aby je tu porównać. Spróbuj z mniejszym fragmentem.',
  summary: (changed: number, added: number, removed: number) =>
    [
      changed && plural('pl', changed, { one: `${changed} zmieniony wiersz`, few: `${changed} zmienione wiersze`, many: `${changed} zmienionych wierszy`, other: `${changed} zmienionego wiersza` }),
      added && plural('pl', added, { one: `${added} dodany`, few: `${added} dodane`, many: `${added} dodanych`, other: `${added} dodanego` }),
      removed && plural('pl', removed, { one: `${removed} usunięty`, few: `${removed} usunięte`, many: `${removed} usuniętych`, other: `${removed} usuniętego` }),
    ].filter(Boolean).join(', '),
  folded: (count: number) =>
    plural('pl', count, {
      one: `Pokaż jeszcze ${count} niezmieniony wiersz`,
      few: `Pokaż jeszcze ${count} niezmienione wiersze`,
      many: `Pokaż jeszcze ${count} niezmienionych wierszy`,
      other: `Pokaż jeszcze ${count} niezmienionego wiersza`,
    }),
  more: (count: number) =>
    plural('pl', count, { one: `Pokaż jeszcze ${count} wiersz`, few: `Pokaż jeszcze ${count} wiersze`, many: `Pokaż jeszcze ${count} wierszy`, other: `Pokaż jeszcze ${count} wiersza` }),
  unchanged: (count: number) => plural('pl', count, { one: `${count} niezmieniony wiersz`, few: `${count} niezmienione wiersze`, many: `${count} niezmienionych wierszy`, other: `${count} niezmienionego wiersza` }),
  missing: (count: number) => plural('pl', count, { one: `Na wydruku pominięto jeszcze ${count} wiersz`, few: `Na wydruku pominięto jeszcze ${count} wiersze`, many: `Na wydruku pominięto jeszcze ${count} wierszy`, other: `Na wydruku pominięto jeszcze ${count} wiersza` }),
  kinds: { changed: 'Zmieniony', added: 'Dodany', removed: 'Usunięty' },
};

export default texts;
