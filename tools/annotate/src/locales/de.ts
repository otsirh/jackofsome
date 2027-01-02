import type { Texts } from './en.ts';

const move = 'Zum Verschieben nimm die Pfeiltasten, mit der Umschalttaste geht es in größeren Schritten.';
const leave = 'Entf löscht, und Esc führt zurück zu den Werkzeugen.';

const texts: Texts = {
  dropTitle: 'Screenshot mit ⌘V oder Strg+V einfügen oder ein Bild hier ablegen',
  choose: 'Bild wählen',
  paste: 'Einfügen',
  local: 'Das Bild bleibt in deinem Browser. Es wird nie hochgeladen.',
  openFailed: 'Dieser Browser kann das Bild nicht öffnen. Probiere PNG oder JPG.',
  nothingToPaste: 'Es wurde kein Bild kopiert, oder der Browser gibt keinen Zugriff darauf. Probiere ⌘V oder Strg+V.',
  tools: {
    select: 'Auswählen', arrow: 'Pfeil', box: 'Rahmen', ellipse: 'Kreis', marker: 'Marker',
    pen: 'Stift', text: 'Text', step: 'Nummer', hide: 'Verdecken', crop: 'Zuschneiden',
  },
  hints: {
    select: 'Klicke etwas an, um es zu verschieben oder zu ändern.',
    arrow: 'Ziehe dorthin, wo der Pfeil hinzeigen soll.',
    box: 'Ziehe einen Rahmen um einen Teil des Bildes.',
    ellipse: 'Ziehe einen Kreis um einen Teil des Bildes.',
    marker: 'Ziehe über das, was du hervorheben willst.',
    pen: 'Zeichne frei.',
    text: 'Klicke dorthin, wo du schreiben willst.',
    step: 'Klicke, um die nächste Nummer zu setzen.',
    hide: 'Ziehe über das, was niemand sehen soll. Es wird vollständig verdeckt und lässt sich aus dem fertigen Bild nicht wiederherstellen.',
    crop: 'Ziehe um den Teil, den du behalten willst.',
  },
  twoFingers: 'Mit zwei Fingern verschiebst du das Bild.',

  opposite: {
    click: 'Klicke jetzt auf die Ecke gegenüber. Esc bricht ab.',
    tap: 'Tippe jetzt auf die Ecke gegenüber.',
  },
  target: {
    click: 'Klicke jetzt auf das, worauf der Pfeil zeigen soll. Esc bricht ab.',
    tap: 'Tippe jetzt auf das, worauf der Pfeil zeigen soll.',
  },

  keys: {
    put: 'Ohne Maus: Drücke die Eingabetaste, und es erscheint in der Mitte.',
    crop: 'Ohne Maus: Drücke die Eingabetaste, und in der Mitte erscheint ein Rahmen.',
    select: 'Ohne Maus kommst du mit der Tabulatortaste hin.',
    pen: 'Zum Zeichnen brauchst du Maus, Finger oder Stift.',
    typing: 'Drücke Esc, wenn du fertig bist.',
    arrow: `${move} Mit Tab kommst du zu den beiden Enden. ${leave}`,
    area: `${move} Mit Tab kommst du zu den Ecken. ${leave}`,
    text: `Die Eingabetaste öffnet den Text. ${move} ${leave}`,
    other: `${move} ${leave}`,
    frame: `${move} Mit Tab kommst du zu den Ecken. Die Eingabetaste schneidet das Bild zu, und Esc lässt es, wie es ist.`,
    handle: move,
  },
  names: { marker: 'Hervorhebung', pen: 'Freihandlinie', step: (n: number) => `Nummer ${n}`, hide: 'Verdeckter Teil', frame: 'Teil, der bleibt' },
  ends: ['Anfang', 'Spitze'],
  corners: ['Ecke oben links', 'Ecke oben rechts', 'Ecke unten rechts', 'Ecke unten links'],
  removed: 'Gelöscht.',
  cropped: 'Das Bild ist zugeschnitten.',
  colors: { red: 'Rot', yellow: 'Gelb', green: 'Grün', blue: 'Blau', black: 'Schwarz', white: 'Weiß' },
  sizes: ['Dünn', 'Mittel', 'Dick'],
  undo: 'Rückgängig',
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
  tooLong: 'Der Text ist zu lang für das Bild, und sein Ende wird fehlen. Kürze ihn.',
  unsaved: 'Du hast Änderungen, die nicht kopiert oder heruntergeladen sind. Verwerfen?',
  canvas: 'Bild mit Markierungen',
};

export default texts;
