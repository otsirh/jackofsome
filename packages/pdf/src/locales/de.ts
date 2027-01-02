import type { Texts } from './en.ts';

const texts: Texts = {
  title: 'Diese Datei ist passwortgeschützt',
  password: 'Passwort',
  show: 'Passwort anzeigen',
  wrong: 'Falsches Passwort. Versuche es noch einmal.',
  open: 'Öffnen',
  cancel: 'Abbrechen',
  otherLock: 'Dieses PDF ist geschützt. Nur bestimmte Personen oder Programme können es öffnen, und ein Passwort hilft hier nicht. Wenn es sich bei dir in einem anderen Programm öffnen lässt und der Eigentümer es erlaubt, speichere dort eine Kopie ohne diesen Schutz oder drucke es als PDF und öffne die neue Datei hier.',
  notYet: 'Diese Seite kann noch nicht vollständig angezeigt werden.',
  unread: 'Etwas auf dieser Seite kann hier nicht angezeigt werden. Es bleibt in der Datei.',
  unshown: 'Diese Seite kann hier nicht angezeigt werden. Ihr Inhalt bleibt in der Datei.',
  pagesMissing: 'Dieses PDF ist unvollständig: Einige Seiten fehlen. Die neue Datei enthält nur die Seiten, die noch da sind. Wenn du die fehlenden brauchst, lade das PDF noch einmal herunter oder lass dir ein neues schicken.',
  print: 'Lade zum Drucken das PDF herunter und drucke dann diese Datei.',
  portfolio: 'Dieses PDF ist ein Portfolio: Die Dokumente darin sind angehängte Dateien, und dieses Werkzeug bearbeitet nur das Deckblatt. Speichere die Dokumente, die du brauchst, mit Adobe Reader und öffne sie hier.',
  wrapper: 'Dieses PDF ist nur ein Deckblatt. Das eigentliche Dokument steckt darin und ist geschützt: Nur bestimmte Personen oder Programme können es öffnen, dieses Werkzeug nicht. Wenn es sich bei dir in einem anderen Programm öffnen lässt und der Eigentümer es erlaubt, speichere dort eine Kopie ohne diesen Schutz oder drucke es als PDF und öffne die neue Datei hier.',
  lockedFiles: 'Die an dieses PDF angehängten Dateien sind passwortgeschützt. In der neuen Datei sind sie nicht enthalten, aber aus dem Original kannst du sie weiterhin öffnen, zum Beispiel mit Adobe Reader.',
  formStopped: (pages: string, count: number) => `Auf ${count > 1 ? 'den Seiten' : 'Seite'} ${pages} macht das Formular nicht mehr alles von selbst, zum Beispiel eine Summe ausrechnen. Wenn du dort etwas änderst, korrigiere auch von Hand, was davon abhängt.`,
};

export default texts;
