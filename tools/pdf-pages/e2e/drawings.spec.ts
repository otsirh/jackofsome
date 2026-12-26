import { expect, pdf, test, textFile } from '@jackofsome/e2e';

const [BLUE, WHITE] = ['#3050c0', '#ffffff'];
const chart = textFile('chart.svg', `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100">
  <rect x="50" width="100" height="100" fill="${BLUE}"/><text x="5" y="20" font-size="9" font-family="Nowhere Sans">Year</text></svg>`);

test('a drawing dropped together with a PDF becomes a page of it, on white paper', async ({ page, site, looks }) => {
  await site.open('/');
  await site.drop([await pdf('letter.pdf', ['Letter']), chart]);
  await expect(page.getByRole('listitem').getByRole('button', { name: /^Page \d+\. / })).toHaveCount(2);
  await expect(page.getByRole('status').filter({ hasText: 'This browser does not have the font Nowhere Sans, ' })).toBeVisible();
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));

  const look = await looks.pdf(saved, { page: 2 });
  const bar = look.find(BLUE, 12)!;
  expect(bar.width / bar.height).toBeCloseTo(1, 1);
  for (const x of [bar.x - 5, bar.x + bar.width + 5]) expect(look.at(x, bar.y + bar.height / 2)).toBeColor(WHITE);
});
