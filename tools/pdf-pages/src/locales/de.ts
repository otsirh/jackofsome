import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'PDF-Dateien und Fotos hier ablegen',
  choose: 'Dateien wählen',
  local: 'Die Dateien bleiben in deinem Browser. Sie werden nie hochgeladen.',
  opening: 'Wird geöffnet…',
  goOnWithout: () => 'Ohne sie weitermachen',
  failures: {
    word: 'Das ist eine Word-Datei. Speichere sie als PDF und füge sie erneut hinzu.',
    xfa: 'Dieses Formular kann nur Adobe Reader öffnen. Drucke es dort als PDF und füge die neue Datei hinzu.',
    'no-pages': 'In diesem PDF wurden keine Seiten gefunden. Erstelle es noch einmal oder lass dir ein neues schicken.',
    invalid: 'Die Datei lässt sich nicht als PDF öffnen. Vielleicht ist sie beschädigt oder ein anderer Dateityp. Wenn sie sich in einem anderen Programm öffnen lässt, drucke sie dort als PDF und füge die neue Datei hinzu.',
    image: 'Dieser Browser kann das Bild nicht öffnen. Probiere JPG oder PNG.',
  },
  add: 'Hinzufügen',
  selectAll: 'Alle auswählen',
  selectNone: 'Auswahl aufheben',
  selected: (count: number) => `Ausgewählt: ${count}`,
  rotate: 'Drehen',
  remove: 'Löschen',
  keep: 'Nur Auswahl behalten',
  undo: 'Widerrufen',
  redo: 'Wiederholen',
  download: 'PDF laden',
  saving: 'Wird gespeichert…',
  hint: 'Ziehe die Seiten, um sie neu zu ordnen. Am Handy gedrückt halten, dann ziehen.',
  empty: 'Keine Seiten mehr.',
  page: (number: number) => `Seite ${number}`,
  from: (name: string, page: number) => `${name}, S. ${page}`,
  earlier: 'Nach vorne',
  later: 'Nach hinten',
  dragging: (count: number) => (count === 1 ? '1 Seite' : `${count} Seiten`),
  digitallySigned: 'Eine der Dateien ist digital signiert. In der neuen Datei ist die Signatur nicht mehr gültig, selbst wenn sie dort noch zu sehen ist.',
  unlocked: 'Die heruntergeladene Datei hat kein Passwort. Pass auf, wem du sie schickst.',
  attached: (names: string, count: number) => (count === 1
    ? `Es gibt eine angehängte Datei, die auf keiner Seite zu sehen ist: ${names}. Sie kommt nur in die neue Datei, wenn du sie übernimmst, denn sie kann verraten, was auf einer gelöschten Seite stand.`
    : `Es gibt angehängte Dateien, die auf keiner Seite zu sehen sind: ${names}. Sie kommen nur in die neue Datei, wenn du sie übernimmst, denn sie können verraten, was auf einer gelöschten Seite stand.`),
  include: 'In die neue Datei übernehmen',
  saveFailed: 'Die Datei konnte nicht gespeichert werden. Deine Seiten sind noch da.',
  sourceFailed: (name: string) => `${name} konnte nicht übernommen werden. Entferne die Seiten daraus und versuche es erneut.`,
  stillThere: (pages: string) => `Seite ${pages} enthält noch einen Teil einer gelöschten Seite. Er ist nicht zu sehen, aber wer die Datei bekommt, kann ihn hervorholen.`,
  asPicture: 'Als Bild gespeichert sieht die Seite genauso aus und enthält sonst nichts. Ihr Text lässt sich dann aber nicht mehr markieren, und ihre Links funktionieren nicht mehr.',
  savePicture: 'Als Bild speichern',
  downloadAnyway: 'So herunterladen',
  unsaved: 'Deine Seiten wurden nicht heruntergeladen. Verwerfen?',
};

export default texts;
