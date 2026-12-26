import { expect, PALMS, pdf, test, type Palm, type Place } from '@jackofsome/e2e';

test.skip(({ browserName }) => browserName !== 'chromium', 'Only Chromium lets a test have a pen and fingers on the screen at once');
test.use({ hasTouch: true });

const WAVE = Array.from({ length: 25 }, (_, step): Place => [40 + step * 9, 60 + Math.sin(step / 2) * 30]);

test('a pen and a mouse sign the same, whatever else lies on the screen', async ({ page, site, looks }) => {
  await site.open('/pdf-sign');
  await site.drop(await pdf('contract.pdf', ['Tenant:']));
  const pad = page.getByRole('dialog').locator('canvas');
  const sign = async (tool: 'pen' | 'mouse', palm?: Palm) => {
    await page.getByRole('button', { name: 'Signature', exact: true }).click();
    const hands = await site.hands(pad);
    await hands.write(tool, WAVE, palm?.(hands, [190, 170]));
    await expect(page.getByRole('button', { name: 'Clear' })).toBeEnabled();
    const look = await looks.screen(pad);
    await page.keyboard.press('Escape');
    return look;
  };
  const alone = await sign('pen');
  expect(alone.find('#1c3296', 60)).toBeNear({ x: 40, y: 30, width: 216, height: 60 }, 4);
  for (const [name, palm] of Object.entries(PALMS)) expect(await sign('pen', palm), `The palm ${name}`).toLookLike(alone);
  // On a laptop with such a screen.
  expect(await sign('mouse', PALMS['was there first, and stays a while']), 'A finger rests beside the mouse').toLookLike(alone);
});
