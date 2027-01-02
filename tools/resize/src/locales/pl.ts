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
  working: 'Przetwarzanie…',
  failures: {
    open: 'Ta przeglądarka nie potrafi otworzyć tego obrazu.',
    tooLarge: 'Ten obraz jest za duży dla tej przeglądarki. Ustaw mniejszy limit dłuższego boku.',
  },
  capped: 'Obraz jest za duży dla tej przeglądarki, dlatego wyszedł mniejszy.',
  clean: 'Nowe pliki nie zawierają niczego z aparatu, nawet miejsca zrobienia zdjęcia.',
};

export default texts;
