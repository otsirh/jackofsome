import { expect, test } from '@jackofsome/e2e';

test('the hint in the empty boxes can be read, in Arabic too', async ({ page, site, looks }) => {
  for (const lang of ['en', 'ar'] as const) {
    await site.open('/diff', { lang });
    for (const box of await page.getByRole('textbox').all()) {
      const { width } = (await box.boundingBox())!;
      // The first lines. The corner by which the box is made larger is further down.
      const lines = (await looks.screen(box)).part({ x: 0, y: 0, width: Math.floor(width), height: 80 });
      // On white, #767676 has a contrast of 4.5:1. Anything paler is not for everyone to read.
      const hint = lines.find('#000000', 0x76);
      expect(hint, lang).not.toBeNull();
      expect(hint!.width, lang).toBeGreaterThan(100);
    }
  }
});
