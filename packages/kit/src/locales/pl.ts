import type { Texts } from './en.ts';

const texts: Texts = {
  copy: 'Kopiuj',
  copied: 'Skopiowano',
  copyFailed: 'Nie udało się skopiować',
  openFile: 'Otwórz plik',
  clear: 'Wyczyść',
  notText: 'To nie jest plik tekstowy.',
  notOpened: 'W tej przeglądarce nie udało się otworzyć pliku. Odśwież stronę i spróbuj ponownie. Jeśli to nie pomoże, zaktualizuj przeglądarkę lub użyj innej.',
  saveFirst: 'Jeśli nad czymś pracujesz, zapisz to przed odświeżeniem.',
  fileFailures: {
    folder: 'To jest folder. Otwórz go i upuść plik, którego potrzebujesz.',
    nothing: 'W tym folderze nie ma nic, co można tu otworzyć.',
    tooMany: 'W tym folderze i jego podfolderach jest za dużo plików. Upuść mniejszy folder albo tylko te pliki, których potrzebujesz.',
    unreadable: 'Nie udało się odczytać pliku. Mógł zostać przeniesiony, usunięty lub zmieniony po wybraniu. Wybierz go jeszcze raz.',
  },
};

export default texts;
