import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'PDF-Dateien und Fotos hier ablegen',
  choose: 'Dateien wählen',
  local: 'Die Dateien bleiben in deinem Browser. Sie werden nie hochgeladen.',
  opening: 'Wird geöffnet…',
  failures: {
    word: 'Das ist eine Word-Datei. Speichere sie als PDF und füge sie erneut hinzu.',
    xfa: 'Dieses Formular kann nur Adobe Reader öffnen. Drucke es dort als PDF und füge die neue Datei hinzu.',
    invalid: 'Die Datei lässt sich nicht als PDF öffnen. Vielleicht ist sie beschädigt oder ein anderer Dateityp.',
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
  digitallySigned: 'Eine der Dateien ist digital signiert. Die Signatur bleibt in der neuen Datei sichtbar, ist aber nicht mehr gültig.',
  unlocked: 'Die heruntergeladene Datei hat kein Passwort. Pass auf, wem du sie schickst.',
  saveFailed: 'Die Datei konnte nicht gespeichert werden. Deine Seiten sind noch da.',
  sourceFailed: (name: string) => `${name} ist beschädigt und kann nicht übernommen werden. Entferne die Seiten daraus und versuche es erneut.`,
  unsaved: 'Deine Seiten wurden nicht heruntergeladen. Verwerfen?',
};

export default texts;
