import { expect, test } from '@jackofsome/e2e';

// Letters that have two capitals, capitals that have two small letters, one letter that becomes several, and accents that go.
// Every browser has a table of its own for this, and the one of Firefox does not have the capitals of Greek.
const LINES = [
  ['istanbul ışık kırmızı', 'İSTANBUL IŞIK KIRMIZI'],
  ['Hauptstraße 5', 'HAUPTSTRASSE 5'],
  ['Αθήνα, 5 Μαΐου', 'ΑΘΗΝΑ, 5 ΜΑΪΟΥ'],
  ['Μάιος ή ρολόι', 'ΜΑΪΟΣ Ή ΡΟΛΟΪ'],
  ['oﬃce', 'OFFICE'],
  ['և', 'ԵՒ'],
] as const;

test('where case does not count, a text is the same as in capitals, and another letter is still another', async ({ page, site }) => {
  await site.open('/diff');
  const before = page.getByRole('textbox', { name: 'Old version' });
  const after = page.getByRole('textbox', { name: 'New version' });
  await before.fill(LINES.map(([small]) => small).join('\n'));
  await after.fill(LINES.map(([, capitals]) => capitals).join('\n'));
  await expect(page.getByRole('table')).toBeVisible();
  await page.getByRole('checkbox', { name: 'Ignore upper and lower case' }).check();
  await expect(page.getByRole('status')).toContainText('No differences to show.');

  // Two pairs of words with the same capitals.
  await before.fill('Maße und Gewichte\nξέρω πού είναι');
  await after.fill('Masse und Gewichte\nξέρω που είναι');
  await expect(page.getByRole('status')).toHaveText('2 lines changed');
  await expect(page.locator('del')).toHaveText(['ß', 'πού']);
  await expect(page.locator('ins')).toHaveText(['ss', 'που']);
});
