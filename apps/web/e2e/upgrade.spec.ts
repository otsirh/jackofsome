import { expect, testWithWorker as test, type Page } from '@jackofsome/e2e';

// `two-versions.spec.ts` makes up its versions from the site as it is now. This goes from the one that people have in their browsers
// to the new one: both are real, and may differ in all that there is, also in the worker. So only what every version has is asked for
// here: the addresses, the menu of languages, and a place for files in every tool.
const { E2E_ORIGIN: NEW, E2E_EARLIER_ORIGIN: EARLIER } = process.env;
test.skip(!EARLIER, 'The site of before has to be built for it, as GitHub does in every whole check (`buildEarlier.ts` in packages/e2e)');
test.describe.configure({ timeout: 240_000 });

/** Which version a page is, by the name of its script. That comes from what is in it. */
const versionOn = (page: Page) => page.evaluate(() => document.querySelector('script[src]')!.getAttribute('src'));
/** The addresses of the tools, as the home page names them. */
const toolsOn = (page: Page) => page.locator('main a').evaluateAll((links) =>
  links.map((link) => link.getAttribute('href') ?? '').filter((address) => /^\/[\w-]+$/.test(address)));
/** A tool can be used once it takes files. Then all of its code is there. */
const isThere = (page: Page, tool: string) => expect(page.locator('main [data-files-from]').first(), tool).toBeAttached();

test('whoever has the site of before goes on with it, has the new one at the next visit, and the other again if it is taken back', async ({
  page, site, host, context,
}) => {
  // The site of before does not have to keep to what the tests have learned to ask for since.
  site.overlook(/^console\.error: (A|No) screen reader says/);
  host.put(EARLIER!);
  await page.goto('/');
  await site.languageMenu.selectOption('de');
  await host.isKept(page, 'de');
  const earlier = await versionOn(page);
  const work = await context.newPage();
  await work.goto('/json');
  await work.locator('main textarea').first().fill('{"kept": true}');

  // From here on the host has nothing any more of what these two pages still need.
  host.put(NEW!);
  const before = await toolsOn(page);
  expect(before.length).toBeGreaterThan(1);
  for (const tool of before) {
    await page.locator(`main a[href="${tool}"]`).first().click();
    await isThere(page, tool);
    await page.goBack();
  }
  expect(await versionOn(page)).toBe(earlier);
  await expect(work.locator('main textarea').first()).toHaveValue('{"kept": true}');

  // A new tab beside them has the new one, and knows which language was chosen.
  const next = await context.newPage();
  await next.goto('/');
  const newest = await versionOn(next);
  expect(newest, 'There is something new in the new version').not.toBe(earlier);
  await expect(next.locator('html')).toHaveAttribute('lang', 'de');
  await host.isKept(next, 'de');

  // Nobody has the site open any more. What only the one before needed goes at one of the next visits.
  let visit = next;
  for (const one of [page, work]) await one.close();
  await expect(async () => {
    await visit.close();
    visit = await context.newPage();
    await visit.goto('/');
    await expect.poll(() => host.findOlder(visit), { timeout: 5000 }).toEqual([]);
  }).toPass({ timeout: 60_000 });

  // All of the new one is there without a connection.
  const now = await toolsOn(visit);
  host.disconnect();
  for (const tool of now) {
    await visit.goto(tool);
    await isThere(visit, tool);
    expect(await versionOn(visit), tool).toBe(newest);
  }
  host.reconnect();

  // There was a mistake in the new one, and the one before is put back in its place.
  host.put(EARLIER!);
  await visit.goto('/');
  expect(await versionOn(visit)).toBe(earlier);
  await expect(visit.locator('html')).toHaveAttribute('lang', 'de');
  await host.isKept(visit, 'de');
  host.disconnect();
  for (const tool of before) {
    await visit.goto(tool);
    await isThere(visit, tool);
    expect(await versionOn(visit), tool).toBe(earlier);
  }
});
