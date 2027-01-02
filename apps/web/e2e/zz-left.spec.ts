import { testWithWorker as test } from '@jackofsome/e2e';

test.describe.configure({ timeout: 300_000 });
test('what a browser says of a page that is left while its files still come through the worker', async ({ page, host, site }) => {
  site.overlook(/./);
  const said = new Map<string, number>();
  const note = (what: string) => said.set(what, (said.get(what) ?? 0) + 1);
  await page.goto('/');
  await host.isKept(page);
  let at = '';
  page.on('console', (message) => message.type() === 'error' && note(`console at ${at}: ${message.text().slice(0, 260)}`));
  page.on('requestfailed', (request) => note(`failed at ${at}: ${request.failure()?.errorText} ${new URL(request.url()).pathname.replace(/-[\w-]{8}\./, '.')}`));
  for (let round = 0; round < 60; round++) {
    for (const [tool, next] of [['/pdf-redact', '/resize'], ['/pdf-sign', '/json']] as const) {
      at = 'rest';
      await page.goto(tool, { waitUntil: 'commit' });
      await page.waitForTimeout(round * 5);
      at = 'leaving';
      await page.goto(next, { waitUntil: 'commit' });
      await page.waitForTimeout(150);
    }
  }
  at = 'without a connection, rest';
  host.disconnect();
  for (let round = 0; round < 40; round++) {
    await page.goto('/pdf-redact', { waitUntil: 'commit' });
    await page.waitForTimeout(100 + round * 5);
    at = 'without a connection, leaving';
    await page.goto('/resize', { waitUntil: 'commit' });
    await page.waitForTimeout(200);
  }
  for (const [what, times] of said) console.log('SAID', times, what);
});
