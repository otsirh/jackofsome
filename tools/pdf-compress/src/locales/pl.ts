import type { Texts } from './en.ts';
import { plural } from '@jackofsome/kit';

const texts: Texts = {
  dropTitle: 'Upuść tu pliki PDF',
  choose: 'Wybierz pliki PDF',
  local: 'Pliki zostają w Twojej przeglądarce. Nigdzie nie są wysyłane.',
  opening: 'Otwieranie…',
  failures: {
    word: 'To plik Word. Zapisz go jako PDF i dodaj ponownie.',
    xfa: 'Ten formularz otworzy tylko Adobe Reader. Wydrukuj go tam do PDF i dodaj nowy plik.',
    'no-pages': 'W tym pliku PDF nie znaleziono żadnych stron. Utwórz go ponownie lub poproś o przesłanie nowego.',
    invalid: 'Nie można go otworzyć jako PDF. Być może jest uszkodzony albo to inny rodzaj pliku. Jeśli otwiera się w innym programie, wydrukuj go tam do PDF i dodaj nowy plik.',
  },
  limit: 'Plik do',
  unreadable: (example: string) => `Nie można odczytać tego rozmiaru. Wpisz go tak: ${example}.`,
  other: 'Inny plik',
  add: 'Dodaj pliki PDF',
  enterPassword: 'Wpisz hasło',
  pages: (count: number) => plural('pl', count, { one: `${count} strona`, few: `${count} strony`, many: `${count} stron`, other: `${count} strony` }),
  askLimit: 'Wpisz, jak duży może być plik.',
  askLimitEach: 'Wpisz, jak duży może być każdy plik.',
  already: 'Plik jest już wystarczająco mały.',
  working: 'Przetwarzanie…',
  progress: (attempt: number, picture: number, pictures: number) => `Próba ${attempt}: obraz ${picture} z ${pictures}`,
  recoded: (count: number) => plural('pl', count, {
    one: `Zapisano na nowo ${count} obraz, w mniejszym rozmiarze.`,
    few: `Zapisano na nowo ${count} obrazy, w mniejszym rozmiarze.`,
    many: `Zapisano na nowo ${count} obrazów, w mniejszym rozmiarze.`,
    other: `Zapisano na nowo ${count} obrazu, w mniejszym rozmiarze.`,
  }),
  lossless: 'Nic nie utracono: plik został tylko zapisany w bardziej zwartej postaci.',
  short: (limit: string) => `Nie da się zejść do ${limit}. Mniejszy już nie będzie.`,
  cannot: 'Tego pliku nie da się zmniejszyć.',
  rest: (size: string) => `${size} pliku to tekst, czcionki, rysunki i obrazy takich rodzajów, które zostają bez zmian.`,
  floor: 'Obrazy są już tak małe, jak robi je to narzędzie. Jeszcze mniejsze – i drobnego druku nie dałoby się przeczytać.',
  gaveUp: 'Niektórych obrazów nie udało się zapisać na nowo: przeglądarce może brakować pamięci. Spróbuj w innej przeglądarce lub na komputerze.',
  broken: (count: number) => plural('pl', count, {
    one: `${count} obraz w pliku jest niekompletny lub uszkodzony, więc pozostał bez zmian.`,
    few: `${count} obrazy w pliku są niekompletne lub uszkodzone, więc pozostały bez zmian.`,
    many: `${count} obrazów w pliku jest niekompletnych lub uszkodzonych, więc pozostały bez zmian.`,
    other: `${count} obrazu w pliku jest niekompletne lub uszkodzone, więc pozostało bez zmian.`,
  }),
  failed: 'Nie udało się zmniejszyć pliku. Jeśli otwiera się w innym programie, wydrukuj go tam do PDF i dodaj nowy plik albo użyj innej przeglądarki.',
  privateCopy: 'Program, w którym powstał ten plik, trzyma w nim też własną kopię do edycji. Nowy plik nie zawiera tej kopii. Strony wyglądają tak samo, ale zachowaj oryginał na wypadek późniejszych zmian.',
  digitallySigned: 'Ten plik ma podpis cyfrowy. W nowym pliku nie jest on już ważny, nawet jeśli nadal go widać.',
  unlocked: 'Pobrany plik nie będzie miał hasła. Uważaj, komu go wysyłasz.',
  kept: 'Tekst pozostaje tekstem: nadal można go przeszukiwać i kopiować. Na nowo zapisywane są tylko obrazy w pliku – z mniejszą liczbą pikseli i nieco mniej dokładnie.',
};

export default texts;
