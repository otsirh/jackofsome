import type { Texts } from './en.ts';

const texts: Texts = {
  title: 'Ten plik jest chroniony hasłem',
  password: 'Hasło',
  show: 'Pokaż hasło',
  wrong: 'Błędne hasło. Spróbuj ponownie.',
  open: 'Otwórz',
  cancel: 'Anuluj',
  otherLock: 'Ten PDF jest zabezpieczony. Mogą go otworzyć tylko określone osoby lub programy, a tutaj nie otworzy go żadne hasło. Jeśli otwiera się u Ciebie w innym programie, a właściciel na to pozwala, zapisz tam kopię bez tego zabezpieczenia lub wydrukuj go do PDF i otwórz nowy plik tutaj.',
  notYet: 'Tej strony nie można jeszcze pokazać w całości.',
  unread: 'Czegoś na tej stronie nie można tu pokazać. Pozostaje to w pliku.',
  unshown: 'Tej strony nie można tu pokazać. Jej zawartość pozostaje w pliku.',
  pagesMissing: 'Ten PDF jest niekompletny: brakuje niektórych stron. Nowy plik będzie miał tylko te strony, które zostały. Jeśli potrzebujesz brakujących, pobierz PDF jeszcze raz lub poproś o przesłanie nowego.',
  print: 'Aby wydrukować, pobierz PDF i wydrukuj ten plik.',
  portfolio: 'Ten PDF to portfolio: dokumenty w nim są załącznikami, a to narzędzie pracuje tylko na jego okładce. Zapisz te, których potrzebujesz, w programie Adobe Reader i otwórz je tutaj.',
  wrapper: 'Ten PDF to tylko okładka. Właściwy dokument jest w środku i jest zabezpieczony: mogą go otworzyć tylko określone osoby lub programy, a to narzędzie nie. Jeśli otwiera się u Ciebie w innym programie, a właściciel na to pozwala, zapisz tam kopię bez tego zabezpieczenia lub wydrukuj go do PDF i otwórz nowy plik tutaj.',
  lockedFiles: 'Pliki załączone do tego dokumentu PDF są chronione hasłem. Nie będzie ich w nowym pliku, ale nadal możesz je otworzyć z oryginału, na przykład w programie Adobe Reader.',
  formStopped: (pages: string, count: number) => `Na ${count > 1 ? 'stronach' : 'stronie'} ${pages} formularz nie robi już wszystkiego sam, na przykład nie oblicza sumy. Jeśli coś tam zmienisz, popraw ręcznie także to, co od tego zależy.`,
};

export default texts;
