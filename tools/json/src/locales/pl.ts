import { plural } from '@jackofsome/kit';
import type { Texts } from './en.ts';

const texts: Texts = {
  input: 'JSON',
  placeholder: 'Wklej JSON lub upuść tu plik',
  tree: 'Drzewo',
  formatted: 'Sformatowany',
  minified: 'Jeden wiersz',
  download: 'Pobierz',
  hint: 'Kliknij wiersz, aby skopiować jego ścieżkę lub wartość.',
  copyPath: 'Kopiuj ścieżkę',
  copyValue: 'Kopiuj wartość',
  empty: 'Tutaj pojawi się sformatowany JSON.',
  valid: 'Poprawny JSON',
  duplicates: (keys: string) => `Powtórzone klucze w jednym obiekcie: ${keys}. Większość programów zachowuje tylko ostatnią wartość.`,
  where: (line: number, column: number) => `Wiersz ${line}, kolumna ${column}`,
  show: 'Pokaż w tekście',
  more: (count: number) => `Pokaż jeszcze ${count}`,
  missing: (count: number) => `Na wydruku pominięto jeszcze ${count}`,
  beginning: 'To tylko początek tekstu. Całość dostaniesz przyciskiem „Kopiuj” lub „Pobierz”.',
  moreText: 'Pokaż więcej',
  count: {
    object: (n: number) => plural('pl', n, { one: `${n} klucz`, few: `${n} klucze`, many: `${n} kluczy`, other: `${n} klucza` }),
    array: (n: number) => plural('pl', n, { one: `${n} element`, few: `${n} elementy`, many: `${n} elementów`, other: `${n} elementu` }),
  },
  expand: 'Rozwiń',
  collapse: 'Zwiń',
  root: 'całość',
  problems: {
    empty: () => '',
    'unexpected-end': () => 'Tekst kończy się przed końcem JSON-a. Brakuje nawiasu zamykającego lub wartości.',
    unexpected: (found: string) => `„${found}” nie może tu być.`,
    'trailing-comma': () => 'Zbędny przecinek po ostatnim elemencie.',
    'missing-comma': () => 'Przed tym miejscem brakuje przecinka.',
    'missing-colon': () => 'Brakuje dwukropka między kluczem a wartością.',
    'single-quotes': (found: string) => `Cudzysłów ${found} nie działa w JSON. Potrzebny jest prosty podwójny cudzysłów: "`,
    'unquoted-key': () => 'Klucz musi być w podwójnym cudzysłowie.',
    comment: () => 'JSON nie może zawierać komentarzy.',
    'unclosed-string': () => 'Ten tekst nie ma cudzysłowu zamykającego w tym samym wierszu.',
    'control-character': () => 'Tekst zawiera tabulator lub inny niewidoczny znak. Zapisz go jako \\t lub podobnie.',
    'bad-escape': () => 'Nieprawidłowa sekwencja po \\. Sam ukośnik wsteczny zapisuje się jako \\\\.',
    'bad-number': () => 'Ta liczba jest błędnie zapisana.',
    'extra-content': () => 'Po końcu JSON-a jest jeszcze tekst.',
    'too-deep': () => 'Zagnieżdżenie jest zbyt głębokie, aby je tu pokazać.',
  },
};

export default texts;
