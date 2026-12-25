import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'Wklej zrzut ekranu (⌘V lub Ctrl+V) albo upuść tu obraz',
  choose: 'Wybierz obraz',
  paste: 'Wklej',
  local: 'Obraz zostaje w Twojej przeglądarce. Nigdzie nie jest wysyłany.',
  openFailed: 'Ta przeglądarka nie może otworzyć tego obrazu. Spróbuj PNG lub JPG.',
  nothingToPaste: 'Brak skopiowanego obrazu albo przeglądarka nie daje do niego dostępu. Spróbuj ⌘V lub Ctrl+V.',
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
  downloadFailed: 'Nie udało się zapisać obrazu. Twoje zmiany nadal tu są. Spróbuj przyciąć mniejszy fragment.',
  tooLarge: 'Ten obraz jest za duży dla tej przeglądarki. Twoje zmiany nadal tu są. Spróbuj przyciąć mniejszy fragment.',
  capped: 'Ta przeglądarka nie ma miejsca na tak duży obraz, dlatego wyszedł mniejszy.',
  unsaved: 'Masz zmiany, które nie zostały skopiowane ani pobrane. Odrzucić je?',
  canvas: 'Obraz z adnotacjami',
};

export default texts;
