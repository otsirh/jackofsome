/** Today's date the way it is written on paper in this language. */
export function today(lang: string, now = new Date(), preferred: readonly string[] = navigator.languages): string {
  // The browser knows the country too, and English dates differ between countries.
  const tag = preferred.find((candidate) => candidate.toLowerCase().split('-')[0] === lang) ?? (lang === 'en' ? 'en-GB' : lang);
  return new Intl.DateTimeFormat(tag, { day: '2-digit', month: '2-digit', year: 'numeric', numberingSystem: 'latn', calendar: 'gregory' })
    .format(now)
    .replaceAll(/[\u200e\u200f\u061c]/g, '') // Invisible marks that a PDF font cannot draw.
    .replace(/(?<!\s)\s*г\.$/, ''); // Bulgarian forms already have it printed.
}
