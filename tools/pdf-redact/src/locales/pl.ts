import { plural } from '@jackofsome/kit';
import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'Upuść tu plik PDF',
  choose: 'Wybierz PDF',
  local: 'Plik zostaje w Twojej przeglądarce. Nigdzie nie jest wysyłany.',
  why: 'Czarny prostokąt narysowany na tekście go nie usuwa: tekst zostaje w pliku i nadal można go skopiować. Tutaj każda zaznaczona strona jest rysowana od nowa jako obraz, więc pod prostokątami nie zostaje nic.',
  opening: 'Otwieranie…',
  openErrors: {
    invalid: 'Tego pliku nie można otworzyć jako PDF. Być może jest uszkodzony albo to inny rodzaj pliku. Jeśli otwiera się w innym programie, wydrukuj go tam do PDF i spróbuj z nowym plikiem.',
    word: 'To plik Word. Otwórz go w programie Word, Pages lub Dokumentach Google, zapisz jako PDF i upuść tutaj.',
    xfa: 'To formularz XFA, który otworzy tylko Adobe Reader. Wydrukuj go tam do PDF i spróbuj z nowym plikiem.',
    'no-pages': 'W tym pliku PDF nie znaleziono żadnych stron. Utwórz go ponownie lub poproś o przesłanie nowego.',
  },

  box: 'Prostokąt',
  remove: 'Usuń',
  corners: ['Lewy górny róg', 'Prawy górny róg', 'Prawy dolny róg', 'Lewy dolny róg'],
  removed: 'Usunięto.',
  /** What the keyboard does with a box, and with a corner of it. */
  keys: {
    box: 'Przesuwaj klawiszami strzałek, a z klawiszem Shift większymi krokami. Klawisz Tab prowadzi do rogów. Delete usuwa, a Esc prowadzi z powrotem do narzędzi.',
    corner: 'Przesuwaj klawiszami strzałek, a z klawiszem Shift większymi krokami.',
  },
  undo: 'Cofnij',
  redo: 'Ponów',
  zoomIn: 'Powiększ',
  zoomOut: 'Pomniejsz',
  zoomFit: 'Dopasuj szerokość',
  otherFile: 'Inny plik',
  download: 'Pobierz PDF',
  redacting: (page: number, pages: number) => `Strona ${page} z ${pages}…`,
  // The mark says where this word may be parted: it can be wider than the button that it is on.
  checking: 'Spraw\u00addzanie…',
  page: (n: number) => `Strona ${n}`,
  becomesPicture: 'Stanie się obrazem',

  hint: 'Przeciągnij po tym, co ma zniknąć. Na ekranie dotykowym najpierw przytrzymaj palec albo dotknij „Prostokąt” i przesuń go na miejsce.',
  pictures: 'Strona z prostokątem jest zapisywana jako obraz: jej tekstu nie da się już zaznaczyć ani przeszukać. Strony bez prostokąta zostają bez zmian.',

  opposite: {
    click: 'Teraz kliknij przeciwległy róg. Esc anuluje.',
    tap: 'Teraz dotknij przeciwległego rogu.',
  },

  digitallySigned: 'Ten plik ma podpis cyfrowy. W nowym pliku nie jest on już ważny.',
  unlocked: 'Pobrany plik nie będzie miał hasła. Uważaj, komu go wysyłasz.',
  unreadable: (pages: string, count: number) => (count > 1
    ? `Stron ${pages} nie da się odczytać w całości, więc nie wiadomo na pewno, co ze sobą niosą. Umieść prostokąt także na każdej z nich, choćby mały i w pustym miejscu: wtedy też staną się obrazami.`
    : `Strony ${pages} nie da się odczytać w całości, więc nie wiadomo na pewno, co ze sobą niesie. Umieść prostokąt także na niej, choćby mały i w pustym miejscu: wtedy też stanie się obrazem.`),
  undrawn: (page: number) => `Plik nie został zapisany. Strony ${page} nie można tu pokazać w całości i część jej treści by przepadła. Wydrukuj dokument do PDF z innego programu i spróbuj z nowym plikiem.`,
  noRoom: 'Przeglądarce zabrakło pamięci podczas rysowania strony. Zamknij inne karty i spróbuj ponownie.',
  saveFailed: 'Nie udało się zapisać pliku. Twoje prostokąty nadal tu są. Spróbuj ponownie.',
  unsaved: 'Masz niepobrane prostokąty. Odrzucić je?',

  done: 'Pobrano i sprawdzono',
  checked: 'Sprawdzono',
  nowPictures: (count: number) => plural('pl', count, {
    one: `${count} strona jest teraz obrazem i pod jej prostokątami nie ma nic.`,
    few: `${count} strony są teraz obrazami i pod ich prostokątami nie ma nic.`,
    many: `${count} stron jest teraz obrazami i pod ich prostokątami nie ma nic.`,
    other: `${count} strony są teraz obrazami i pod ich prostokątami nie ma nic.`,
  }),
  alsoPictures: (count: number) => plural('pl', count, {
    one: `Jeszcze ${count} strona jest teraz obrazem. Zawiera tę samą grafikę co strona z prostokątem, więc to, co zakryto, nadal w niej było, choć niewidoczne.`,
    few: `Jeszcze ${count} strony są teraz obrazami. Zawierają tę samą grafikę co strona z prostokątem, więc to, co zakryto, nadal w nich było, choć niewidoczne.`,
    many: `Jeszcze ${count} stron jest teraz obrazami. Zawierają tę samą grafikę co strona z prostokątem, więc to, co zakryto, nadal w nich było, choć niewidoczne.`,
    other: `Jeszcze ${count} strony są teraz obrazami. Zawierają tę samą grafikę co strona z prostokątem, więc to, co zakryto, nadal w nich było, choć niewidoczne.`,
  }),
  changed: (count: number) => plural('pl', count, {
    one: `Jeszcze ${count} strona jest teraz obrazem. W przeciwnym razie wyglądałaby w nowym pliku inaczej.`,
    few: `Jeszcze ${count} strony są teraz obrazami. W przeciwnym razie wyglądałyby w nowym pliku inaczej.`,
    many: `Jeszcze ${count} stron jest teraz obrazami. W przeciwnym razie wyglądałyby w nowym pliku inaczej.`,
    other: `Jeszcze ${count} strony są teraz obrazami. W przeciwnym razie wyglądałyby w nowym pliku inaczej.`,
  }),
  closed: 'W nowym pliku są jeszcze załączniki lub inne dane, których nie da się przeszukać. To, co zakryto, może być także w nich:',
  closedData: 'dane nieznanego rodzaju',
  closedFiles: 'Otwórz załączniki i przejrzyj je samodzielnie.',
  closedNext: 'Jeśli umieścisz prostokąt także na tej samej stronie, choćby mały i w pustym miejscu, i pobierzesz ponownie, strona stanie się obrazem i nic z tego nie trafi do nowego pliku.',
  fontTells: 'W nowym pliku jest jeszcze czcionka, która zdradza, jakie litery były pod prostokątami. Ktoś może na tej podstawie odgadnąć, co zakryto:',
  searched: 'W nowym pliku szukano tekstu, który był pod prostokątami. Nie ma go tam:',
  searchedRest: 'W pozostałej części nowego pliku szukano tekstu, który był pod prostokątami. Nie ma go tam:',
  tooShort: 'Pojedyncza litera lub cyfra występuje na prawie każdej stronie, dlatego jej nie szukano. Te sprawdź samodzielnie:',
  unread: 'Plik nie podaje, jaką literą jest „\ufffd”, dlatego wyszukiwanie mogło pominąć te teksty. Sprawdź je samodzielnie:',
  unreadOn: (pages: string, count: number) => `Na ${count > 1 ? 'stronach' : 'stronie'} ${pages} plik nie przy każdej literze podaje, jaka to litera, dlatego wyszukiwanie mogło coś pominąć. Przejrzyj ${count > 1 ? 'je' : 'ją'} samodzielnie.`,
  nothingToSearch: 'Pod prostokątami nie było tekstu do wyszukania: strona jest skanem albo prostokąty zakrywają tylko obrazy i puste miejsca.',
  renamed: 'Nazwa pliku zawierała to, co zakryto, dlatego nowy plik ma inną nazwę.',
  blind: 'Tekstu w obrazach i na zeskanowanych stronach nie da się wyszukać. Przejrzyj je samodzielnie.',
  dropped: 'Nowy plik nie zawiera tytułu, autora ani zakładek z oryginału, ani plików załączonych do całego dokumentu. Pozostałe strony zachowują wszystko, co na nich widać, także komentarze i wypełnione pola.',

  sticksOut: 'Część zakrytej treści nadal widać',
  sticksOutWhy: 'Prostokąty zakrywają to tylko częściowo. To, co wystaje, może wystarczyć, by odczytać resztę lub się jej domyślić:',
  coverAllNext: 'Zakryj to w całości i pobierz ponownie.',
  coverAll: 'Zakryj w całości',

  stillThere: 'Ten sam tekst jest też w innych miejscach',
  stillThereWhy: 'Pod prostokątami nie zostało nic. Ale to, co zakryto, jest zapisane także gdzie indziej i tam nadal da się to przeczytać:',
  outOfSight: 'gdzie indziej w pliku, na przykład w pieczątce lub poza widoczną częścią strony',
  stillThereNext: 'Zakryj to także tam i pobierz ponownie.',
  coverThere: 'Zakryj także tam',
  coveredThere: (count: number) => `Dodane prostokąty: ${count}. Sprawdź wynik i pobierz ponownie.`,
  noneAdded: 'Nie dodano żadnych prostokątów. Jeśli coś jest jeszcze odkryte, zakryj to ręcznie i pobierz ponownie.',
  downloadAnyway: 'Pobierz bez zmian',
  shareAnyway: 'Udostępnij bez zmian',

  unseen: 'Nie wszystko można pokazać',
  unseenOn: (pages: string, count: number) => `Na ${count > 1 ? 'stronach' : 'stronie'} ${pages} jest coś, czego nie można tu pokazać, więc być może nic o tym nie wiesz. Pozostaje to w pliku, który pobierasz. Otwórz oryginał w innym programie i przejrzyj ${count > 1 ? 'te strony' : 'tę stronę'}. Jeśli coś ma stamtąd zniknąć, wydrukuj dokument do PDF z tamtego programu i zacznij od nowa z nowym plikiem.`,
};

export default texts;
