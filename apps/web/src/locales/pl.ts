import type { Texts } from './en.ts';

const texts: Texts = {
  headline: 'Upuść plik i gotowe',
  lead: 'Bez instalacji, konta i opłat. Pliki są przetwarzane w przeglądarce i nigdzie nie są wysyłane.',
  drop: 'Upuść pliki tutaj',
  choose: 'Wybierz pliki',
  word: 'Plików Word nie można tu jeszcze otworzyć. Otwórz plik w programie Word, Pages lub Dokumentach Google, zapisz go jako PDF i upuść ponownie.',
  office: 'Nie ma jeszcze narzędzia do tego rodzaju plików. Otwórz plik w programie, w którym powstał, zapisz go jako PDF i upuść ponownie.',
  image: 'Nie ma jeszcze narzędzia do tego rodzaju obrazów. Otwórz obraz w innym programie, zapisz go jako PDF, JPG lub PNG i upuść ponownie.',
  unsupported: 'Nie ma jeszcze narzędzia do tego rodzaju plików.',
  unsupportedTogether: 'Żadne narzędzie nie otworzy tych plików razem. Spróbuj po jednym.',
  which: (name: string, count: number) => (count > 1 ? `Co zrobić z tymi ${count} plikami?` : `Co zrobić z plikiem ${name}?`),
  leftOut: (names: string, count: number) =>
    `To narzędzie nie otworzy ${count > 1 ? 'plików' : 'pliku'} ${names}, więc ${count > 1 ? 'zostały pominięte' : 'został pominięty'}.`,
  tools: 'Narzędzia',
  loading: 'Wczytywanie…',
  notFound: 'Nie ma takiej strony.',
  home: 'Wróć na początek',
  notYet: 'Język jeszcze się nie zmienił.',
  saveFirst: 'Jeśli nad czymś pracujesz, zapisz to przed odświeżeniem.',
  insideApp: 'Ta strona jest otwarta w innej aplikacji i pliki mogą się stąd nie zapisać. Otwórz ją w przeglądarce:',
  copyAddress: 'Kopiuj adres',
  ready: (name: string) => `Plik ${name} jest gotowy.`,
  noRoom: 'Nie udało się zapisać pliku, bo przeglądarka nie ma na niego miejsca. W oknie incognito jest go mało. Zamknij pozostałe karty w tym oknie i spróbuj jeszcze raz albo otwórz stronę w zwykłym oknie.',
  licenses: 'Licencje open source',
};

export default texts;
