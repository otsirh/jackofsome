import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'PDF hier ablegen',
  choose: 'PDF wählen',
  local: 'Die Datei bleibt in deinem Browser. Sie wird nie hochgeladen.',
  why: 'Ein schwarzer Balken über dem Text entfernt ihn nicht: Der Text bleibt in der Datei und lässt sich weiter kopieren. Hier wird jede markierte Seite als Bild neu gezeichnet, sodass unter den Balken nichts übrig bleibt.',
  opening: 'Wird geöffnet…',
  openErrors: {
    invalid: 'Diese Datei lässt sich nicht als PDF öffnen. Vielleicht ist sie beschädigt oder ein anderer Dateityp. Wenn sie sich in einem anderen Programm öffnen lässt, drucke sie dort als PDF und probiere die neue Datei.',
    word: 'Das ist eine Word-Datei. Öffne sie in Word, Pages oder Google Docs, speichere sie als PDF und lege sie hier ab.',
    xfa: 'Das ist ein XFA-Formular, das nur Adobe Reader öffnen kann. Drucke es dort als PDF und probiere die neue Datei.',
    'no-pages': 'In diesem PDF wurden keine Seiten gefunden. Erstelle es noch einmal oder lass dir ein neues schicken.',
  },

  box: 'Balken',
  remove: 'Löschen',
  corners: ['Ecke oben links', 'Ecke oben rechts', 'Ecke unten rechts', 'Ecke unten links'],
  removed: 'Gelöscht.',
  /** What the keyboard does with a box, and with a corner of it. */
  keys: {
    box: 'Zum Verschieben nimm die Pfeiltasten, mit der Umschalttaste geht es in größeren Schritten. Mit Tab kommst du zu den Ecken. Entf löscht, und Esc führt zurück zu den Werkzeugen.',
    corner: 'Zum Verschieben nimm die Pfeiltasten, mit der Umschalttaste geht es in größeren Schritten.',
  },
  undo: 'Rückgängig',
  redo: 'Wiederholen',
  zoomIn: 'Vergrößern',
  zoomOut: 'Verkleinern',
  zoomFit: 'An Breite anpassen',
  otherFile: 'Andere Datei',
  download: 'PDF herunterladen',
  redacting: (page: number, pages: number) => `Seite ${page} von ${pages}…`,
  checking: 'Wird geprüft…',
  page: (n: number) => `Seite ${n}`,
  becomesPicture: 'Wird zum Bild',

  hint: 'Ziehe über das, was verschwinden soll. Auf einem Touchscreen erst gedrückt halten oder auf „Balken“ tippen und ihn an die richtige Stelle schieben.',
  pictures: 'Eine Seite mit Balken wird als Bild gespeichert: Ihr Text lässt sich nicht mehr markieren oder durchsuchen. Seiten ohne Balken bleiben, wie sie sind.',

  opposite: {
    click: 'Klicke jetzt auf die Ecke gegenüber. Esc bricht ab.',
    tap: 'Tippe jetzt auf die Ecke gegenüber.',
  },

  digitallySigned: 'Diese Datei ist digital signiert. In der neuen Datei ist die Signatur nicht mehr gültig.',
  unlocked: 'Die heruntergeladene Datei hat kein Passwort. Pass auf, wem du sie schickst.',
  unreadable: (pages: string, count: number) => (count > 1
    ? `Die Seiten ${pages} lassen sich nicht vollständig lesen, daher ist unklar, was sie mit sich tragen. Setze auch auf jede davon einen Balken, selbst einen kleinen an einer leeren Stelle: Dann werden auch sie zu Bildern.`
    : `Seite ${pages} lässt sich nicht vollständig lesen, daher ist unklar, was sie mit sich trägt. Setze auch dort einen Balken, selbst einen kleinen an einer leeren Stelle: Dann wird auch sie zum Bild.`),
  undrawn: (page: number) => `Die Datei wurde nicht gespeichert. Seite ${page} lässt sich hier nicht vollständig anzeigen, und ein Teil davon wäre verloren gegangen. Drucke das Dokument in einem anderen Programm als PDF und probiere die neue Datei.`,
  noRoom: 'Dem Browser ist beim Zeichnen einer Seite der Speicher ausgegangen. Schließe andere Tabs und versuche es erneut.',
  saveFailed: 'Die Datei konnte nicht gespeichert werden. Deine Balken sind noch da. Versuche es erneut.',
  unsaved: 'Du hast Balken, die nicht heruntergeladen sind. Verwerfen?',

  done: 'Heruntergeladen und geprüft',
  checked: 'Geprüft',
  nowPictures: (count: number) => (count === 1 ? '1 Seite ist jetzt ein Bild, unter ihren Balken ist nichts mehr.' : `${count} Seiten sind jetzt Bilder, unter ihren Balken ist nichts mehr.`),
  alsoPictures: (count: number) => (count === 1
    ? '1 weitere Seite ist jetzt ein Bild. Sie enthält dieselbe Grafik wie eine Seite mit Balken. Das Verdeckte war deshalb noch darin, nur nicht zu sehen.'
    : `${count} weitere Seiten sind jetzt Bilder. Sie enthalten dieselbe Grafik wie eine Seite mit Balken. Das Verdeckte war deshalb noch darin, nur nicht zu sehen.`),
  changed: (count: number) => (count === 1
    ? '1 weitere Seite ist jetzt ein Bild. Sonst hätte sie in der neuen Datei anders ausgesehen.'
    : `${count} weitere Seiten sind jetzt Bilder. Sonst hätten sie in der neuen Datei anders ausgesehen.`),
  closed: 'Die neue Datei enthält noch angehängte Dateien oder andere Daten, die sich nicht durchsuchen lassen. Auch darin kann stehen, was du verdeckt hast:',
  closedData: 'Daten unbekannter Art',
  closedFiles: 'Öffne die angehängten Dateien und sieh sie selbst durch.',
  closedNext: 'Wenn du auch auf dieselbe Seite einen Balken setzt, selbst einen kleinen an einer leeren Stelle, und die Datei erneut herunterlädst, wird die Seite zum Bild, und nichts davon kommt in die neue Datei.',
  fontTells: 'Die neue Datei enthält noch eine Schrift, die verrät, welche Buchstaben unter den Balken standen. Daraus könnte jemand erraten, was du verdeckt hast:',
  searched: 'Die neue Datei wurde nach dem Text durchsucht, der unter den Balken stand. Er ist nicht mehr da:',
  searchedRest: 'Der Rest der neuen Datei wurde nach dem Text durchsucht, der unter den Balken stand. Dort ist er nicht mehr:',
  tooShort: 'Ein einzelner Buchstabe oder eine einzelne Ziffer steht auf fast jeder Seite, deshalb wurde nicht danach gesucht. Sieh selbst nach:',
  unread: 'Die Datei verrät nicht, welcher Buchstabe „\ufffd“ ist, deshalb kann die Suche diese Texte übersehen haben. Sieh selbst nach:',
  unreadOn: (pages: string, count: number) => `Auf ${count > 1 ? 'den Seiten' : 'Seite'} ${pages} verrät die Datei nicht bei jedem Buchstaben, welcher es ist, deshalb kann die Suche dort etwas übersehen haben. Sieh dort selbst nach.`,
  nothingToSearch: 'Unter den Balken stand kein Text, nach dem sich suchen ließe: Die Seite ist ein Scan, oder die Balken verdecken nur Bilder und leere Stellen.',
  renamed: 'Der Dateiname enthielt das Verdeckte, deshalb hat die neue Datei einen anderen Namen.',
  blind: 'Text in Bildern und gescannten Seiten lässt sich nicht durchsuchen. Sieh diese selbst durch.',
  dropped: 'Titel, Autor und Lesezeichen des Originals sind in der neuen Datei nicht enthalten, ebenso wenig die Dateien, die an das Dokument als Ganzes angehängt waren. Die übrigen Seiten behalten alles, was auf ihnen zu sehen ist, auch Kommentare und ausgefüllte Felder.',

  sticksOut: 'Ein Teil des Verdeckten ist noch zu sehen',
  sticksOutWhy: 'Die Balken verdecken das nur teilweise. Was neben einem Balken zu sehen ist, kann reichen, um den Rest zu lesen oder zu erraten:',
  coverAllNext: 'Verdecke es ganz und lade die Datei erneut herunter.',
  coverAll: 'Ganz verdecken',

  stillThere: 'Derselbe Text steht noch an anderen Stellen',
  stillThereWhy: 'Unter den Balken ist nichts mehr. Aber das Verdeckte steht auch anderswo und ist dort weiter lesbar:',
  outOfSight: 'anderswo in der Datei, zum Beispiel in einem Stempel oder außerhalb des sichtbaren Teils einer Seite',
  stillThereNext: 'Verdecke es auch dort und lade die Datei erneut herunter.',
  coverThere: 'Auch dort verdecken',
  coveredThere: (count: number) => `Neue Balken: ${count}. Sieh dir das Ergebnis an und lade die Datei dann erneut herunter.`,
  noneAdded: 'Es wurden keine Balken hinzugefügt. Falls noch etwas nicht verdeckt ist, verdecke es von Hand und lade die Datei dann erneut herunter.',
  downloadAnyway: 'So herunterladen',
  shareAnyway: 'So teilen',

  unseen: 'Nicht alles lässt sich anzeigen',
  unseenOn: (pages: string, count: number) => `Auf ${count > 1 ? 'den Seiten' : 'Seite'} ${pages} ist etwas, das sich hier nicht anzeigen lässt, du hast es also vielleicht nicht gesehen. Es bleibt in der Datei, die du herunterlädst. Öffne das Original in einem anderen Programm und sieh dir ${count > 1 ? 'diese Seiten' : 'diese Seite'} an. Wenn dort etwas verschwinden muss, drucke das Dokument in diesem Programm als PDF und fang mit der neuen Datei von vorn an.`,
};

export default texts;
