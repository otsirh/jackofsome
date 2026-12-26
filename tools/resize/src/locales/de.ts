import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'Bilder hier ablegen',
  choose: 'Bilder wählen',
  local: 'Die Bilder bleiben in deinem Browser. Sie werden nie hochgeladen.',
  format: 'Format',
  maxBytes: 'Datei bis',
  maxSide: 'Lange Seite bis',
  pixels: 'px',
  unreadable: (example: string) => `Diese Größe lässt sich nicht lesen. Gib sie so ein: ${example}.`,
  add: 'Bilder hinzufügen',
  download: 'Herunterladen',
  downloadAll: 'Alle herunterladen',
  packing: 'Wird vorbereitet…',
  remove: 'Entfernen',
  waiting: 'Wartet…',
  working: 'In Arbeit…',
  failures: {
    open: 'Dieser Browser kann dieses Bild nicht öffnen.',
    tooLarge: 'Dieses Bild ist zu groß für diesen Browser. Stelle für die lange Seite eine kleinere Grenze ein.',
    packing: 'Die Dateien ließen sich nicht zusammenpacken. Lade sie einzeln.',
  },
  before: 'Das wurde mit den vorherigen Einstellungen erstellt.',
  capped: 'Dieser Browser hat keinen Platz für ein so großes Bild, deshalb ist es kleiner geworden.',
  still: 'Aus einer Animation wird ein Standbild.',
  clean: 'Die neuen Dateien enthalten nichts von der Kamera, etwa den Aufnahmeort.',
};

export default texts;
