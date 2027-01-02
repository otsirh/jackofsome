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
  leftOut: (names: string, count: number) =>
    `Dieses Werkzeug kann ${names} nicht öffnen, deshalb ${count > 1 ? 'wurden sie' : 'wurde die Datei'} ausgelassen.`,
  tools: 'Werkzeuge',
  loading: 'Wird geladen…',
  notFound: 'Diese Seite gibt es nicht.',
  home: 'Zur Startseite',
  notYet: 'Die Sprache wurde noch nicht geändert.',
  saveFirst: 'Wenn du gerade an etwas arbeitest, speichere es vor dem Neuladen.',
  insideApp: 'Diese Seite ist in einer anderen App geöffnet, und dort lassen sich Dateien womöglich nicht speichern. Öffne die Seite in deinem Browser:',
  copyAddress: 'Adresse kopieren',
  ready: (name: string) => `${name} ist fertig.`,
  noRoom: 'Die Datei ließ sich nicht speichern, weil der Browser keinen Platz für sie hat. In einem Inkognito-Fenster gibt es davon wenig. Schließe die anderen Tabs darin und probiere es noch einmal, oder öffne die Seite in einem normalen Fenster.',
  licenses: 'Open-Source-Lizenzen',
};

export default texts;
