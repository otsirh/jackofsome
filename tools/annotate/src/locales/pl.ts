import type { Texts } from './en.ts';

const move = 'Przesuwaj klawiszami strzałek, a z klawiszem Shift większymi krokami.';
const leave = 'Delete usuwa, a Esc prowadzi z powrotem do narzędzi.';

const texts: Texts = {
  dropTitle: 'Wklej zrzut ekranu (⌘V lub Ctrl+V) albo upuść tu obraz',
  choose: 'Wybierz obraz',
  paste: 'Wklej',
  local: 'Obraz zostaje w Twojej przeglądarce. Nigdzie nie jest wysyłany.',
  openFailed: 'Ta przeglądarka nie może otworzyć tego obrazu. Spróbuj z plikiem PNG lub JPG.',
  nothingToPaste: 'Brak skopiowanego obrazu albo przeglądarka nie daje do niego dostępu. Naciśnij ⌘V lub Ctrl+V.',
  tools: {
    select: 'Zaznacz', arrow: 'Strzałka', box: 'Ramka', ellipse: 'Okrąg', marker: 'Zakreślacz',
    pen: 'Pióro', text: 'Tekst', step: 'Numer', hide: 'Ukryj', crop: 'Przytnij',
  },
  hints: {
    select: 'Kliknij element, aby go przesunąć lub zmienić.',
    arrow: 'Przeciągnij w stronę tego, co chcesz wskazać.',
    box: 'Przeciągnij wokół fragmentu obrazu.',
    ellipse: 'Przeciągnij wokół fragmentu obrazu.',
    marker: 'Przeciągnij po tym, co chcesz wyróżnić.',
    pen: 'Rysuj swobodnie.',
    text: 'Kliknij tam, gdzie chcesz pisać.',
    step: 'Kliknij, aby wstawić kolejny numer.',
    hide: 'Przeciągnij po tym, czego nie może być widać. Zostanie całkowicie zakryte i nie da się tego odzyskać z gotowego obrazu.',
    crop: 'Przeciągnij wokół części, która ma zostać.',
  },
  twoFingers: 'Dwoma palcami przesuniesz obraz.',

  opposite: {
    click: 'Teraz kliknij przeciwległy róg. Esc anuluje.',
    tap: 'Teraz dotknij przeciwległego rogu.',
  },
  target: {
    click: 'Teraz kliknij to, na co ma wskazywać strzałka. Esc anuluje.',
    tap: 'Teraz dotknij tego, na co ma wskazywać strzałka.',
  },

  keys: {
    put: 'Bez myszy: naciśnij Enter, a pojawi się na środku.',
    crop: 'Bez myszy: naciśnij Enter, a na środku pojawi się ramka.',
    select: 'Bez myszy: przejdź do niego klawiszem Tab.',
    pen: 'Do rysowania potrzebna jest mysz, palec lub rysik.',
    typing: 'Gdy skończysz, naciśnij Esc.',
    arrow: `${move} Klawisz Tab prowadzi do obu końców strzałki. ${leave}`,
    area: `${move} Klawisz Tab prowadzi do rogów. ${leave}`,
    text: `Enter otwiera tekst. ${move} ${leave}`,
    other: `${move} ${leave}`,
    frame: `${move} Klawisz Tab prowadzi do rogów. Enter przycina obraz, a Esc zostawia go bez zmian.`,
    handle: move,
  },
  names: { marker: 'Zakreślenie', pen: 'Kreska piórem', step: (n: number) => `Numer ${n}`, hide: 'Ukryta część', frame: 'Część, która zostanie' },
  ends: ['Początek', 'Grot'],
  corners: ['Lewy górny róg', 'Prawy górny róg', 'Prawy dolny róg', 'Lewy dolny róg'],
  removed: 'Usunięto.',
  cropped: 'Obraz został przycięty.',
  colors: { red: 'Czerwony', yellow: 'Żółty', green: 'Zielony', blue: 'Niebieski', black: 'Czarny', white: 'Biały' },
  sizes: ['Cienka', 'Średnia', 'Gruba'],
  undo: 'Cofnij',
  redo: 'Ponów',
  remove: 'Usuń',
  uncrop: 'Przywróć cały obraz',
  other: 'Inny obraz',
  copy: 'Kopiuj',
  copied: 'Skopiowano',
  copyFailed: 'Przeglądarka nie pozwoliła na kopiowanie. Zamiast tego pobierz obraz.',
  download: 'Pobierz',
  downloadFailed: 'Nie udało się zapisać obrazu. Twoje zmiany nadal tu są. Spróbuj przyciąć go do mniejszego fragmentu.',
  tooLarge: 'Ten obraz jest za duży dla tej przeglądarki. Twoje zmiany nadal tu są. Spróbuj przyciąć go do mniejszego fragmentu.',
  capped: 'Obraz jest za duży dla tej przeglądarki, dlatego wyszedł mniejszy.',
  tooLong: 'Tekst jest za długi i nie zmieści się na obrazie, więc zabraknie jego końca. Skróć go.',
  unsaved: 'Masz zmiany, które nie zostały skopiowane ani pobrane. Odrzucić je?',
  canvas: 'Obraz z adnotacjami',
};

export default texts;
