import { expect, pdf, readPdf, testWithWorker as test, type Page } from '@jackofsome/e2e';

// The browser keeps whole versions of the site in these, one after another, and on a busy computer that takes its time.
test.describe.configure({ timeout: 120_000 });

const headline = (page: Page) => page.getByRole('heading', { level: 1 });
/** A way to a tool that this page has not been to, and whose code it does not have yet. */
const openJson = async (page: Page) => {
  await page.getByRole('link', { name: 'Format and check JSON' }).click();
  await page.getByRole('textbox').fill('{"a": 1}');
  await expect(page.getByText('Valid JSON')).toBeVisible();
};

test('after deploys every open page goes on with its own version, and only a new visit gets the new one', async ({ page, site, host, context }) => {
  // Somebody has two files on the page, and has not saved yet.
  await site.open('/');
  await site.drop([await pdf('a.pdf', ['First']), await pdf('b.pdf', ['Second'])]);
  await page.getByRole('button', { name: 'Organize PDF pages' }).click();
  await page.getByRole('button', { name: 'Rotate: Page 2' }).click();
  await host.isKept(page);
  let loads = 0;
  page.on('request', (request) => (loads += Number(request.isNavigationRequest())));

  const later: Page[] = [];
  for (const version of [1, 2]) {
    await host.deploy();
    const next = await context.newPage();
    await next.goto('/');
    await expect(headline(next)).toHaveText(`Drop a file, get it done (${version})`);
    await host.isKept(next);
    later.push(next);
  }

  // The files of the first two versions are not on the site any more, and nobody asks for them.
  const askedForFiles = () => host.asked.filter((name) => name.startsWith('assets/'));
  host.asked.length = 0;
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  expect((await readPdf(saved)).pages.map(({ text, rotate }) => [text, rotate])).toEqual([['First', 0], ['Second', 90]]);
  await page.getByRole('link', { name: 'jackofsome' }).click();
  for (const open of [page, ...later]) await openJson(open);
  expect(askedForFiles()).toEqual([]);

  // Nothing was changed under a page, and none was loaded again.
  for (const open of [page, ...later]) await open.getByRole('link', { name: 'jackofsome' }).click();
  await expect(headline(page)).toHaveText('Drop a file, get it done');
  await expect(headline(later[0]!)).toHaveText('Drop a file, get it done (1)');
  await expect(headline(later[1]!)).toHaveText('Drop a file, get it done (2)');
  expect(loads).toBe(0);

  // Once nobody has them open, the older versions make room, and the last one stays as it is. A page counts as open until the
  // browser is done with closing it. Who is back sooner than that has them make room at the visit after this one.
  expect(await host.findOlder(page)).not.toEqual([]);
  let visit = page;
  for (const open of later) await open.close();
  await expect(async () => {
    await visit.close();
    visit = await context.newPage();
    await visit.goto('/');
    await expect.poll(() => host.findOlder(visit), { timeout: 5000 }).toEqual([]);
  }).toPass();
  await host.isKept(visit);
  await expect(headline(visit)).toHaveText('Drop a file, get it done (2)');
});

test('a new version that is not all here yet does not take the place of the one that is', async ({ page, site, host }) => {
  await site.open('/');
  await host.isKept(page);
  // The new worker is here, and one tool is not: something on the way answers with a page of its own, as the network of a
  // hotel does. Then the connection is gone.
  await host.deploy();
  host.replace(/^assets\/JsonTool-.*\.js$/, '<!doctype html><title>Welcome</title>', { type: 'text/html' });
  host.asked.length = 0;
  await site.open('/');
  await expect(headline(page)).toHaveText('Drop a file, get it done (1)');
  await expect.poll(() => host.asked.filter((name) => name.includes('JsonTool'))).not.toEqual([]);

  host.disconnect();
  await page.goto('/json');
  await page.getByRole('textbox').fill('{"a": 1}');
  await expect(page.getByText('Valid JSON')).toBeVisible();
  await page.getByRole('link', { name: 'jackofsome' }).click();
  await expect(headline(page)).toHaveText('Drop a file, get it done');

  // With the connection back, the next visit fetches what was missing, and nothing that is here already.
  host.restore();
  host.reconnect();
  host.asked.length = 0;
  await site.open('/');
  await expect(headline(page)).toHaveText('Drop a file, get it done (1)');
  await host.isKept(page);
  expect(host.asked.filter((name) => /\.(ttf|woff2|wasm)$/.test(name))).toEqual([]);
});

test('the way back from elsewhere leads to the version that is there now', async ({ page, site, host }) => {
  await site.open('/');
  await host.isKept(page);
  // Again, and now through the worker. A page from before there was one, WebKit shows once more without asking anybody.
  await site.open('/');
  await page.goto('about:blank');
  await host.deploy();
  // By itself the browser would show the page that it had. It does the same when it opens its windows again after a restart.
  await page.goBack();
  await expect(headline(page)).toHaveText('Drop a file, get it done (1)');
});

test('an old page that needs a file that nobody has kept finds out that there is a new version', async ({ page, site, host }) => {
  await site.open('/');
  await host.isKept(page);
  await host.deploy();
  // Each browser says it in its own way.
  site.expectError(/\/assets\/de-/);
  site.expectError(/^console\.error: Error: updated/);
  await site.languageMenu.selectOption('de');
  await expect(page.getByRole('alert')).toContainText('There is a new version of the site.');
});
