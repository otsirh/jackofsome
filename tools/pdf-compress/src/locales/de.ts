import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'PDF hier ablegen',
  choose: 'PDF wählen',
  local: 'Die Datei bleibt in deinem Browser. Sie wird nie hochgeladen.',
  opening: 'Wird geöffnet…',
  failures: {
    word: 'Das ist eine Word-Datei. Speichere sie als PDF und füge sie erneut hinzu.',
    xfa: 'Dieses Formular kann nur Adobe Reader öffnen. Drucke es dort als PDF und füge die neue Datei hinzu.',
    'no-pages': 'In diesem PDF wurden keine Seiten gefunden. Erstelle es noch einmal oder lass dir ein neues schicken.',
    invalid: 'Die Datei lässt sich nicht als PDF öffnen. Vielleicht ist sie beschädigt oder ein anderer Dateityp. Wenn sie sich in einem anderen Programm öffnen lässt, drucke sie dort als PDF und füge die neue Datei hinzu.',
  },
  limit: 'Datei bis',
  unreadable: (example: string) => `Diese Größe lässt sich nicht lesen. Gib sie so ein: ${example}.`,
  other: 'Andere Datei',
  download: 'Herunterladen',
  pages: (count: number) => (count === 1 ? '1 Seite' : `${count} Seiten`),
  askLimit: 'Gib ein, wie groß die Datei höchstens sein darf.',
  already: 'Die Datei ist schon klein genug.',
  working: 'In Arbeit…',
  progress: (attempt: number, picture: number, pictures: number) => `Versuch ${attempt}: Bild ${picture} von ${pictures}`,
  recoded: (count: number) => (count === 1 ? '1 Bild wurde neu gespeichert, kleiner.' : `${count} Bilder wurden neu gespeichert, kleiner.`),
  lossless: 'Nichts ging verloren: Die Datei wurde nur dichter gepackt.',
  short: (limit: string) => `Auf ${limit} kommt die Datei nicht. Kleiner geht es nicht.`,
  cannot: 'Diese Datei lässt sich nicht verkleinern.',
  rest: (size: string) => `${size} der Datei sind Text, Schriften, Zeichnungen und Bilder von Arten, die unverändert bleiben.`,
  floor: 'Kleiner macht dieses Werkzeug die Bilder nicht. Noch kleiner, und Kleingedrucktes darin wäre nicht mehr lesbar.',
  gaveUp: 'Einige Bilder ließen sich nicht neu speichern: Vielleicht fehlt dem Browser Speicher. Ein anderer Browser oder ein Computer schafft es vielleicht.',
  broken: (count: number) => (count === 1 ? '1 Bild in der Datei ist unvollständig oder beschädigt und blieb deshalb unverändert.' : `${count} Bilder in der Datei sind unvollständig oder beschädigt und blieben deshalb unverändert.`),
  failed: 'Die Datei ließ sich nicht verkleinern. Wenn sie sich in einem anderen Programm öffnen lässt, drucke sie dort als PDF und füge die neue Datei hinzu oder nimm einen anderen Browser.',
  privateCopy: 'Das Programm, mit dem diese Datei erstellt wurde, legt darin auch eine eigene Kopie zum Bearbeiten ab. In der neuen Datei fehlt diese Kopie. Die Seiten sehen gleich aus, aber behalte das Original für spätere Änderungen.',
  digitallySigned: 'Diese Datei ist digital signiert. Die Signatur bleibt in der neuen Datei sichtbar, ist aber nicht mehr gültig.',
  unlocked: 'Die heruntergeladene Datei hat kein Passwort. Pass auf, wem du sie schickst.',
  kept: 'Text bleibt Text: Er lässt sich weiter durchsuchen und kopieren. Nur die Bilder in der Datei werden neu gespeichert, mit weniger Pixeln und etwas gröber.',
};

export default texts;
