import { ageBrowser, expect, jpeg, loseFiles, test, testWithWorker, type Page } from '@jackofsome/e2e';

const FAILED = 'Part of the site did not load. Check the connection and try again.';
const UPDATED = 'There is a new version of the site. Reload the page to open it.';
const OFFLINE = 'There is no connection. We will try again as soon as it is back.';

/** What comes in place of a file: nothing, or a page, as from a hotel network or a host that answers everything with the home page. */
const WAYS = ['no answer', 'the home page'] as const;

const homePage = async (page: Page) => (await page.request.get('/')).text();

/** How many times the page itself has been asked for, whoever asked. */
function countLoads(page: Page): () => number {
  let loads = 0;
  page.on('request', (request) => (loads += Number(request.isNavigationRequest())));
  return () => loads;
}

test.beforeEach(({ site }) => {
  // The site writes down why something did not come, and each browser adds to it in its own words.
  site.expectError(/Error: (failed|updated|offline), because of|Failed to load|\/assets\//);
});

for (const [lang, instead, says, again, placeholder] of [
  ['bg', 'no answer', 'Част от сайта не се зареди. Провери връзката и опитай пак.', 'Опитай пак', 'Постави JSON или пусни файл тук'],
  ['ar', 'the home page', 'لم يتم تحميل جزء من الموقع. يُرجى التحقق من الاتصال والمحاولة مجددًا.', 'حاول مجددًا', 'الصق JSON أو أفلِت ملفًا هنا'],
] as const) {
  test(`a first visit whose texts do not come says so in its own language all the same: ${lang}, ${instead}`, async ({ page, site }) => {
    const loads = countLoads(page);
    const letThrough = await loseFiles(page, new RegExp(`/assets/${lang}-`), instead);
    // This also makes sure that the page is in the language, and laid out in its direction.
    await site.open('/json', { lang });
    await expect(page.getByRole('alert')).toHaveText(says);
    await expect(page.getByRole('button')).toHaveText([again]);

    letThrough();
    await page.getByRole('button').click();
    await expect(page.getByPlaceholder(placeholder)).toBeVisible();
    await expect(page).toHaveURL('/json');
    expect(loads()).toBe(1);
  });
}

/** What the code of a tool imports. The names of texts start with their language. */
const SHARED_CODE = /\/assets\/(?!ResizeTool-|en-).*\.js$/;

for (const [part, files, ways] of [
  ['code', /\/assets\/ResizeTool-.*\.js$/, WAYS],
  // The harder one of the two: Chrome takes a page for a style sheet with nothing in it.
  ['styles', /\/assets\/ResizeTool-.*\.css$/, ['the home page']],
  ['shared code', SHARED_CODE, WAYS],
] as const) {
  for (const instead of ways) {
    test(`a dropped file waits for a tool without its ${part}, and opens in it at the next try: ${instead}`, async ({ page, site }) => {
      await site.open('/');
      await site.drop(jpeg('photo.jpg', 40, 30));
      const letThrough = await loseFiles(page, files, instead);
      await page.getByRole('button', { name: 'Resize and convert images' }).click();
      await expect(page.getByRole('alert')).toHaveText(FAILED);
      await expect(page.getByRole('button')).toHaveText(['Try again']);

      letThrough();
      await page.getByRole('button', { name: 'Try again' }).click();
      await expect(page.getByRole('listitem')).toContainText('photo.jpg');
    });
  }
}

for (const instead of WAYS) {
  test(`the next try also helps in an old browser, which gives up on every script that has not come: ${instead}`, async ({ page, site }) => {
    await ageBrowser(page);
    await site.open('/');
    await site.drop(jpeg('photo.jpg', 40, 30));
    const letThrough = await loseFiles(page, SHARED_CODE, instead);
    await page.getByRole('button', { name: 'Resize and convert images' }).click();
    await expect(page.getByRole('alert')).toHaveText(FAILED);
    letThrough();
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('listitem')).toContainText('photo.jpg');
  });
}

