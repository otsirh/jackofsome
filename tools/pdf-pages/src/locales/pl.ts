import { plural } from '@jackofsome/kit';
import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'Upuść tu pliki PDF i zdjęcia',
  choose: 'Wybierz pliki',
  local: 'Pliki zostają w Twojej przeglądarce. Nigdzie nie są wysyłane.',
  opening: 'Otwieranie…',
  goOnWithout: (count: number) => (count > 1 ? 'Kontynuuj bez nich' : 'Kontynuuj bez niego'),
  failures: {
    word: 'To plik Word. Zapisz go jako PDF i dodaj ponownie.',
    xfa: 'Ten formularz otworzy tylko Adobe Reader. Wydrukuj go tam do PDF i dodaj nowy plik.',
    'no-pages': 'W tym pliku PDF nie znaleziono żadnych stron. Utwórz go ponownie lub poproś o przesłanie nowego.',
    invalid: 'Nie można go otworzyć jako PDF. Być może jest uszkodzony albo to inny rodzaj pliku. Jeśli otwiera się w innym programie, wydrukuj go tam do PDF i dodaj nowy plik.',
    image: 'Ta przeglądarka nie może otworzyć tego obrazu. Spróbuj z plikiem JPG lub PNG.',
  },
  add: 'Dodaj pliki',
  selectAll: 'Zaznacz wszystko',
  selectNone: 'Odznacz wszystko',
  selected: (count: number) => `Zaznaczone: ${count}`,
  rotate: 'Obróć',
  turned: 'Obrócono w prawo.',
  remove: 'Usuń',
  removed: 'Usunięto.',
  keep: 'Zostaw tylko zaznaczone',
  undo: 'Cofnij',
  redo: 'Ponów',
  download: 'Pobierz PDF',
  saving: 'Zapisywanie…',
  hint: 'Przeciągaj strony, aby zmienić kolejność. Na telefonie przytrzymaj, potem przeciągnij.',
  empty: 'Nie ma już żadnych stron.',
  page: (number: number) => `Strona ${number}`,
  from: (name: string, page: number) => `${name}, s. ${page}`,
  earlier: 'Przesuń wcześniej',
  later: 'Przesuń dalej',
  dragging: (count: number) => plural('pl', count, { one: `${count} strona`, few: `${count} strony`, many: `${count} stron`, other: `${count} strony` }),
  digitallySigned: 'Jeden z plików ma podpis cyfrowy. W nowym pliku nie jest on już ważny, nawet jeśli nadal go widać.',
  unlocked: 'Pobrany plik nie będzie miał hasła. Uważaj, komu go wysyłasz.',
  attached: (names: string, count: number) => (count === 1
    ? `Jest załącznik, którego nie widać na żadnej stronie: ${names}. Trafi do nowego pliku tylko wtedy, gdy go dołączysz, bo może zdradzać, co było na usuniętej stronie.`
    : `Są załączniki, których nie widać na żadnej stronie: ${names}. Trafią do nowego pliku tylko wtedy, gdy je dołączysz, bo mogą zdradzać, co było na usuniętej stronie.`),
  include: 'Dołącz do nowego pliku',
  saveFailed: 'Nie udało się zapisać pliku. Twoje strony nadal tu są.',
  sourceFailed: (name: string) => `Nie udało się dołączyć pliku ${name}. Usuń jego strony i spróbuj ponownie.`,
  stillThere: (pages: string, count: number) => `${count > 1 ? `Strony ${pages} nadal zawierają` : `Strona ${pages} nadal zawiera`} część usuniętej strony. Nie widać jej, ale kto dostanie plik, może ją stamtąd wydobyć.`,
  asPicture: 'Zapisana jako obraz strona wygląda tak samo i nie zawiera nic więcej. Jej tekstu nie da się już jednak zaznaczyć, a linki przestaną działać.',
  savePicture: 'Zapisz jako obraz',
  downloadAnyway: 'Pobierz bez zmian',
  shareAnyway: 'Udostępnij bez zmian',
  unsaved: 'Twoje strony nie zostały pobrane. Odrzucić je?',
};

export default texts;
