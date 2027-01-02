import { grain, jpeg, test } from '@jackofsome/e2e';
// The same on a page of the site that has made photos.
const WAYS = { '8 x 16 MB': [8, 2 ** 24], '16 x 16 MB': [16, 2 ** 24], '32 x 16 MB': [32, 2 ** 24], '64 x 16 MB': [64, 2 ** 24], '4 x 256 MB': [4, 2 ** 28], 'nothing': [0, 0] };
test('how soon the browser looks', async ({ page, site }) => {
  test.setTimeout(400_000);
  await site.open('/resize'); await site.give(jpeg('photo.jpg', 600, 400, grain, { quality: 0.9 })); const side = page.getByLabel('Longest side up to');
  for (let n = 300; n > 288; n--) { await side.fill(String(n)); await page.getByText(new RegExp(`^${n} × `)).waitFor(); }
  const { look } = await import('../../../trial/corpus/looks.mjs');
  for (const [name, way] of Object.entries(WAYS)) { const all: string[] = []; for (let n = 0; n < 4; n++) all.push(await page.evaluate(look as (way: number[]) => Promise<string>, way)); console.log(`  on the site, ${name}: ${all.join(' | ')}`); }
});
