import { expect, holdFiles, loseFiles, test, testWithWorker } from '@jackofsome/e2e';

test('the files and the texts of the tool are asked for together with those of the site, and not after them', async ({ page }) => {
  const scripts = await holdFiles(page, /\/assets\/index-.*\.js$/);
  const ofTool = await holdFiles(page, /\/assets\/DiffTool-/);
  const texts = await holdFiles(page, /\/assets\/en-/);
  await page.goto('/diff', { waitUntil: 'commit' });
  await expect.poll(() => scripts.asked.length).toBe(1);
  await expect.poll(() => ofTool.asked).toEqual(expect.arrayContaining([expect.stringMatching(/\.js$/), expect.stringMatching(/\.css$/)]));

  ofTool.letGo();
  scripts.letGo();
  // Those of the shell, those of what all tools share, and those of this one.
  await expect.poll(() => texts.asked.length).toBe(3);
  texts.letGo();
  await expect(page.getByRole('textbox')).toHaveCount(2);
});

test('the page comes with the tool in it, and says "Loading…" only if that takes noticeably longer', async ({ page }) => {
  await page.clock.install();
  // As long as the clock stands still, nothing takes longer than a moment.
  await page.clock.pauseAt('2100-01-01');
  await page.goto('/json');
  await expect(page.getByRole('textbox')).toBeVisible();

  const texts = await holdFiles(page, /\/assets\/en-/, 'Valid JSON');
  await page.reload({ waitUntil: 'commit' });
  await expect.poll(() => texts.asked.length).toBe(1);
  await page.clock.resume();
  await expect(page.getByText('Loading…')).toBeVisible();
  texts.letGo();
  await expect(page.getByRole('textbox')).toBeVisible();
});

test.describe('when a file does not come that the page names for its tool', () => {
  test.beforeEach(({ site }) => {
    // The site writes down why something did not come, and each browser adds to it in its own words.
    site.expectError(/Error: (failed|updated), because of|Failed to load|\/assets\//);
  });

  for (const [part, files, instead] of [
    ['script', /\/assets\/ResizeTool-.*\.js$/, 'no answer'],
    ['style sheet', /\/assets\/ResizeTool-.*\.css$/, 'no answer'],
    ['style sheet', /\/assets\/ResizeTool-.*\.css$/, 'the home page'],
  ] as const) {
    test(`the tool is there as a whole at the next try, without its ${part} at first: ${instead}`, async ({ page, site }) => {
      const letThrough = await loseFiles(page, files, instead);
      await site.open('/resize');
      await expect(page.getByRole('alert')).toHaveText('Part of the site did not load. Check the connection and try again.');
      letThrough();
      await page.getByRole('button', { name: 'Try again' }).click();
      await expect(page.locator('.dropzone')).toBeVisible();
      const styles = await page.evaluate(() => Array.from(document.styleSheets, ({ href, cssRules }) => (cssRules.length > 0 ? href : '')));
      expect(styles.filter((address) => address?.includes('/ResizeTool-'))).toHaveLength(1);
    });
  }

  for (const [part, files] of [['script', /\/assets\/ResizeTool-.*\.js$/], ['style sheet', /\/assets\/ResizeTool-.*\.css$/]] as const) {
    test(`because there is a new version of the site, it says so: ${part}`, async ({ page, site }) => {
      await loseFiles(page, files, 'a new version');
      await site.open('/resize');
      await expect(page.getByRole('alert')).toHaveText('There is a new version of the site. Reload the page to open it.');
      await expect(page.getByRole('button')).toHaveText(['Reload the page']);
    });
  }
});

testWithWorker('what a first visit to a tool has brought is not fetched again to be kept', async ({ page, site, host }) => {
  await site.open('/pdf-sign');
  await host.isKept(page);
  const twice = host.asked.filter((name, index) => name.startsWith('assets/') && host.asked.indexOf(name) !== index);
  // Cloudflare has no room to say of the texts of the tools that they can be kept.
  expect(twice.filter((name) => !name.startsWith('assets/en-'))).toEqual([]);
});