testWithWorker.describe('without a service worker', () => {
  testWithWorker.use({ serviceWorkers: 'block' });
  // The rule for the texts in a language also covers one that is not there, see `headers` in vite-plugins.ts.
  testWithWorker('nobody is locked out by a text that was not there once, though the browser was told to keep that for a year', async ({ page, site, host }) => {
    site.expectError(/Error: failed, because of|Failed to load|\/assets\//);
    host.replace(/^assets\/en-/, 'Not found', { type: 'text/html', status: 404 });
    await site.open('/json');
    await expect(page.getByRole('alert')).toHaveText(FAILED);
    host.restore();
    await page.goto('about:blank');
    await site.open('/json');
    await expect(page.getByRole('textbox')).toBeVisible();
  });
});

test('a new version of the site is opened with one press, and never by itself', async ({ page, site }) => {
  const loads = countLoads(page);
  await page.clock.install();
  await site.open('/');
  // The files of the version on the screen are gone, and the home page starts with another script.
  const newer = (await homePage(page)).replace(/\/assets\/index-[^"]+\.js/, '/assets/index-newer.js');
  await page.route('/', (route) => route.fulfill({ contentType: 'text/html', body: newer }));
  await page.route(/\/assets\/JsonTool-/, (route) => route.fulfill({ status: 404 }));
  await page.getByRole('link', { name: 'Format and check JSON' }).click();
  const said = page.getByRole('alert');
  await expect(said).toHaveText(UPDATED);
  await expect(page.getByRole('button')).toHaveText(['Reload the page']);
  await page.clock.runFor('01:00');
  expect(loads()).toBe(1);

  // As in the middle of a deploy, the new version is not all there yet. The page does not go round in circles over it.
  await Promise.all([page.waitForEvent('load'), page.getByRole('button').click()]);
  await expect(said).toHaveText(UPDATED);
  await page.clock.runFor('01:00');
  expect(loads()).toBe(2);

  await page.unrouteAll();
  await page.getByRole('button').click();
  await expect(page.getByRole('textbox')).toBeVisible();
  await expect(page).toHaveURL('/json');
  expect(loads()).toBe(3);
});

test('a language that does not come takes nothing away, and is there at the next try', async ({ page, site }) => {
  await site.open('/json');
  const typed = page.getByRole('textbox');
  await typed.fill('{"kept": 1}');
  const letThrough = await loseFiles(page, /\/assets\/de-/, 'the home page');
  await site.languageMenu.selectOption('de');
  await expect(page.getByRole('alert')).toHaveText(`The language has not changed yet. ${FAILED}`);
  await expect(page.getByText('Valid JSON')).toBeVisible();
  await expect(typed).toHaveValue('{"kept": 1}');

  letThrough();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Gültiges JSON')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(typed).toHaveValue('{"kept": 1}');
});

test('without a connection the page says so, and goes on by itself as soon as there is one', async ({ page, site }) => {
  await page.clock.install();
  await site.open('/');
  const said = page.getByRole('alert');

  // The browser does not notice the end of a tunnel, so the page itself looks every few seconds.
  const letThrough = await loseFiles(page, /./, 'no answer');
  await page.getByRole('link', { name: 'Compare texts' }).click();
  await expect(said).toHaveText(OFFLINE);
  await expect(page.getByRole('button')).toHaveText(['Try again']);
  letThrough();
  await page.clock.runFor('00:05');
  await expect(page.getByRole('textbox')).toHaveCount(2);

  // It does notice a cable, and then the page goes on without having to look.
  await page.evaluate(() => void Object.assign(window, { setInterval: () => 0 }));
  await page.getByRole('link', { name: 'jackofsome' }).click();
  await page.context().setOffline(true);
  await page.getByRole('link', { name: 'Format and check JSON' }).click();
  await expect(said).toHaveText(OFFLINE);
  await page.context().setOffline(false);
  await expect(page.getByRole('textbox')).toBeVisible();
});

test('everyone can use what comes in place of a tool that does not', { tag: '@accessibility' }, async ({ page, site }) => {
  await loseFiles(page, /\/assets\/ResizeTool-.*\.js$/, 'no answer');
  await site.open('/resize');
  await expect(page.getByRole('alert')).toHaveText(FAILED);
  await site.expectAccessible();
});
