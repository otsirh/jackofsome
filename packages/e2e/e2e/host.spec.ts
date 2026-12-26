import { expect, testWithWorker as test } from '@jackofsome/e2e';

test('what is in a store and is no file of the site is found, whoever has put it there', async ({ page, site, host, context }) => {
  await site.open('/');
  await page.evaluate(async () => {
    const store = await caches.open('some-store');
    await store.put('/contract.pdf', new Response('private'));
    // By the name of a file that is there.
    await store.put('/robots.txt', new Response('private'));
    await store.put('/licenses.txt', await fetch('/licenses.txt'));
  });
  expect(await host.findStrangers(context)).toEqual(['some-store/contract.pdf', 'some-store/robots.txt']);
  // Every test with a worker ends with the same look into the stores.
  await page.evaluate(() => caches.delete('some-store'));
});
