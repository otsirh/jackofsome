import { ageBrowser, expect, pdf, test } from '@jackofsome/e2e';
import de from '../src/locales/de.ts';
import uk from '../src/locales/uk.ts';

test('on a narrow phone no button of the dialog is cut off, however long its text is', async ({ page, site }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await site.open('/pdf-sign', { lang: 'de' });
  await site.drop(await pdf('contract.pdf', ['Contract']));
  await page.getByRole('button', { name: 'Unterschrift', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Deine Unterschrift' });
  for (const name of ['Abbrechen', 'Unterschrift einfügen']) {
    await expect(dialog.getByRole('button', { name })).toBeInViewport({ ratio: 1 });
  }
});

for (const isOld of [false, true]) {
  test(`whoever turns the phone to sign sees all of the dialog, whether they draw, type or take a photo${isOld ? ', in an old browser, too' : ''}`, async ({ page, site }) => {
    if (isOld) await ageBrowser(page);
    const contract = await pdf('contract.pdf', ['Contract']);
    // Languages with long words. In the first of these windows is what Safari leaves of a phone on its side, with several tabs open.
    for (const [lang, t] of [['de', de], ['uk', uk]] as const) {
      await site.open('/pdf-sign', { lang });
      await site.drop(contract);
      await page.getByRole('button', { name: t.sign, exact: true }).click();
      const dialog = page.getByRole('dialog', { name: t.signatureTitle });
      for (const [width, height, pad] of [[844, 280, 130], [812, 265, 120], [844, 390, 190], [667, 300, 150], [568, 320, 145]] as const) {
        await page.setViewportSize({ width, height });
        for (const way of ['type', 'photo', 'draw'] as const) {
          await dialog.getByRole('tab', { name: t[way], exact: true }).click();
          const hidden = await dialog.evaluate(({ scrollHeight, clientHeight }) => scrollHeight - clientHeight);
          expect.soft(hidden, `How much of it is out of sight in ${lang}, for “${way}” at ${width} by ${height}`).toBeLessThanOrEqual(1);
          await expect.soft(dialog.getByRole('button', { name: t.place, exact: true })).toBeInViewport({ ratio: 1 });
        }
        const { height: own } = (await dialog.locator('canvas').boundingBox())!;
        expect.soft(own, `How high the pad is at ${width} by ${height}`).toBeGreaterThan(pad);
      }
    }
  });
}
