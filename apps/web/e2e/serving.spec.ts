import { expect, test } from '@jackofsome/e2e';
import { REFUSED } from '../test/refused.ts';

/** The first script of the site. By its name a page finds out whether there is a new version. */
const FIRST_SCRIPT = /\/assets\/index-[\w-]+\.js/;

test('a page says the same before its scripts run and after', async ({ page, site }) => {
  for (const address of ['/', '/pdf-sign']) {
    const sent = await (await page.request.get(address)).text();
    await site.open(address);
    await expect(page).toHaveTitle(/<title>(.*?)<\/title>/.exec(sent)![1]!);
  }
});

test('the address to share goes along from page to page', async ({ page, site }) => {
  const address = page.locator('link[rel="canonical"]');
  await site.open('/');
  await expect(address).toHaveAttribute('href', 'https://jackofsome.com/');
  await page.getByRole('link', { name: 'Fill and sign PDF' }).click();
  await expect(address).toHaveAttribute('href', 'https://jackofsome.com/pdf-sign');
  await page.goBack();
  await expect(address).toHaveAttribute('href', 'https://jackofsome.com/');
});

test('a page that stays empty says so after ten seconds, and not before', async ({ page, site }) => {
  /** No locator finds the text, because it is a part of the empty page itself. */
  const isShownAfter = (seconds: number) =>
    page.evaluate((seconds) => {
      document.getAnimations()[0]!.currentTime = seconds * 1000;
      const { content, visibility } = getComputedStyle(document.getElementById('root')!, '::after');
      return content.includes('The page has not opened yet.') && visibility === 'visible';
    }, seconds);
  // The first script comes and does nothing, as in a browser that is too old for it.
  await page.route(FIRST_SCRIPT, (route) => route.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.goto('/pdf-sign');
  expect(await isShownAfter(9.9)).toBe(false);
  expect(await isShownAfter(10.5)).toBe(true);

  await page.unroute(FIRST_SCRIPT);
  await site.open('/pdf-sign');
  expect(await page.evaluate(() => getComputedStyle(document.getElementById('root')!, '::after').content)).toBe('none');
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('a page says at once what it is and what it needs', async ({ page }, { project }) => {
    await page.goto('/pdf-sign');
    await expect(page).toHaveTitle('Fill and sign PDF · jackofsome');
    await expect(page.locator('noscript p')).toHaveText(/^Fill in a form, .* The page needs JavaScript for that\.$/);
    // Below it is the same in the other languages. Chrome 109 does not tell a style that there is no JavaScript, so there it
    // comes as if the page were waiting for its scripts.
    const isShown = () => page.evaluate(() => getComputedStyle(document.getElementById('root')!, '::after').visibility);
    if (project.name === 'chrome109') await expect.poll(isShown).toBe('visible');
    else expect(await isShown()).toBe('visible');
  });
});

test('a page from before a deploy leads to the new version', async ({ page, site }) => {
  await site.open('/');
  // The files of the old version are gone, and the home page starts with another script.
  await page.route('**/assets/ResizeTool-*.js', (route) => route.continue({ url: route.request().url().replace(/-[\w-]+\.js$/, '-00000000.js') }));
  await page.route('/', async (route) => {
    const answer = await route.fetch();
    await route.fulfill({ response: answer, body: (await answer.text()).replace(FIRST_SCRIPT, '/assets/index-00000000.js') });
  });
  site.expectError(/^Missing file: http:.*\/assets\/ResizeTool-/);
  site.expectError(/^console\.error: .*ResizeTool-.* did not arrive/);
  await page.getByRole('link', { name: 'Resize and convert images' }).click();
  await expect(page.getByRole('alert')).toHaveText('There is a new version of the site. Reload the page to open it.');

  await page.unrouteAll();
  await page.getByRole('button', { name: 'Reload the page' }).click();
  await expect(page.locator('.tool main')).toBeVisible();
});

test('the second visit asks only for what may have changed', async ({ page, site, browserName }) => {
  test.skip(browserName === 'webkit', 'Under Playwright it keeps no files from one page to the next.');
  await site.open('/pdf-sign');
  // What is still on its way when somebody leaves is not kept.
  await page.waitForLoadState('networkidle');
  await page.goto('about:blank');
  await site.open('/pdf-sign');
  // What the browser had kept has cost no bytes.
  const asked = await page.evaluate(() => performance.getEntriesByType('resource').filter((file) => (file as PerformanceResourceTiming).transferSize > 0).map((file) => file.name));
  // The manifest and the icon, for which only Edge asks here, have no names after their content.
  expect(asked.filter((address) => !/\/(manifest\.webmanifest|icon\.svg)$/.test(address))).toEqual([]);
});

test('the browser can show every icon of the site', async ({ page, site }) => {
  await site.open('/');
  const icons = await page.evaluate(async () => {
    const manifest = await (await fetch(document.querySelector<HTMLLinkElement>('link[rel="manifest"]')!.href)).json();
    const linked = [...document.querySelectorAll<HTMLLinkElement>('link[rel="icon"], link[rel="apple-touch-icon"]')].map((link) => link.href);
    return Promise.all(
      [...linked, ...manifest.icons.map(({ src }: { src: string }) => new URL(src, location.href).href)].map(async (src: string) => {
        const image = new Image();
        image.src = src;
        await image.decode();
        return `${new URL(src).pathname} ${image.naturalWidth}`;
      }),
    );
  });
  expect(icons).toEqual(expect.arrayContaining(['/favicon.ico 32', '/icon-512.png 512']));
});

test.describe('with nothing held back', () => {
  // Where Playwright stops the service worker, it says so in the console.
  test.use({ serviceWorkers: 'allow' });

  test('the site opens without a word in the console', async ({ page, site }, { project }) => {
    const said: string[] = [];
    page.on('console', (message) => said.push(message.text()));
    await site.open('/');
    await page.getByRole('link', { name: 'Fill and sign PDF' }).click();
    await expect(page.locator('.tool main')).toBeVisible();
    // Not even a warning, such as the one for every name in our headers that the browser does not know. On Linux, Bluetooth
    // for pages is still behind a switch in Chromium. The name stays there for the systems where it is not.
    const unknown = process.platform === 'linux' ? ['bluetooth'] : [];
    if (project.name === 'chrome109') unknown.push('publickey-credentials-create', 'window-management');
    const ofThose = unknown.map((name) => `Error with Permissions-Policy header: Unrecognized feature: '${name}'.`);
    expect(said.filter((text) => !ofThose.includes(text))).toEqual([]);
  });
});

test('the browser lets the page do nothing that a person would mind', async ({ page, site, browserName }) => {
  test.skip(browserName !== 'chromium', 'The others do not go by this header.');
  await site.open('/');
  const allowed = await page.evaluate(
    (names) => names.filter((name) => (document as unknown as { featurePolicy: { allowsFeature: (name: string) => boolean } }).featurePolicy.allowsFeature(name)),
    [...REFUSED, 'clipboard-read', 'clipboard-write'],
  );
  // Copying and pasting is what the tools do.
  expect(allowed).toEqual(['clipboard-read', 'clipboard-write']);
});
