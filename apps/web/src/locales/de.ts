import type { Texts } from './en.ts';

const texts: Texts = {
  headline: 'Datei ablegen, fertig',
  lead: 'Ohne Installation, ohne Konto, ohne Bezahlung. Die Dateien werden in deinem Browser verarbeitet und nie hochgeladen.',
  drop: 'Dateien hier ablegen',
  choose: 'Dateien wählen',
  word: 'Word-Dateien lassen sich hier noch nicht öffnen. Öffne die Datei in Word, Pages oder Google Docs, speichere sie als PDF und lege sie erneut ab.',
  office: 'Für diese Art von Datei gibt es noch kein Werkzeug. Öffne die Datei in dem Programm, mit dem sie erstellt wurde, speichere sie als PDF und lege sie erneut ab.',
  image: 'Für diese Art von Bild gibt es noch kein Werkzeug. Öffne das Bild in einem anderen Programm, speichere es als PDF, JPG oder PNG und lege es erneut ab.',
  unsupported: 'Für diese Art von Datei gibt es noch kein Werkzeug.',
  unsupportedTogether: 'Kein Werkzeug kann diese Dateien zusammen öffnen. Probiere sie einzeln.',
  which: (name: string, count: number) => (count > 1 ? `Was soll mit diesen ${count} Dateien passieren?` : `Was soll mit ${name} passieren?`),
  onlyTaken: (names: string, count: number) =>
    `Hier ${count > 1 ? 'lassen sich nur zwei Dateien' : 'lässt sich nur eine Datei'} auf einmal öffnen. Alles außer ${names} wurde ausgelassen.`,
  leftOut: (names: string, count: number) =>
    `Dieses Werkzeug kann ${names} nicht öffnen, deshalb ${count > 1 ? 'wurden sie' : 'wurde die Datei'} ausgelassen.`,
  others: (count: number) => `${count} weitere`,
  tools: 'Werkzeuge',
  loading: 'Wird geladen…',
  notFound: 'Diese Seite gibt es nicht.',
  home: 'Zur Startseite',
  notYet: 'Die Sprache wurde noch nicht geändert.',
  saveFirst: 'Wenn du gerade an etwas arbeitest, speichere es vor dem Neuladen.',
  licenses: 'Open-Source-Lizenzen',
};

export default texts;
