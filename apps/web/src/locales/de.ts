import type { Texts } from './en.ts';

const texts: Texts = {
  headline: 'Datei ablegen, fertig',
  lead: 'Ohne Installation, ohne Konto, ohne Bezahlung. Die Dateien werden in deinem Browser verarbeitet und nie hochgeladen.',
  drop: 'Dateien hier ablegen',
  choose: 'Dateien wählen',
  word: 'Word-Dateien lassen sich hier noch nicht öffnen. Öffne die Datei in Word, Pages oder Google Docs, speichere sie als PDF und lege sie erneut ab.',
  unsupported: 'Für diese Art von Datei gibt es noch kein Werkzeug.',
  unsupportedTogether: 'Kein Werkzeug kann diese Dateien zusammen öffnen. Probiere sie einzeln.',
  which: (name: string, count: number) => (count > 1 ? `Was soll mit diesen ${count} Dateien passieren?` : `Was soll mit ${name} passieren?`),
  tools: 'Werkzeuge',
  loading: 'Wird geladen…',
  notFound: 'Diese Seite gibt es nicht.',
  home: 'Zur Startseite',
  notYet: 'Die Sprache wurde noch nicht geändert.',
  saveFirst: 'Wenn du gerade an etwas arbeitest, speichere es vor dem Neuladen.',
};

export default texts;
