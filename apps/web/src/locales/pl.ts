import type { Texts } from './en.ts';

const texts: Texts = {
  headline: 'Upuść plik i gotowe',
  lead: 'Bez instalacji, konta i opłat. Pliki są przetwarzane w przeglądarce i nigdzie nie są wysyłane.',
  drop: 'Upuść pliki tutaj',
  choose: 'Wybierz pliki',
  word: 'Plików Word nie można tu jeszcze otworzyć. Otwórz go w programie Word, Pages lub Dokumentach Google, zapisz jako PDF i upuść ponownie.',
  unsupported: 'Nie ma jeszcze narzędzia do tego rodzaju plików.',
  unsupportedTogether: 'Żadne narzędzie nie otworzy tych plików razem. Spróbuj po jednym.',
  which: (name: string, count: number) => (count > 1 ? `Co zrobić z tymi ${count} plikami?` : `Co zrobić z plikiem ${name}?`),
  tools: 'Narzędzia',
  loading: 'Wczytywanie…',
  crashed: 'Coś się popsuło. Odśwież stronę i spróbuj ponownie.',
  notFound: 'Nie ma takiej strony.',
  home: 'Wróć na początek',
  language: 'Język',
};

export default texts;
