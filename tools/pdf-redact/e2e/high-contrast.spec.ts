import { expect, pdf, test } from '@jackofsome/e2e';

test.skip(({ browserName }) => browserName === 'webkit', 'Safari has no such mode. The WebKit of Playwright says that it does, and leaves every color as it is');
test.use({ contextOptions: { forcedColors: 'active' } });

test('what is covered is black in high contrast as well', async ({ page, site, looks }) => {
  await site.open('/pdf-redact');
  await site.drop(await pdf('contract.pdf', ['Contract']));
  await page.getByRole('button', { name: 'Box', exact: true }).click();
  for (const scheme of ['light', 'dark'] as const) {
    await site.chooseScheme(scheme);
    const box = await looks.screen(page.getByRole('application', { name: 'Box' }));
    expect(box.at(box.width / 2, box.height / 2)).toBeColor('#000000');
  }
});
