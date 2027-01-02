import type { Texts } from './en.ts';

const texts: Texts = {
  copy: 'Kopieren',
  copied: 'Kopiert',
  copyFailed: 'Ging nicht',
  undone: 'Rückgängig gemacht.',
  redone: 'Wiederholt.',
  openFile: 'Datei öffnen',
  opening: 'Wird geöffnet…',
  clear: 'Leeren',
  earlier: 'Dein vorheriger Text ist nicht verloren.',
  bringBack: 'Zurückholen',
  onlyPart: (file: string) => `Dieser Text ist zu groß, um ihn hier zu bearbeiten${file && ` (${file})`}. Das Feld zeigt nur einen Teil davon, aber alles andere auf dieser Seite arbeitet mit dem ganzen Text.`,
  show: 'Anzeigen',
  close: 'Schließen',
  notText: 'Das ist keine Textdatei.',
  notOpened: 'Dieser Browser konnte die Datei nicht öffnen. Lade die Seite neu und versuche es noch einmal. Wenn das nicht hilft, aktualisiere den Browser oder nimm einen anderen.',
  saveFirst: 'Wenn du gerade an etwas arbeitest, speichere es vor dem Neuladen.',
  outdated: 'Die Datei wurde ohne deine letzten Änderungen erstellt. Lade sie erneut herunter.',
  onlyTaken: (names: string, count: number) =>
    `Hier ${count > 1 ? 'lassen sich nur zwei Dateien' : 'lässt sich nur eine Datei'} auf einmal öffnen. Alles außer ${names} wurde ausgelassen.`,
  others: (count: number) => `${count} weitere`,
  fileFailures: {
    folder: 'Das ist ein Ordner. Öffne ihn und lege die Datei ab, die du brauchst.',
    noRoom: 'Diese Datei ist zu groß für diesen Browser. Probiere es mit einem anderen Browser oder einer kleineren Datei.',
    nothing: 'In diesem Ordner ist nichts, was sich hier öffnen lässt.',
    tooMany: 'In diesem Ordner und seinen Unterordnern sind zu viele Dateien. Lege einen kleineren Ordner ab oder nur die Dateien, die du brauchst.',
    unreadable: 'Die Datei ließ sich nicht lesen. Vielleicht wurde sie nach dem Auswählen verschoben, gelöscht oder geändert. Wähle sie noch einmal aus.',
  },
  late: (count: number) => (count > 1
    ? 'Die Dateien sind noch nicht angekommen. Vielleicht sind sie noch aus der Cloud oder von einem anderen Computer unterwegs. Sobald sie da sind, machen wir mit ihnen weiter.'
    : 'Die Datei ist noch nicht angekommen. Vielleicht ist sie noch aus der Cloud oder von einem anderen Computer unterwegs. Sobald sie da ist, machen wir mit ihr weiter.'),
  fileList: {
    download: 'Herunterladen',
    downloadAll: 'Alle herunterladen',
    share: 'Teilen',
    packing: 'Wird vorbereitet…',
    packingFailed: 'Die Dateien ließen sich nicht zusammenpacken. Lade sie einzeln herunter.',
    remove: 'Entfernen',
    waiting: 'Wartet…',
    before: 'Das wurde mit den vorherigen Einstellungen erstellt.',
    now: 'jetzt',
    becomes: (before, after) => `${before}, jetzt ${after}`,
  },
  characters: {
    tab: 'Tabulator',
    noBreak: (code: string) => `geschütztes Leerzeichen (${code})`,
    space: (code: string) => `besonderes Leerzeichen (${code})`,
    unseen: (code: string) => `unsichtbares Zeichen (${code})`,
    other: (code: string) => `Sonderzeichen (${code})`,
    wide: 'breite Form',
    narrow: 'schmale Form',
  },
};

export default texts;
