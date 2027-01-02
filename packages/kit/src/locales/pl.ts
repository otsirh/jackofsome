import type { Texts } from './en.ts';

const texts: Texts = {
  copy: 'Kopiuj',
  copied: 'Skopiowano',
  copyFailed: 'Nie udało się',
  undone: 'Cofnięto.',
  redone: 'Ponowiono.',
  openFile: 'Otwórz plik',
  opening: 'Otwieranie…',
  clear: 'Wyczyść',
  earlier: 'Twój poprzedni tekst nie przepadł.',
  bringBack: 'Przywróć go',
  onlyPart: (file: string) => `Ten tekst jest za duży, żeby go tu edytować${file && ` (${file})`}. Pole pokazuje tylko jego część, ale cała reszta strony korzysta z całego tekstu.`,
  show: 'Pokaż',
  close: 'Zamknij',
  notText: 'To nie jest plik tekstowy.',
  notOpened: 'W tej przeglądarce nie udało się otworzyć pliku. Odśwież stronę i spróbuj ponownie. Jeśli to nie pomoże, zaktualizuj przeglądarkę lub użyj innej.',
  saveFirst: 'Jeśli nad czymś pracujesz, zapisz to przed odświeżeniem.',
  outdated: 'Plik powstał bez Twoich ostatnich zmian. Pobierz go ponownie.',
  onlyTaken: (names: string, count: number) =>
    `Tutaj można otworzyć tylko ${count > 1 ? 'dwa pliki' : 'jeden plik'} naraz. Wszystko oprócz ${names} zostało pominięte.`,
  others: (count: number) => `jeszcze ${count}`,
  fileFailures: {
    folder: 'To jest folder. Otwórz go i upuść plik, którego potrzebujesz.',
    noRoom: 'Ten plik jest za duży dla tej przeglądarki. Spróbuj w innej przeglądarce albo z mniejszym plikiem.',
    nothing: 'W tym folderze nie ma nic, co można tu otworzyć.',
    tooMany: 'W tym folderze i jego podfolderach jest za dużo plików. Upuść mniejszy folder albo tylko te pliki, których potrzebujesz.',
    unreadable: 'Nie udało się odczytać pliku. Mógł zostać przeniesiony, usunięty lub zmieniony po wybraniu. Wybierz go jeszcze raz.',
  },
  late: (count: number) => (count > 1
    ? 'Pliki jeszcze nie dotarły. Być może wciąż się pobierają z chmury lub z innego komputera. Zajmiemy się nimi, gdy tylko dotrą.'
    : 'Plik jeszcze nie dotarł. Być może wciąż się pobiera z chmury lub z innego komputera. Zajmiemy się nim, gdy tylko dotrze.'),
  fileList: {
    download: 'Pobierz',
    downloadAll: 'Pobierz wszystkie',
    share: 'Udostępnij',
    // The mark says where this word may be parted: it can be wider than the button that it is on.
    packing: 'Przygoto\u00adwywanie…',
    packingFailed: 'Nie udało się spakować plików razem. Pobierz je pojedynczo.',
    remove: 'Usuń',
    waiting: 'Czeka…',
    before: 'To powstało przy poprzednich ustawieniach.',
    now: 'teraz',
    becomes: (before, after) => `${before}, teraz ${after}`,
  },
  characters: {
    tab: 'tabulator',
    noBreak: (code: string) => `twarda spacja (${code})`,
    space: (code: string) => `spacja specjalna (${code})`,
    unseen: (code: string) => `niewidoczny znak (${code})`,
    other: (code: string) => `znak specjalny (${code})`,
    wide: 'szeroka forma',
    narrow: 'wąska forma',
  },
};

export default texts;
