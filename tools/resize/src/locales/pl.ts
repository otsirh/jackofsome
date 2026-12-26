import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'Upuść tu obrazy',
  choose: 'Wybierz obrazy',
  local: 'Obrazy zostają w Twojej przeglądarce. Nigdzie nie są wysyłane.',
  format: 'Format',
  maxBytes: 'Plik do',
  maxSide: 'Dłuższy bok do',
  pixels: 'px',
  unreadable: (example: string) => `Nie można odczytać tego rozmiaru. Wpisz go tak: ${example}.`,
  add: 'Dodaj obrazy',
  download: 'Pobierz',
  downloadAll: 'Pobierz wszystkie',
  packing: 'Przygotowywanie…',
  remove: 'Usuń',
  waiting: 'Czeka…',
  working: 'Przetwarzanie…',
  failures: {
    open: 'Ta przeglądarka nie potrafi otworzyć tego obrazu.',
    tooLarge: 'Ten obraz jest za duży dla tej przeglądarki. Ustaw mniejszy limit dłuższego boku.',
    packing: 'Nie udało się spakować plików razem. Pobierz je pojedynczo.',
  },
  before: 'To powstało przy poprzednich ustawieniach.',
  capped: 'Ta przeglądarka nie ma miejsca na tak duży obraz, dlatego wyszedł mniejszy.',
  still: 'Animacja staje się nieruchomym obrazem.',
  clean: 'Nowe pliki nie zawierają niczego z aparatu, na przykład miejsca zrobienia zdjęcia.',
};

export default texts;
