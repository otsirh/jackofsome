import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'Screenshot mit ⌘V oder Ctrl+V einfügen oder ein Bild hier ablegen',
  choose: 'Bild wählen',
  paste: 'Einfügen',
  local: 'Das Bild bleibt in deinem Browser. Es wird nie hochgeladen.',
  openFailed: 'Dieser Browser kann das Bild nicht öffnen. Probiere PNG oder JPG.',
  nothingToPaste: 'Es ist kein Bild kopiert oder der Browser gibt keinen Zugriff darauf. Probiere ⌘V oder Ctrl+V.',
  tools: {
    select: 'Auswählen', arrow: 'Pfeil', box: 'Rahmen', ellipse: 'Kreis', marker: 'Marker',
    pen: 'Stift', text: 'Text', step: 'Nummer', hide: 'Verdecken', crop: 'Zuschneiden',
  },
  hints: {
    select: 'Klicke etwas an, um es zu verschieben oder zu ändern.',
    arrow: 'Ziehe in Richtung dessen, worauf du zeigen willst.',
    box: 'Ziehe einen Rahmen um einen Teil des Bildes.',
    ellipse: 'Ziehe einen Kreis um einen Teil des Bildes.',
    marker: 'Ziehe über das, was du hervorheben willst.',
    pen: 'Zeichne frei.',
    text: 'Klicke dorthin, wo du schreiben willst.',
    step: 'Klicke, um die nächste Nummer zu setzen.',
    hide: 'Ziehe über das, was niemand sehen soll. Es wird vollständig verdeckt und lässt sich aus dem fertigen Bild nicht wiederherstellen.',
    crop: 'Ziehe um den Teil, den du behalten willst.',
  },
  colors: { red: 'Rot', yellow: 'Gelb', green: 'Grün', blue: 'Blau', black: 'Schwarz', white: 'Weiß' },
  sizes: ['Dünn', 'Mittel', 'Dick'],
  undo: 'Widerrufen',
  redo: 'Wiederholen',
  remove: 'Löschen',
  uncrop: 'Ganzes Bild wiederherstellen',
  other: 'Anderes Bild',
  copy: 'Kopieren',
  copied: 'Kopiert',
  copyFailed: 'Der Browser hat das Kopieren nicht erlaubt. Lade das Bild stattdessen herunter.',
  download: 'Herunterladen',
  downloadFailed: 'Das Bild konnte nicht gespeichert werden. Deine Änderungen sind noch da. Schneide einen kleineren Teil aus.',
  tooLarge: 'Dieses Bild ist zu groß für diesen Browser. Deine Änderungen sind noch da. Schneide einen kleineren Teil aus.',
  capped: 'Dieser Browser hat keinen Platz für ein so großes Bild, deshalb ist es kleiner geworden.',
  unsaved: 'Du hast Änderungen, die nicht kopiert oder heruntergeladen sind. Verwerfen?',
  canvas: 'Bild mit Markierungen',
};

export default texts;
