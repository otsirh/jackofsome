import type { Texts } from './en.ts';

const texts: Texts = {
  cutOff: 'Die Datei ist unvollständig: Ein Teil des Bildes fehlt. Lade sie noch einmal herunter oder kopiere sie neu.',
  mistake: 'In dieser Zeichnung ist ein Fehler, deshalb können Browser sie nicht anzeigen. Öffne sie in dem Programm, mit dem sie gemacht wurde, und speichere sie neu.',
  endless: 'Diese Zeichnung wiederholt ihre Teile so oft, dass der Browser nie damit fertig würde. Speichere sie in dem Programm, mit dem sie gemacht wurde, als PNG.',
  blank: 'In dieser Zeichnung ist nichts zu sehen.',
  lacksPictures: 'Einige Bilder in dieser Zeichnung liegen in anderen Dateien, und die sind nicht hier. Bette sie in dem Programm ein, mit dem die Zeichnung gemacht wurde, und speichere sie neu.',
  lacksFonts: (names: string, count: number) =>
    `Dieser Browser hat ${count > 1 ? 'die Schriften' : 'die Schrift'} ${names} nicht, deshalb sieht der Text in dieser Zeichnung anders aus. Wandle ihn in dem Programm, mit dem die Zeichnung gemacht wurde, in Pfade (Kurven) um und speichere sie neu.`,
  animated: 'Aus einer Animation wird ein Standbild.',
  refused: 'Dieser Browser lässt die Website nicht auslesen, was sie gezeichnet hat. Das Bild wäre falsch geworden, deshalb wurde es nicht erstellt.',
  allow: 'Erlaube dieser Website, Canvas-Bilddaten zu verwenden, und versuche es erneut. Fragt der Browser nicht von selbst, klicke auf das kleine Bildsymbol am Anfang der Adressleiste.',
  still: 'Noch immer nicht erlaubt. Wenn der Browser weder fragt noch so ein Symbol zeigt, nimm einen anderen Browser.',
  again: 'Erneut versuchen',
};

export default texts;
